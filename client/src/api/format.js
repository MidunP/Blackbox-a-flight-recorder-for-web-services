export const INVALID_URL_MESSAGE = 'Enter a full address, such as https://api.example.com/health';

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
 * Validates service form fields consistently on blur and submit.
 * @param {{
 *   name: string,
 *   url: string,
 *   intervalSec: string | number,
 *   timeoutMs: string | number,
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

  const intervalSec = Number(values.intervalSec);
  if (!Number.isInteger(intervalSec) || intervalSec < 10 || intervalSec > 3600) {
    errors.intervalSec = 'Enter a whole number between 10 and 3600 seconds.';
  }

  const timeoutMs = Number(values.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100) {
    errors.timeoutMs = 'Enter a timeout of at least 100 ms.';
  } else if (
    Number.isInteger(intervalSec) &&
    intervalSec >= 10 &&
    timeoutMs >= intervalSec * 1000
  ) {
    errors.timeoutMs = `Timeout must be less than ${intervalSec * 1000} ms (the check interval).`;
  }

  const expectedStatus = Number(values.expectedStatus);
  if (!Number.isInteger(expectedStatus) || expectedStatus < 100 || expectedStatus > 599) {
    errors.expectedStatus = 'Enter an HTTP status code from 100 to 599.';
  }

  return errors;
}
