import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { resolveAndValidateTarget } from '../lib/urlGuard.js';
import { Check } from '../models/Check.js';
import { Deploy } from '../models/Deploy.js';
import { Incident } from '../models/Incident.js';
import { Service } from '../models/Service.js';

import { serializeDeploy } from './deploysService.js';

const DEFAULT_CHECK_WINDOW_MS = 24 * 60 * 60 * 1000;
const OVERVIEW_SPARKLINE_LIMIT = 20;
const STATE_SORT_ORDER = { down: 0, failing: 1, unknown: 2, healthy: 3 };

export const createServiceSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(100),
    url: z.string().trim().min(1, 'URL is required').max(2048),
    intervalSec: z.number().int().min(10).max(3600),
    timeoutMs: z.number().int().min(100).max(3_599_999),
    expectedStatus: z.number().int().min(100).max(599).default(200),
  })
  .refine((data) => data.timeoutMs < data.intervalSec * 1000, {
    path: ['timeoutMs'],
    message: 'timeoutMs must be less than intervalSec * 1000',
  });

export const updateServiceSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    url: z.string().trim().min(1).max(2048).optional(),
    intervalSec: z.number().int().min(10).max(3600).optional(),
    timeoutMs: z.number().int().min(100).max(3_599_999).optional(),
    expectedStatus: z.number().int().min(100).max(599).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export const checksQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine((data) => !data.from || !data.to || data.from.getTime() <= data.to.getTime(), {
    path: ['from'],
    message: 'from must be before or equal to to',
  });

/**
 * Formats a Service document for API output.
 * @param {Record<string, any>} doc
 */
export function serializeService(doc) {
  return {
    id: String(doc._id),
    name: doc.name,
    url: doc.url,
    intervalSec: doc.intervalSec,
    timeoutMs: doc.timeoutMs,
    expectedStatus: doc.expectedStatus,
    state: doc.state,
    failStreak: doc.failStreak,
    successStreak: doc.successStreak,
    failureStart: doc.failureStart,
    nextCheckAt: doc.nextCheckAt,
    lastCheckedAt: doc.lastCheckedAt,
    lastLatencyMs: doc.lastLatencyMs,
    lastErrorType: doc.lastErrorType,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Formats a Check document for API output.
 * @param {Record<string, any>} doc
 */
export function serializeCheck(doc) {
  return {
    id: String(doc._id),
    serviceId: String(doc.serviceId),
    at: doc.at,
    ok: doc.ok,
    statusCode: doc.statusCode,
    latencyMs: doc.latencyMs,
    errorType: doc.errorType,
  };
}

/**
 * Lists all services sorted with down and failing services first, then alphabetically.
 */
export async function listServices({ overview = false } = {}) {
  const now = new Date();
  const range = { $gte: new Date(now.getTime() - 30 * 60_000), $lte: now };
  // Bound each join even if a target produces an unexpected burst of events.
  function history(model, field, as, limit) {
    return {
      $lookup: {
        from: model.collection.name,
        localField: '_id',
        foreignField: 'serviceId',
        pipeline: [
          ...(overview ? [{ $match: { [field]: range } }] : []),
          { $sort: { [field]: -1 } },
          { $limit: limit },
        ],
        as,
      },
    };
  }
  const pipeline = [
    history(Check, 'at', 'recentChecks', overview ? 360 : OVERVIEW_SPARKLINE_LIMIT),
  ];
  if (overview) pipeline.push(history(Deploy, 'deployedAt', 'recentDeploys', 200));
  const docs = await Service.aggregate(pipeline);
  docs.sort((a, b) => {
    const rankDiff = (STATE_SORT_ORDER[a.state] ?? 9) - (STATE_SORT_ORDER[b.state] ?? 9);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return a.name.localeCompare(b.name);
  });

  return docs.map((doc) => ({
    ...serializeService(doc),
    recentChecks: doc.recentChecks.reverse().map(serializeCheck),
    ...(overview ? { recentDeploys: doc.recentDeploys.reverse().map(serializeDeploy) } : {}),
  }));
}

/**
 * Fetches a single service by ID or throws 404.
 * @param {string} id
 */
export async function getServiceById(id) {
  const doc = await Service.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }
  return serializeService(doc);
}

/**
 * Validates target URL safety and creates a new monitored service.
 * @param {z.infer<typeof createServiceSchema>} input
 * @param {{ allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 */
export async function createService(input, options = {}) {
  await resolveAndValidateTarget(input.url, options);

  const created = await Service.create({
    ...input,
    nextCheckAt: new Date(),
  });
  return serializeService(created.toObject());
}

/**
 * Updates a monitored service while preserving the timeoutMs < intervalSec * 1000 invariant.
 * @param {string} id
 * @param {z.infer<typeof updateServiceSchema>} patch
 * @param {{ allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 */
export async function updateService(id, patch, options = {}) {
  const existing = await Service.findById(id);
  if (!existing) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  const nextIntervalSec = patch.intervalSec ?? existing.intervalSec;
  const nextTimeoutMs = patch.timeoutMs ?? existing.timeoutMs;
  if (nextTimeoutMs >= nextIntervalSec * 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'timeoutMs must be less than intervalSec * 1000', [
      { path: ['timeoutMs'], message: 'timeoutMs must be less than intervalSec * 1000' },
    ]);
  }

  if (patch.url !== undefined) {
    await resolveAndValidateTarget(patch.url, options);
  }

  const changed = ['url', 'intervalSec', 'timeoutMs', 'expectedStatus'].some(
    (field) => patch[field] !== undefined && patch[field] !== existing[field],
  );
  // Only monitoring edits invalidate checks. Scheduler writes never change this version.
  const updated = await Service.findOneAndUpdate(
    { _id: id, __v: existing.__v },
    changed ? { $set: { ...patch, nextCheckAt: new Date() }, $inc: { __v: 1 } } : { $set: patch },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!updated) {
    if (!(await Service.exists({ _id: id })))
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
    throw new AppError(
      409,
      'SERVICE_CHANGED',
      'Monitoring settings changed. Reload the service and try again.',
    );
  }
  return serializeService(updated);
}

