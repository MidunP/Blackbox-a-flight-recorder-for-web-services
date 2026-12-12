export const INVALID_URL_MESSAGE = 'Enter a full address, such as https://api.example.com/health';
export const FAILURES_TO_OPEN_INCIDENT = 3;
export const SUCCESSES_TO_RESOLVE_INCIDENT = 2;
export const INTERVAL_PRESETS = [10, 30, 60, 300];
export const EXPECTED_STATUS_PRESETS = [200, 201, 204];

/**
 * Formats integer timeout milliseconds into a clean human-readable seconds input string.
 * @param {number | null | undefined} timeoutMs
 * @returns {string}
 */
export function msToTimeoutSecInput(timeoutMs) {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) {
    return '3';
  }
  return String(Number((timeoutMs / 1000).toFixed(3)));
}

/**
 * Converts a seconds input string or number into integer milliseconds without float drift.
 * Returns NaN for blank or invalid numeric inputs.
 * @param {string | number | null | undefined} value
 * @returns {number}
 */
export function timeoutSecToMs(value) {
  const raw = String(value ?? '').trim();
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) {
    return NaN;
  }
  const secs = Number(raw);
  if (!Number.isFinite(secs)) {
    return NaN;
  }
  return Math.round(secs * 1000);
}

/**
 * Formats check intervals concisely in seconds or exact minutes.
 * @param {number} intervalSec
 * @returns {string}
 */
export function formatIntervalReadable(intervalSec) {
  if (!Number.isInteger(intervalSec) || intervalSec < 10) {
    return 'your chosen interval';
  }
  if (intervalSec >= 60 && intervalSec % 60 === 0) {
    const mins = intervalSec / 60;
    return mins === 1 ? '1 minute' : `${mins} minutes`;
  }
  return `${intervalSec} seconds`;
}

/**
 * Formats timeout milliseconds into readable seconds text (e.g. "0.5 s", "3 s").
 * @param {number} timeoutMs
 * @returns {string}
 */
export function formatTimeoutReadable(timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 100) {
    return 'your request timeout';
  }
  return `${msToTimeoutSecInput(timeoutMs)} s`;
}

/**
 * Builds an accurate monitoring summary strictly from real backend transition thresholds.
 * @param {{ intervalSec: number, timeoutMs: number, expectedStatus: number }} config
 * @returns {string}
 */
export function buildMonitoringSummary({ intervalSec, timeoutMs, expectedStatus }) {
  const intervalText = formatIntervalReadable(intervalSec);
  const timeoutValid =
    Number.isInteger(timeoutMs) &&
    timeoutMs >= 100 &&
    (!Number.isInteger(intervalSec) || timeoutMs < intervalSec * 1000);
  const statusValid =
    Number.isInteger(expectedStatus) && expectedStatus >= 100 && expectedStatus <= 599;

  const expectation = statusValid ? ` expecting HTTP ${expectedStatus}` : '';
  const deadline = timeoutValid ? ` with a ${formatTimeoutReadable(timeoutMs)} timeout` : '';

  return `Blackbox will check this endpoint every ${intervalText}${expectation}${deadline}. An incident opens after ${FAILURES_TO_OPEN_INCIDENT} consecutive failures and resolves after ${SUCCESSES_TO_RESOLVE_INCIDENT} consecutive successful checks.`;
}

/**
 * Formats a plain concise monitoring summary for side-by-side configuration review.
 * @param {{ intervalSec: number, timeoutMs: number, expectedStatus: number }} config
 * @returns {{ headline: string, detail: string }}
 */
