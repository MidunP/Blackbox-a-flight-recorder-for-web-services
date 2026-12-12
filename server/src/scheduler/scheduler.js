import mongoose from 'mongoose';
import { evaluateCheckTransition } from '../domain/incidentState.js';
import { Check } from '../models/Check.js';
import { Service } from '../models/Service.js';
import { ensureOpenIncident, resolveOpenIncident } from '../services/incidentsService.js';
import { serializeCheck, serializeService } from '../services/servicesService.js';
import { executeCheck } from './checker.js';

export const MAX_CONCURRENT_CHECKS = 10;

/**
 * Atomically claims up to `limit` due services by advancing `nextCheckAt`.
 * @param {number} limit
 * @param {Date} [now]
 * @param {string[]} [activeIds]
 */
export async function claimDueServices(limit, now = new Date(), activeIds = []) {
  if (limit <= 0) {
    return [];
  }

  const candidates = await Service.find({ _id: { $nin: activeIds }, nextCheckAt: { $lte: now } })
    .sort({ nextCheckAt: 1 })
    .limit(limit)
    .select({ _id: 1, intervalSec: 1, __v: 1 })
    .lean();

  const claimed = [];
  for (const candidate of candidates) {
    const nextCheckAt = new Date(now.getTime() + candidate.intervalSec * 1000);
    const updated = await Service.findOneAndUpdate(
      { _id: candidate._id, __v: candidate.__v, nextCheckAt: { $lte: now } },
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
 * Applies state transitions, stores check results, opens/resolves incidents, and emits SSE events.
 * Discards the check if the service was deleted mid-check.
 * @param {import('mongoose').Types.ObjectId | string} serviceId
 * @param {{ at: Date, ok: boolean, statusCode: number | null, latencyMs: number, errorType: string | null }} result
 * @param {{ checkVersion?: number, eventBus?: ReturnType<import('../lib/eventBus.js').createEventBus> }} [options]
 */
export async function recordCheckResult(serviceId, result, options = {}) {
  const { eventBus } = options;

  let previousState = null;
  let updatedService = null;
  let transition = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await Service.findById(serviceId).lean();
    if (!current || (options.checkVersion !== undefined && current.__v !== options.checkVersion)) {
      return null;
    }

    previousState = current.state;
    transition = evaluateCheckTransition(current, result);

    updatedService = await Service.findOneAndUpdate(
      {
        _id: serviceId,
        __v: current.__v,
        state: current.state,
        failStreak: current.failStreak,
        successStreak: current.successStreak,
      },
      {
        $set: {
          state: transition.nextState,
          failStreak: transition.failStreak,
          successStreak: transition.successStreak,
          failureStart: transition.failureStart,
          failureFirstError: transition.failureFirstError,
          lastCheckedAt: result.at,
          lastLatencyMs: result.latencyMs,
          lastErrorType: result.errorType,
        },
      },
      { returnDocument: 'after' },
    ).lean();

    if (updatedService) {
      break;
    }
  }

  if (!updatedService || !transition) {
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

  const serializedService = serializeService(updatedService);
  const serializedCheck = serializeCheck(check.toObject());

  if (transition.incidentAction?.type === 'ensure_open') {
    const { incident, created } = await ensureOpenIncident(
      {
        serviceId,
        startedAt: transition.incidentAction.startedAt,
        detectedAt: transition.incidentAction.detectedAt,
        firstError: transition.incidentAction.firstError,
      },
      updatedService,
    );
    if (created) {
      eventBus?.publish('incident.opened', { incident, service: serializedService });
    }
  } else if (transition.incidentAction?.type === 'resolve' || transition.nextState === 'healthy') {
    const resolvedAt = transition.incidentAction?.resolvedAt ?? result.at;
    const resolved = await resolveOpenIncident({ serviceId, resolvedAt }, updatedService);
    if (resolved) {
      eventBus?.publish('incident.resolved', { incident: resolved, service: serializedService });
    }
  }

  eventBus?.publish('check.recorded', {
    service: serializedService,
    check: serializedCheck,
  });

  if (previousState !== updatedService.state) {
    eventBus?.publish('service.updated', {
      service: serializedService,
      previousState,
    });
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
 *   eventBus?: ReturnType<import('../lib/eventBus.js').createEventBus>,
 *   logger?: { info: Function, warn: Function, error: Function }
 * }} [options]
 */
export function createScheduler(options = {}) {
  const {
    allowPrivateTargets = false,
    lookupFn,
    intervalMs = 1000,
    checkFn = executeCheck,
    eventBus,
    logger = console,
  } = options;

  const inFlight = new Map();
  let stopped = false;
  let tickRunning = false;
  let intervalId = null;
  let dbUnavailableLogged = false;

  async function runServiceCheck(service) {
    try {
      const result = await checkFn(service, { allowPrivateTargets, lookupFn });
      await recordCheckResult(service._id, result, { eventBus, checkVersion: service.__v });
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
      if (!dbUnavailableLogged) {
        logger.warn('Database unavailable; scheduler pausing checks until reconnected');
        dbUnavailableLogged = true;
      }
      return;
    }
    if (dbUnavailableLogged) {
      logger.info('Database reconnected; scheduler resuming checks');
      dbUnavailableLogged = false;
    }

    tickRunning = true;
    try {
      const availableSlots = MAX_CONCURRENT_CHECKS - inFlight.size;
      if (availableSlots <= 0) {
        return;
      }

      const claimed = await claimDueServices(availableSlots, new Date(), [...inFlight.keys()]);
      for (const service of claimed) {
        if (stopped) {
          break;
        }
        const id = String(service._id);
        const task = runServiceCheck(service).finally(() => {
          inFlight.delete(id);
        });
        inFlight.set(id, task);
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
      await Promise.allSettled(inFlight.values());
    },
  };
}
