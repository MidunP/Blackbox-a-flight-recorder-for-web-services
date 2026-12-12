const EVENT_TYPE_ORDER = {
  deploy: 0,
  check: 1,
  incident_opened: 2,
  incident_resolved: 3,
};

/**
 * Sorts replay events chronologically with deterministic same-timestamp tie breaking.
 * @param {Array<Record<string, any>>} events
 * @returns {Array<Record<string, any>>}
 */
export function sortReplayEvents(events) {
  return [...events].sort((a, b) => {
    const timeDiff = new Date(a.at).getTime() - new Date(b.at).getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return (EVENT_TYPE_ORDER[a.type] ?? 9) - (EVENT_TYPE_ORDER[b.type] ?? 9);
  });
}

/**
 * Pure function computing the reconstructed service and incident state at any timestamp `time`
 * from a chronological stream of replay events.
 *
 * @param {Array<Record<string, any>>} events
 * @param {Date | string | number} time
 * @param {{ initialState?: 'unknown' | 'healthy' | 'failing' | 'down' }} [options]
 */
export function buildFrame(events, time, options = {}) {
  return buildSortedFrame(sortReplayEvents(events), time, options);
}

/** Reuse the timeline sorted by the player across playback ticks. */
export function buildSortedFrame(sorted, time, options = {}) {
  const targetMs = new Date(time).getTime();

  let state = options.initialState ?? 'unknown';
  let incidentStatus = 'none';
  let failStreak = 0;
  let successStreak = 0;
  let failureStart = null;
  let activeEventIndex = -1;
  let activeEvent = null;
  let lastCheck = null;
  let latestDeploy = null;
  const visibleChecks = [];
  const visibleDeploys = [];
  let eventsUpToTime = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const ev = sorted[i];
    const evMs = new Date(ev.at).getTime();
    if (Number.isNaN(targetMs) || evMs > targetMs) {
      break;
    }

    eventsUpToTime += 1;
    activeEventIndex = i;
    activeEvent = ev;

    if (ev.type === 'deploy') {
      latestDeploy = ev;
      visibleDeploys.push(ev);
      continue;
    }

    if (ev.type === 'check') {
      lastCheck = ev;
      visibleChecks.push(ev);

      if (ev.ok) {
        if (state === 'down') {
          successStreak += 1;
          failStreak = 0;
          if (successStreak >= 2) {
            state = 'healthy';
            failureStart = null;
            if (incidentStatus === 'open') {
              incidentStatus = 'resolved';
            }
          }
        } else {
          const wasHealthy = state === 'healthy';
          state = 'healthy';
          failStreak = 0;
          successStreak = wasHealthy ? successStreak + 1 : 1;
          failureStart = null;
        }
      } else {
        failStreak += 1;
        successStreak = 0;
        if (state !== 'down') {
          if (failStreak === 1) {
            failureStart = ev.at;
          }
          if (failStreak >= 3) {
            state = 'down';
            if (incidentStatus === 'none') {
              incidentStatus = 'open';
            }
          } else {
            state = 'failing';
          }
        }
      }
      continue;
    }

    if (ev.type === 'incident_opened') {
      state = 'down';
      incidentStatus = 'open';
      failureStart = ev.startedAt ?? failureStart ?? ev.at;
      continue;
    }

    if (ev.type === 'incident_resolved') {
      state = 'healthy';
      incidentStatus = 'resolved';
      failStreak = 0;
      failureStart = null;
    }
  }

  return {
    timeMs: targetMs,
    state,
    incidentStatus,
    failStreak,
    successStreak,
    failureStart,
    activeEventIndex,
    activeEvent,
    lastCheck,
    latestDeploy,
    visibleChecks,
    visibleDeploys,
    eventsUpToTime,
  };
}
