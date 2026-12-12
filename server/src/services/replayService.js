import { SUSPECT_WINDOW_MS } from '../domain/suspectDeploys.js';
import { AppError } from '../lib/errors.js';
import { Check } from '../models/Check.js';
import { Deploy } from '../models/Deploy.js';
import { Incident } from '../models/Incident.js';
import { Service } from '../models/Service.js';
import { serializeDeploy } from './deploysService.js';
import { serializeIncident } from './incidentsService.js';
import { serializeCheck } from './servicesService.js';

const CHECK_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const EVENT_TYPE_ORDER = {
  deploy: 0,
  check: 1,
  incident_opened: 2,
  incident_resolved: 3,
};

/**
 * Builds the chronological replay timeline for an incident across
 * [startedAt - 30 min, resolvedAt ?? now] directly from stored MongoDB records.
 *
 * @param {string} incidentId
 */
export async function getIncidentReplay(incidentId) {
  const doc = await Incident.findById(incidentId).lean();
  if (!doc) {
    throw new AppError(404, 'INCIDENT_NOT_FOUND', 'Incident not found');
  }

  const windowStart = new Date(doc.startedAt.getTime() - SUSPECT_WINDOW_MS);
  const windowEnd = doc.resolvedAt ?? new Date();
  const checksRetentionExpired = windowStart.getTime() < Date.now() - CHECK_RETENTION_MS;

  const [service, checkDocs, deployDocs, priorCheck] = await Promise.all([
    Service.findById(doc.serviceId).select({ name: 1, url: 1, state: 1 }).lean(),
    Check.find({
      serviceId: doc.serviceId,
      at: { $gte: windowStart, $lte: windowEnd },
    })
      .sort({ at: 1 })
      .lean(),
    Deploy.find({
      serviceId: doc.serviceId,
      deployedAt: { $gte: windowStart, $lte: windowEnd },
    })
      .sort({ deployedAt: 1 })
      .lean(),
    Check.findOne({
      serviceId: doc.serviceId,
      at: { $lt: windowStart },
    })
      .sort({ at: -1 })
      .lean(),
  ]);

  const initialState = priorCheck ? (priorCheck.ok ? 'healthy' : 'failing') : 'unknown';
  const checks = checkDocs.map(serializeCheck);
  const deploys = deployDocs.map(serializeDeploy);

  const events = [
    ...deploys.map((dep) => ({
      id: `deploy-${dep.id}`,
      type: 'deploy',
      at: dep.deployedAt,
      commitSha: dep.commitSha,
      message: dep.message,
      author: dep.author,
    })),
    ...checks.map((chk) => ({
      id: `check-${chk.id}`,
      type: 'check',
      at: chk.at,
      ok: chk.ok,
      statusCode: chk.statusCode,
      latencyMs: chk.latencyMs,
      errorType: chk.errorType,
    })),
    {
      id: `incident-opened-${doc._id}`,
      type: 'incident_opened',
      at: doc.detectedAt,
      startedAt: doc.startedAt,
      firstError: doc.firstError,
    },
    ...(doc.resolvedAt
      ? [
          {
            id: `incident-resolved-${doc._id}`,
            type: 'incident_resolved',
            at: doc.resolvedAt,
          },
        ]
      : []),
  ].sort((a, b) => {
    const timeDiff = new Date(a.at).getTime() - new Date(b.at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return (EVENT_TYPE_ORDER[a.type] ?? 9) - (EVENT_TYPE_ORDER[b.type] ?? 9);
  });

  return {
    incident: {
      ...serializeIncident(doc, service),
      service: service
        ? {
            id: String(service._id),
            name: service.name,
            url: service.url,
            state: service.state,
          }
        : null,
    },
    windowStart,
    windowEnd,
    checksRetentionExpired,
    initialState,
    checks,
    deploys,
    events,
  };
}