/**
 * Deletes a service and its recorded checks.
 * @param {string} id
 */
export async function deleteService(id) {
  const deleted = await Service.findByIdAndDelete(id).lean();
  if (!deleted) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }
  await Promise.all([
    Check.deleteMany({ serviceId: id }),
    Incident.deleteMany({ serviceId: id }),
    Deploy.deleteMany({ serviceId: id }),
  ]);
}

/**
 * Resolves [from, to] query bounds, defaulting to the trailing 24 hours.
 * @param {{ from?: Date, to?: Date }} query
 * @returns {{ from: Date, to: Date }}
 */
function resolveTimeRange(query) {
  const to = query.to ?? new Date();
  const from = query.from ?? new Date(to.getTime() - DEFAULT_CHECK_WINDOW_MS);
  if (from.getTime() > to.getTime()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'from must be before or equal to to');
  }
  return { from, to };
}

/**
 * Queries checks for a service within [from, to], defaulting to the last 24 hours.
 * @param {string} id
 * @param {{ from?: Date, to?: Date }} query
 */
export async function listServiceChecks(id, query) {
  const exists = await Service.exists({ _id: id });
  if (!exists) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  const { from, to } = resolveTimeRange(query);
  const docs = await Check.find({
    serviceId: id,
    at: { $gte: from, $lte: to },
  })
    .sort({ at: 1 })
    .lean();

  return docs.map(serializeCheck);
}

/**
 * Queries deploys for a service within [from, to], sorted ascending by deployedAt.
 * @param {string} id
 * @param {{ from?: Date, to?: Date }} query
 */
export async function listServiceDeploys(id, query) {
  const exists = await Service.exists({ _id: id });
  if (!exists) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  const { from, to } = resolveTimeRange(query);
  const docs = await Deploy.find({
    serviceId: id,
    deployedAt: { $gte: from, $lte: to },
  })
    .sort({ deployedAt: 1 })
    .lean();

  return docs.map(serializeDeploy);
}
