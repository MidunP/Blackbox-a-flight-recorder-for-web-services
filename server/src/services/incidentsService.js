import mongoose from 'mongoose';
import { z } from 'zod';
import { selectSuspectDeploys, SUSPECT_WINDOW_MS } from '../domain/suspectDeploys.js';
import { AppError } from '../lib/errors.js';
import { Deploy } from '../models/Deploy.js';
import { Incident } from '../models/Incident.js';
import { Service } from '../models/Service.js';
import { serializeDeploy } from './deploysService.js';

export const listIncidentsQuerySchema = z.object({
  status: z.enum(['open', 'resolved']).optional(),
  serviceId: z
    .string()
    .refine((val) => mongoose.isValidObjectId(val), 'Invalid serviceId identifier')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * Formats an Incident document for API responses.
 * @param {Record<string, any>} doc
 * @param {{ name?: string } | null} [service]
 */
export function serializeIncident(doc, service = null) {
  return {
    id: String(doc._id),
    serviceId: String(doc.serviceId),
    serviceName: service?.name ?? null,
    status: doc.status,
    startedAt: doc.startedAt,
    detectedAt: doc.detectedAt,
    resolvedAt: doc.resolvedAt,
    firstError: doc.firstError,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Ensures an open incident exists for a failing service.
 * Relies on the partial unique index to guarantee at most one open incident per service.
 * @param {{ serviceId: unknown, startedAt: Date, detectedAt: Date, firstError: string }} input
 * @param {{ name?: string } | null} [service]
 * @returns {Promise<{ incident: ReturnType<typeof serializeIncident>, created: boolean }>}
 */
export async function ensureOpenIncident(input, service = null) {
  const existing = await Incident.findOne({ serviceId: input.serviceId, status: 'open' }).lean();
  if (existing) {
    return { incident: serializeIncident(existing, service), created: false };
  }

  try {
    const created = await Incident.create({
      serviceId: input.serviceId,
      status: 'open',
      startedAt: input.startedAt,
      detectedAt: input.detectedAt,
      resolvedAt: null,
      firstError: input.firstError,
    });
    return { incident: serializeIncident(created.toObject(), service), created: true };
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
      const winner = await Incident.findOne({ serviceId: input.serviceId, status: 'open' }).lean();
      if (winner) {
        return { incident: serializeIncident(winner, service), created: false };
      }
    }
    throw err;
  }
}

/**
 * Resolves the active open incident for a service if one exists.
 * @param {{ serviceId: unknown, resolvedAt: Date }} input
 * @param {{ name?: string } | null} [service]
 */
export async function resolveOpenIncident({ serviceId, resolvedAt }, service = null) {
  const resolved = await Incident.findOneAndUpdate(
    { serviceId, status: 'open' },
    { $set: { status: 'resolved', resolvedAt } },
    { returnDocument: 'after' },
  ).lean();

  return resolved ? serializeIncident(resolved, service) : null;
}

/**
 * Lists incidents ordered with open incidents first, then most recent startedAt.
 * @param {{ status?: 'open' | 'resolved', serviceId?: string, limit?: number }} query
 */
export async function listIncidents(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.serviceId) filter.serviceId = query.serviceId;

  const docs = await Incident.find(filter)
    .sort({ status: 1, startedAt: -1 })
    .limit(query.limit ?? 50)
    .lean();

  if (docs.length === 0) {
    return [];
  }

  const serviceIds = [...new Set(docs.map((doc) => String(doc.serviceId)))];
  const services = await Service.find({ _id: { $in: serviceIds } })
    .select({ name: 1 })
    .lean();
  const serviceMap = new Map(services.map((svc) => [String(svc._id), svc]));

  return docs.map((doc) => serializeIncident(doc, serviceMap.get(String(doc.serviceId)) ?? null));
}

/**
 * Fetches a single incident with its parent service summary (if still present).
 * @param {string} id
 */
export async function getIncidentById(id) {
  const doc = await Incident.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'INCIDENT_NOT_FOUND', 'Incident not found');
  }

  const windowStart = new Date(doc.startedAt.getTime() - SUSPECT_WINDOW_MS);
  const [service, deploys] = await Promise.all([
    Service.findById(doc.serviceId).select({ name: 1, url: 1, state: 1 }).lean(),
    Deploy.find({
      serviceId: doc.serviceId,
      deployedAt: { $gte: windowStart, $lte: doc.startedAt },
    })
      .sort({ deployedAt: -1 })
      .lean(),
  ]);

  const { suspect, otherDeploys } = selectSuspectDeploys(deploys, doc.startedAt, doc.serviceId);

  return {
    ...serializeIncident(doc, service),
    service: service
      ? {
          id: String(service._id),
          name: service.name,
          url: service.url,
          state: service.state,
        }
      : null,
    suspectDeploy: suspect ? serializeDeploy(suspect) : null,
    precedingDeploys: otherDeploys.map(serializeDeploy),
  };
}
