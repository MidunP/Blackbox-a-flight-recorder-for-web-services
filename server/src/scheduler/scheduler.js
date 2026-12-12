import mongoose from 'mongoose';
import { Check } from '../models/Check.js';
import { Service } from '../models/Service.js';
import { executeCheck } from './checker.js';

export const MAX_CONCURRENT_CHECKS = 10;

/**
 * Atomically claims up to `limit` due services by advancing `nextCheckAt`.
 * @param {number} limit
 * @param {Date} [now]
 */
export async function claimDueServices(limit, now = new Date()) {
  if (limit <= 0) {
    return [];
  }

  const candidates = await Service.find({ nextCheckAt: { $lte: now } })
    .sort({ nextCheckAt: 1 })
    .limit(limit)
    .select({ _id: 1, intervalSec: 1 })
    .lean();

  const claimed = [];
  for (const candidate of candidates) {
    const nextCheckAt = new Date(now.getTime() + candidate.intervalSec * 1000);
    const updated = await Service.findOneAndUpdate(
      { _id: candidate._id, nextCheckAt: { $lte: now } },
      { $set: { nextCheckAt } },
      { returnDocument: 'after' },
    ).lean();
    if (updated) {
      claimed.push(updated);
    }
  }
  return claimed;
}

/**
 * Persists a check result only if the service still exists, discarding deleted targets.
 * @param {import('mongoose').Types.ObjectId | string} serviceId
 * @param {{ at: Date, ok: boolean, statusCode: number | null, latencyMs: number, errorType: string | null }} result
 */
export async function recordCheckResult(serviceId, result) {
  const updatedService = await Service.findOneAndUpdate(
    { _id: serviceId },
    {
      $set: {
        lastCheckedAt: result.at,
        lastLatencyMs: result.latencyMs,
        lastErrorType: result.errorType,
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!updatedService) {
    return null;
  }

  const check = await Check.create({
    serviceId,
    at: result.at,
    ok: result.ok,
    statusCode: result.statusCode,
    latencyMs: result.latencyMs,
    errorType: result.errorType,
  });

  if (!(await Service.exists({ _id: serviceId }))) {
    await Check.deleteOne({ _id: check._id });
    return null;
  }

  return check;
}

/**
 * Creates the periodic scheduler that claims due services and runs bounded concurrent checks.
 * @param {{
 *   allowPrivateTargets?: boolean,
 *   lookupFn?: Function,
 *   intervalMs?: number,
 *   checkFn?: typeof executeCheck,
 *   logger?: { info: Function, warn: Function, error: Function }
 * }} [options]
 */
export function createScheduler(options = {}) {
  const {
    allowPrivateTargets = false,
    lookupFn,
    intervalMs = 1000,
    checkFn = executeCheck,
    logger = console,
  } = options;

  const inFlight = new Set();
  let stopped = false;
  let tickRunning = false;
  let intervalId = null;

  async function runServiceCheck(service) {
    try {
      const result = await checkFn(service, { allowPrivateTargets, lookupFn });
      await recordCheckResult(service._id, result);
    } catch (err) {
      logger.error('Service check execution failed', {
        serviceId: String(service._id),
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function tick() {
    if (stopped || tickRunning) {
      return;
    }
    if (mongoose.connection.readyState !== 1) {
      return;
    }

    tickRunning = true;
    try {
      const availableSlots = MAX_CONCURRENT_CHECKS - inFlight.size;
      if (availableSlots <= 0) {
        return;
      }

      const claimed = await claimDueServices(availableSlots);
      for (const service of claimed) {
        if (stopped) {
          break;
        }
        const task = runServiceCheck(service).finally(() => {
          inFlight.delete(task);
        });
        inFlight.add(task);
      }
    } catch (err) {
      logger.error('Scheduler tick failed', {
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      tickRunning = false;
    }
  }

  return {
    tick,
    inFlightCount() {
      return inFlight.size;
    },
    start() {
      if (intervalId) {
        return;
      }
      stopped = false;
      void tick();
      intervalId = setInterval(() => {
        void tick();
      }, intervalMs);
    },
    async stop() {
      stopped = true;
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
      await Promise.allSettled([...inFlight]);
    },
  };
}
