import { formatDuration } from '../../api/format.js';

function formatShortOffset(deployedAt, startedAt) {
  const gapSec = Math.max(
    0,
    Math.round((new Date(startedAt).getTime() - new Date(deployedAt).getTime()) / 1000),
  );
  if (gapSec < 60) {
    return `${gapSec} s before`;
  }
  const mins = Math.round(gapSec / 60);
  return `${mins} min before`;
}

/**
 * Summarizes current fleet telemetry strictly from observed service states and active incident data.
 * Uses plain, quiet statements for healthy state and concise suspect attribution during outages.
 *
 * @param {Array<Record<string, any>>} services
 * @param {number} nowMs
 * @param {{ activeIncident?: Record<string, any> | null }} [options]
 */
export function buildSummary(services, nowMs, options = {}) {
  if (services.length === 0) {
    return null;
  }

  const down = services.filter((s) => s.state === 'down');
  const failing = services.filter((s) => s.state === 'failing');
  const unknown = services.filter((s) => s.state === 'unknown');
  const total = services.length;
  const affectedCount = down.length + failing.length;

  if (down.length > 0) {
    const lead = down[0];
    const since = lead.failureStart ? formatDuration(lead.failureStart, nowMs) : '0 s';
    const baseSub = `${affectedCount} of ${total} ${total === 1 ? 'service' : 'services'} affected.`;
    const inc = options.activeIncident;
    const hasMatchingSuspect =
      inc?.suspectDeploy?.commitSha &&
      inc?.startedAt &&
      (!inc.serviceId || inc.serviceId === lead.id);

    const suspectSha = hasMatchingSuspect ? inc.suspectDeploy.commitSha.slice(0, 7) : null;
    const suspectWhen = hasMatchingSuspect
      ? formatShortOffset(inc.suspectDeploy.deployedAt, inc.startedAt)
      : null;

    return {
      tone: 'down',
      title: `${lead.name} has been down for ${since}.`,
      baseSubtitle: baseSub,
      suspectSha,
      suspectWhen,
      incidentId: inc?.id ?? null,
    };
  }

  if (failing.length > 0) {
    const lead = failing[0];
    const since = lead.failureStart ? formatDuration(lead.failureStart, nowMs) : '0 s';
    return {
      tone: 'warn',
      title: `${lead.name} has been failing for ${since}.`,
      baseSubtitle: `${affectedCount} of ${total} ${total === 1 ? 'service' : 'services'} affected.`,
      suspectSha: null,
      suspectWhen: null,
      incidentId: null,
    };
  }

  if (unknown.length === total) {
    return {
      tone: 'neutral',
      title: `Monitoring ${total} ${total === 1 ? 'service' : 'services'}.`,
      baseSubtitle: 'Waiting for first check.',
      suspectSha: null,
      suspectWhen: null,
      incidentId: null,
    };
  }

  if (unknown.length > 0) {
    const healthy = total - unknown.length;
    return {
      tone: 'neutral',
      title: `${healthy} of ${total} services ${healthy === 1 ? 'is' : 'are'} operational.`,
      baseSubtitle: `Waiting for first check on ${unknown.length} ${unknown.length === 1 ? 'service' : 'services'}.`,
      suspectSha: null,
      suspectWhen: null,
      incidentId: null,
    };
  }

  return {
    tone: 'ok',
    title: total === 1 ? '1 service is operational.' : `All ${total} services are operational.`,
    baseSubtitle: null,
    suspectSha: null,
    suspectWhen: null,
    incidentId: null,
  };
}