export function buildShortScheduleSummary({ intervalSec, timeoutMs, expectedStatus }) {
  const validInterval = Number.isInteger(intervalSec) && intervalSec >= 10 && intervalSec <= 3600;
  const intervalShort = validInterval
    ? intervalSec >= 60 && intervalSec % 60 === 0
      ? `${intervalSec / 60} min`
      : `${intervalSec} s`
    : 'your interval';

  const openWindowSec = validInterval ? intervalSec * FAILURES_TO_OPEN_INCIDENT : null;
  const openWindowText =
    openWindowSec === null
      ? `${FAILURES_TO_OPEN_INCIDENT} consecutive failures`
      : openWindowSec >= 60 && openWindowSec % 60 === 0
        ? `about ${openWindowSec / 60} min of failures`
        : `about ${openWindowSec} s of failures`;

  const timeoutValid =
    Number.isInteger(timeoutMs) &&
    timeoutMs >= 100 &&
    (!validInterval || timeoutMs < intervalSec * 1000);
  const statusValid =
    Number.isInteger(expectedStatus) && expectedStatus >= 100 && expectedStatus <= 599;

  const statusPart = statusValid ? ` expecting HTTP ${expectedStatus}` : '';
  const timeoutPart = timeoutValid ? `${formatTimeoutReadable(timeoutMs)}` : 'valid timeout';

  return {
    headline: `Checks every ${intervalShort}${statusPart}. An incident opens after ${openWindowText}.`,
    detail: `Times out at ${timeoutPart} per probe, opens one incident after ${FAILURES_TO_OPEN_INCIDENT} consecutive failures, and resolves after ${SUCCESSES_TO_RESOLVE_INCIDENT} consecutive passing checks.`,
  };
}

/**
 * Formats a compact relative timestamp such as "checked 6s ago".
 * @param {string | Date | null | undefined} dateValue
 * @param {number} [nowMs]
 * @returns {string}
 */
export function formatRelativeCheck(dateValue, nowMs = Date.now()) {
  if (!dateValue) {
    return 'never checked';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(dateValue).getTime()) / 1000));
  if (diffSec < 60) {
    return `checked ${diffSec}s ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `checked ${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `checked ${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `checked ${diffDays}d ago`;
}

/**
 * Formats an elapsed duration in plain units (e.g. "4 min 12 s").
 * @param {string | Date | null | undefined} startValue
 * @param {string | Date | number | null | undefined} [endValue]
 * @returns {string}
 */
export function formatDuration(startValue, endValue = Date.now()) {
  if (!startValue) {
    return '0 s';
  }
  const startMs = new Date(startValue).getTime();
  const endMs = typeof endValue === 'number' ? endValue : new Date(endValue).getTime();
  const totalSec = Math.max(0, Math.floor((endMs - startMs) / 1000));

  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hours > 0) {
    return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins} min ${secs} s` : `${mins} min`;
  }
  return `${secs} s`;
}

/**
 * Formats an exact 24-hour clock time ("HH:MM:SS") for incident detail pages.
 * @param {string | Date | null | undefined} dateValue
 * @returns {string}
 */
export function formatExactTime(dateValue) {
  if (!dateValue) {
    return '—';
  }
  const d = new Date(dateValue);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Formats incident timestamps for list views ("Today 11:42" or "Dec 11, 11:42").
 * @param {string | Date} dateValue
 * @param {number} [nowMs]
 * @returns {string}
 */
export function formatIncidentListDate(dateValue, nowMs = Date.now()) {
  const date = new Date(dateValue);
  const now = new Date(nowMs);
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return `Today ${hhmm}`;
  }

  const month = date.toLocaleString('en-US', { month: 'short' });
  return `${month} ${date.getDate()}, ${hhmm}`;
}

/**
 * Formats the time gap between a deploy and incident start.
 * @param {string | Date} deployedAt
 * @param {string | Date} startedAt
 * @returns {string}
 */
export function formatBeforeFailureOffset(deployedAt, startedAt) {
  const gapSec = Math.max(
    0,
    Math.round((new Date(startedAt).getTime() - new Date(deployedAt).getTime()) / 1000),
  );
  if (gapSec < 60) {
    return `${gapSec} s before failure`;
  }
  const mins = Math.round(gapSec / 60);
  return `${mins} min before failure`;
}

/**
 * Formats latest metric cell on service rows (latency or error label).
 * @param {{ state: string, lastLatencyMs: number | null, lastErrorType: string | null }} service
 * @returns {string}
 */
export function formatServiceMetric(service) {
  if (service.lastErrorType) {
    return service.lastErrorType === 'unexpected_status'
      ? 'bad status'
      : service.lastErrorType.replace(/_/g, ' ');
  }
  if (typeof service.lastLatencyMs === 'number') {
    return `${service.lastLatencyMs} ms`;
  }
  return '—';
}

/**
 * Computes uptime percentage from a list of checks.
 * @param {Array<{ ok: boolean }>} checks
 * @returns {string | null}
 */
export function computeUptimePercent(checks) {
  if (!checks || checks.length === 0) {
    return null;
  }
  const okCount = checks.filter((c) => c.ok).length;
  const pct = (okCount / checks.length) * 100;
  return `${pct.toFixed(1)}%`;
}

