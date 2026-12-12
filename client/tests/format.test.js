import { describe, expect, it } from 'vitest';
import {
  buildMonitoringSummary,
  buildShortScheduleSummary,
  computeMedianLatency,
  computeUptimePercent,
  formatBeforeFailureOffset,
  formatDuration,
  formatIncidentListDate,
  formatRelativeCheck,
  INVALID_URL_MESSAGE,
  msToTimeoutSecInput,
  timeoutSecToMs,
  validateServiceForm,
} from '../src/api/format.js';

describe('client format and validation helpers', () => {
  it('formats relative check timestamps, durations, and deploy offsets', () => {
    const now = 1_700_000_000_000;
    expect(formatRelativeCheck(null, now)).toBe('never checked');
    expect(formatRelativeCheck(new Date(now - 6000), now)).toBe('checked 6s ago');
    expect(formatRelativeCheck(new Date(now - 125_000), now)).toBe('checked 2m ago');
    expect(formatDuration(new Date(now - 252_000), now)).toBe('4 min 12 s');
    expect(formatBeforeFailureOffset(new Date(now - 120_000), new Date(now))).toBe(
      '2 min before failure',
    );
    expect(formatIncidentListDate(new Date(now), now)).toMatch(/^Today \d{2}:\d{2}$/);
  });

  it('computes uptime and median latency while excluding failed checks from latency', () => {
    expect(computeUptimePercent([])).toBeNull();
    expect(computeMedianLatency([])).toBeNull();

    const checks = [
      { ok: true, latencyMs: 100 },
      { ok: false, latencyMs: 5000 },
      { ok: true, latencyMs: 140 },
      { ok: true, latencyMs: 200 },
    ];
    expect(computeUptimePercent(checks)).toBe('75.0%');
    expect(computeMedianLatency(checks)).toBe(140);
  });

  it('validates service form fields including URL copy and timeout < interval rule', () => {
    const ok = validateServiceForm({
      name: 'Checkout API',
      url: 'https://api.example.com/health',
      intervalSec: 30,
      timeoutMs: 3000,
      expectedStatus: 200,
    });
    expect(ok).toEqual({});

    const bad = validateServiceForm({
      name: '',
      url: 'ftp://example.com',
      intervalSec: 10,
      timeoutMs: 10000,
      expectedStatus: 99,
    });
    expect(bad.name).toBeTruthy();
    expect(bad.url).toBe(INVALID_URL_MESSAGE);
    expect(bad.timeoutMs).toMatch(/10000 ms/);
    expect(bad.expectedStatus).toBeTruthy();
  });

  it('converts timeout seconds cleanly and validates seconds-based configurations', () => {
    expect(msToTimeoutSecInput(500)).toBe('0.5');
    expect(msToTimeoutSecInput(3000)).toBe('3');
    expect(msToTimeoutSecInput(1250)).toBe('1.25');

    expect(timeoutSecToMs('0.29')).toBe(290);
    expect(timeoutSecToMs('0.5')).toBe(500);
    expect(Number.isNaN(timeoutSecToMs(''))).toBe(true);
    expect(Number.isNaN(timeoutSecToMs('-1'))).toBe(true);

    const validSec = validateServiceForm({
      name: 'Billing API',
      url: 'https://api.example.com/health',
      intervalSec: '60',
      timeoutSec: '0.5',
      expectedStatus: '204',
    });
    expect(validSec).toEqual({});

    const overlapSec = validateServiceForm({
      name: 'Billing API',
      url: 'https://api.example.com/health',
      intervalSec: '10',
      timeoutSec: '10',
      expectedStatus: '200',
    });
    expect(overlapSec.timeoutSec).toMatch(/less than 10 s/i);

    const tinySec = validateServiceForm({
      name: 'Billing API',
      url: 'https://api.example.com/health',
      intervalSec: '10',
      timeoutSec: '0.05',
      expectedStatus: '200',
    });
    expect(tinySec.timeoutSec).toMatch(/0\.1 s/);

    const summary = buildMonitoringSummary({
      intervalSec: 60,
      timeoutMs: 500,
      expectedStatus: 204,
    });
    expect(summary).toContain('every 1 minute');
    expect(summary).toContain('HTTP 204');
    expect(summary).toContain('0.5 s timeout');
    expect(summary).toContain('3 consecutive failures');
    expect(summary).toContain('2 consecutive successful checks');

    const shortSummary = buildShortScheduleSummary({
      intervalSec: 30,
      timeoutMs: 3000,
      expectedStatus: 200,
    });
    expect(shortSummary.headline).toBe(
      'Checks every 30 s expecting HTTP 200. An incident opens after about 90 s of failures.',
    );
    expect(shortSummary.detail).toContain('3 consecutive failures');
    expect(shortSummary.detail).toContain('2 consecutive passing checks');
  });
});
