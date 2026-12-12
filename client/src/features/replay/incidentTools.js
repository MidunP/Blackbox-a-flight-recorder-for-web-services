/** Keep all gaps in the server window, including periods without checks. */
export function replayBounds(replay, sortedEvents) {
  const from = Date.parse(replay?.windowStart ?? replay?.window?.from);
  const to = Date.parse(replay?.windowEnd ?? replay?.window?.to);
  const start = Number.isFinite(from) ? from : (sortedEvents[0]?.timeMs ?? Date.now() - 1800000);
  const end = Number.isFinite(to) ? to : (sortedEvents.at(-1)?.timeMs ?? Date.now());
  return { windowStartMs: start, windowEndMs: Math.max(start + 1000, end) };
}

/** Build a portable incident summary without endpoint URLs, webhook bodies or credentials. */
export function incidentReport(replay, suspect) {
  const incident = replay.incident;
  const start = Date.parse(incident.startedAt);
  const end = Date.parse(incident.resolvedAt ?? replay.windowEnd);
  let recordedChecks = 0;
  let failedChecks = 0;
  for (const check of replay.checks) {
    const at = Date.parse(check.at);
    if (at >= start && at <= end) {
      recordedChecks++;
      if (!check.ok) failedChecks++;
    }
  }
  return {
    incidentId: incident.id,
    service: incident.serviceName ?? incident.service?.name ?? null,
    status: incident.status,
    startedAt: incident.startedAt,
    detectedAt: incident.detectedAt,
    resolvedAt: incident.resolvedAt ?? null,
    firstError: incident.firstError,
    suspectDeploy: suspect
      ? {
          commitSha: suspect.commitSha,
          deployedAt: suspect.deployedAt,
          basis: 'Time proximity only',
        }
      : null,
    observedThrough: replay.windowEnd,
    checksRetentionExpired: Boolean(replay.checksRetentionExpired),
    recordedChecks,
    failedChecks,
    timeline: replay.events
      .filter((event) => event.type !== 'check')
      .map(({ type, at, commitSha }) => ({ type, at, ...(commitSha ? { commitSha } : {}) })),
  };
}

/** Produce navigation points from recorded timestamps only. */
export function milestones(incident, suspect) {
  return [
    ['Suspect deploy', suspect?.deployedAt],
    ['First failure', incident?.startedAt],
    ['Detected', incident?.detectedAt],
    ['Resolved', incident?.resolvedAt],
  ]
    .map(([label, at]) => ({ label, timeMs: Date.parse(at) }))
    .filter((point) => Number.isFinite(point.timeMs));
}