/**
 * Computes median latency across passing checks.
 * @param {Array<{ ok: boolean, latencyMs: number }>} checks
 * @returns {number | null}
 */
export function computeMedianLatency(checks) {
  const values = checks
    .filter((c) => c.ok && typeof c.latencyMs === 'number')
    .map((c) => c.latencyMs)
    .sort((a, b) => a - b);

  if (values.length === 0) {
    return null;
  }
  const mid = Math.floor(values.length / 2);
  if (values.length % 2 === 1) {
    return values[mid];
  }
  return Math.round((values[mid - 1] + values[mid]) / 2);
}

/**
 * Parses an optional whole integer string cleanly (empty or non-digits -> NaN).
 * @param {string | number | null | undefined} value
 * @returns {number}
 */
function parseStrictInt(value) {
  const raw = String(value ?? '').trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return NaN;
  }
  return Number(raw);
}

/**
 * Validates service form fields consistently on blur and submit.
 * Supports either direct `timeoutMs` or human-readable `timeoutSec` input.
 *
 * @param {{
 *   name: string,
 *   url: string,
 *   intervalSec: string | number,
 *   timeoutMs?: string | number,
 *   timeoutSec?: string | number,
 *   expectedStatus: string | number
 * }} values
 * @returns {Record<string, string>}
 */
export function validateServiceForm(values) {
  const errors = {};
  const name = String(values.name ?? '').trim();
  if (!name) {
    errors.name = 'Enter a service name.';
  } else if (name.length > 100) {
    errors.name = 'Use 100 characters or fewer.';
  }

  const rawUrl = String(values.url ?? '').trim();
  try {
    const parsed = new URL(rawUrl);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      errors.url = INVALID_URL_MESSAGE;
    }
  } catch {
    errors.url = INVALID_URL_MESSAGE;
  }

  const intervalRaw = String(values.intervalSec ?? '').trim();
  const intervalSec = parseStrictInt(intervalRaw);
  if (!intervalRaw) {
    errors.intervalSec = 'Enter a check interval between 10 and 3600 seconds.';
  } else if (!Number.isInteger(intervalSec) || intervalSec < 10 || intervalSec > 3600) {
    errors.intervalSec = 'Enter a whole number between 10 and 3600 seconds.';
  }

  const usingSeconds = values.timeoutSec !== undefined;
  const timeoutMs = usingSeconds
    ? timeoutSecToMs(values.timeoutSec)
    : parseStrictInt(values.timeoutMs);

  if (usingSeconds) {
    const rawSec = String(values.timeoutSec ?? '').trim();
    if (!rawSec) {
      errors.timeoutSec = 'Enter a request timeout in seconds (at least 0.1 s).';
    } else if (!Number.isInteger(timeoutMs) || timeoutMs < 100) {
      errors.timeoutSec = 'Enter a timeout of at least 0.1 s (100 ms).';
    } else if (timeoutMs > 3_599_999) {
      errors.timeoutSec = 'Timeout must be under 3600 seconds.';
    } else if (
      Number.isInteger(intervalSec) &&
      intervalSec >= 10 &&
      timeoutMs >= intervalSec * 1000
    ) {
      errors.timeoutSec = `Timeout must be less than ${intervalSec} s (${intervalSec * 1000} ms) so checks cannot overlap.`;
    }
    if (errors.timeoutSec) {
      errors.timeoutMs = errors.timeoutSec;
    }
  } else if (!String(values.timeoutMs ?? '').trim()) {
    errors.timeoutMs = 'Enter a timeout of at least 100 ms.';
  } else if (!Number.isInteger(timeoutMs) || timeoutMs < 100) {
    errors.timeoutMs = 'Enter a timeout of at least 100 ms.';
  } else if (
    Number.isInteger(intervalSec) &&
    intervalSec >= 10 &&
    timeoutMs >= intervalSec * 1000
  ) {
    errors.timeoutMs = `Timeout must be less than ${intervalSec * 1000} ms (the check interval).`;
  }

  const statusRaw = String(values.expectedStatus ?? '').trim();
  const expectedStatus = parseStrictInt(statusRaw);
  if (
    !statusRaw ||
    !Number.isInteger(expectedStatus) ||
    expectedStatus < 100 ||
    expectedStatus > 599
  ) {
    errors.expectedStatus = 'Enter an HTTP status code from 100 to 599.';
  }

  return errors;
}
