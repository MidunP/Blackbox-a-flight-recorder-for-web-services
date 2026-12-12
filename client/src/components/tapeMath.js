/**
 * Pure time-to-position and latency normalization math for the flight-recorder Tape.
 * Contains no DOM, timer, or network dependencies so all axis math is directly testable.
 */

export const DESKTOP_WINDOW_MINUTES = 30;
export const MOBILE_WINDOW_MINUTES = 10;

/**
 * Converts a timestamp to an exact percentage [0..100] within [windowStartMs, windowEndMs].
 * Returns null if the timestamp is invalid or outside the window (never clamps outliers onto edges).
 *
 * @param {Date | string | number} at
 * @param {number} windowStartMs
 * @param {number} windowEndMs
 * @returns {number | null}
 */
export function timeToPositionPct(at, windowStartMs, windowEndMs) {
  const ms = at instanceof Date ? at.getTime() : new Date(at).getTime();
  if (
    !Number.isFinite(ms) ||
    !Number.isFinite(windowStartMs) ||
    !Number.isFinite(windowEndMs) ||
    windowEndMs <= windowStartMs
  ) {
    return null;
  }
  if (ms < windowStartMs || ms > windowEndMs) {
    return null;
  }
  const pct = ((ms - windowStartMs) / (windowEndMs - windowStartMs)) * 100;
  return Number(pct.toFixed(4));
}

/**
 * Computes a shared latency ceiling across a list of checks so rows remain visually comparable.
 * Ignores failed checks so timeout durations do not compress healthy latency ticks.
 *
 * @param {Array<{ ok: boolean, latencyMs?: number }>} checks
 * @returns {number}
 */
export function computeTapeLatencyScale(checks) {
  const okLatencies = (checks ?? [])
    .filter((c) => c.ok && typeof c.latencyMs === 'number' && c.latencyMs >= 0)
    .map((c) => c.latencyMs);
  if (okLatencies.length === 0) {
    return 100;
  }
  const maxMs = Math.max(...okLatencies);
  return Math.max(100, Math.ceil(maxMs / 25) * 25);
}

/**
 * Computes normalized vertical height ratio [0.22..1] for one check tick.
 * Failed checks always occupy full height (1) so outages stand out as solid down blocks.
 *
 * @param {{ ok: boolean, latencyMs?: number }} check
 * @param {number} maxLatencyMs
 * @returns {number}
 */
export function computeTickHeightRatio(check, maxLatencyMs) {
  if (!check.ok) {
    return 1;
  }
  const latency = Math.max(0, Number(check.latencyMs ?? 0));
  const scale = Math.max(100, Number(maxLatencyMs || 100));
  const normalized = Math.min(1, latency / scale);
  return Number((0.22 + normalized * 0.72).toFixed(4));
}

/**
 * Projects check and deploy events onto a fixed [windowStartMs, windowEndMs] tape strip
 * alongside a factual screen-reader summary.
 *
 * @param {{
 *   checks?: Array<{ id?: string, at: string | Date, ok: boolean, latencyMs?: number, statusCode?: number | null, errorType?: string | null }>,
 *   deploys?: Array<{ id?: string, commitSha: string, message: string, author: string, deployedAt: string | Date }>,
 *   windowStartMs: number,
 *   windowEndMs: number,
 *   maxLatencyMs?: number,
 *   windowMinutes?: number
 * }} params
 */
export function buildTapeModel({
  checks = [],
  deploys = [],
  windowStartMs,
  windowEndMs,
  maxLatencyMs,
  windowMinutes = DESKTOP_WINDOW_MINUTES,
}) {
  const scale = maxLatencyMs ?? computeTapeLatencyScale(checks);
  const ticks = [];

  for (let i = 0; i < checks.length; i += 1) {
    const check = checks[i];
    const xPct = timeToPositionPct(check.at, windowStartMs, windowEndMs);
    if (xPct === null) continue;
    ticks.push({
      id: check.id ?? `chk-${i}-${check.at}`,
      at: check.at,
      xPct,
      ok: Boolean(check.ok),
      latencyMs: check.latencyMs ?? 0,
      statusCode: check.statusCode ?? null,
      errorType: check.errorType ?? null,
      heightRatio: computeTickHeightRatio(check, scale),
    });
  }

  const deployMarkers = [];
  for (let i = 0; i < deploys.length; i += 1) {
    const deploy = deploys[i];
    const xPct = timeToPositionPct(deploy.deployedAt, windowStartMs, windowEndMs);
    if (xPct === null) continue;
    deployMarkers.push({
      id: deploy.id ?? `dep-${i}-${deploy.commitSha}`,
      shortSha: String(deploy.commitSha ?? '').slice(0, 7),
      message: deploy.message ?? '',
      author: deploy.author ?? '',
      deployedAt: deploy.deployedAt,
      xPct,
    });
  }

  const failCount = ticks.filter((t) => !t.ok).length;
  const passCount = ticks.length - failCount;

  let ariaSummary;
  if (ticks.length === 0 && deployMarkers.length === 0) {
    ariaSummary = `No checks or deploys recorded in the last ${windowMinutes} minutes.`;
  } else {
    const parts = [
      `${ticks.length} ${ticks.length === 1 ? 'check' : 'checks'} in the last ${windowMinutes} minutes`,
    ];
    if (passCount > 0) parts.push(`${passCount} passing`);
    if (failCount > 0) parts.push(`${failCount} failed`);
    if (deployMarkers.length > 0) {
      const shas = deployMarkers.map((d) => d.shortSha).join(', ');
      parts.push(
        `${deployMarkers.length} ${deployMarkers.length === 1 ? 'deploy' : 'deploys'} (${shas})`,
      );
    }
    ariaSummary = `${parts.join(', ')}.`;
  }

  return {
    ticks,
    deployMarkers,
    ariaSummary,
  };
}

/**
 * Generates shared axis labels matching the current responsive tape window.
 * @param {number} windowMinutes
 * @returns {Array<{ label: string, xPct: number }>}
 */
export function getSharedAxisTicks(windowMinutes = DESKTOP_WINDOW_MINUTES) {
  if (windowMinutes === MOBILE_WINDOW_MINUTES) {
    return [
      { label: '-10m', xPct: 0 },
      { label: '-5m', xPct: 50 },
      { label: 'now', xPct: 100 },
    ];
  }
  return [
    { label: '-30m', xPct: 0 },
    { label: '-20m', xPct: 33.3333 },
    { label: '-10m', xPct: 66.6667 },
    { label: 'now', xPct: 100 },
  ];
}
