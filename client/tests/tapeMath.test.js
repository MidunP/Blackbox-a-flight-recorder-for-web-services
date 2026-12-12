import { describe, expect, it } from 'vitest';
import {
  buildTapeModel,
  computeTapeLatencyScale,
  computeTickHeightRatio,
  getSharedAxisTicks,
  timeToPositionPct,
} from '../src/components/tapeMath.js';

describe('tapeMath pure time-to-position helpers', () => {
  const start = 1_700_000_000_000;
  const end = start + 30 * 60 * 1000;

  it('maps timestamps accurately within [windowStartMs, windowEndMs] and excludes outliers', () => {
    expect(timeToPositionPct(start, start, end)).toBe(0);
    expect(timeToPositionPct(start + 15 * 60 * 1000, start, end)).toBe(50);
    expect(timeToPositionPct(end, start, end)).toBe(100);
    expect(timeToPositionPct(start - 1, start, end)).toBeNull();
    expect(timeToPositionPct(end + 1, start, end)).toBeNull();
    expect(timeToPositionPct('not-a-date', start, end)).toBeNull();
  });

  it('computes shared latency scales ignoring failed checks and full height ratios for failures', () => {
    const checks = [
      { ok: true, latencyMs: 42 },
      { ok: true, latencyMs: 118 },
      { ok: false, latencyMs: 5000 },
    ];
    expect(computeTapeLatencyScale(checks)).toBe(125);
    expect(computeTickHeightRatio({ ok: false, latencyMs: 14 }, 125)).toBe(1);
    const fastRatio = computeTickHeightRatio({ ok: true, latencyMs: 10 }, 125);
    const slowRatio = computeTickHeightRatio({ ok: true, latencyMs: 120 }, 125);
    expect(fastRatio).toBeGreaterThanOrEqual(0.22);
    expect(slowRatio).toBeGreaterThan(fastRatio);
    expect(slowRatio).toBeLessThan(1);
  });

  it('projects checks, deploy diamonds, and screen-reader summary cleanly while excluding out-of-window events', () => {
    const model = buildTapeModel({
      windowStartMs: start,
      windowEndMs: end,
      checks: [
        { id: 'old', at: new Date(start - 60_000), ok: true, latencyMs: 50 },
        { id: 'c1', at: new Date(start + 10 * 60_000), ok: true, latencyMs: 90, statusCode: 200 },
        {
          id: 'c2',
          at: new Date(start + 20 * 60_000),
          ok: false,
          statusCode: 500,
          errorType: 'unexpected_status',
        },
      ],
      deploys: [
        {
          id: 'd1',
          commitSha: 'a1f9c3e99',
          message: 'switch client',
          author: 'R. Kumar',
          deployedAt: new Date(start + 18 * 60_000),
        },
      ],
    });

    expect(model.ticks).toHaveLength(2);
    expect(model.ticks[0].xPct).toBeCloseTo(33.3333, 3);
    expect(model.ticks[1].xPct).toBeCloseTo(66.6667, 3);
    expect(model.ticks[1].heightRatio).toBe(1);
    expect(model.deployMarkers).toHaveLength(1);
    expect(model.deployMarkers[0].shortSha).toBe('a1f9c3e');
    expect(model.deployMarkers[0].xPct).toBe(60);
    expect(model.ariaSummary).toBe(
      '2 checks in the last 30 minutes, 1 passing, 1 failed, 1 deploy (a1f9c3e).',
    );
  });

  it('returns aligned shared axis ticks for desktop (30m) and mobile (10m)', () => {
    expect(getSharedAxisTicks(30).map((t) => t.label)).toEqual(['-30m', '-20m', '-10m', 'now']);
    expect(getSharedAxisTicks(10).map((t) => t.label)).toEqual(['-10m', '-5m', 'now']);
  });
});
