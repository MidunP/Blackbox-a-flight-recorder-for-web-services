import { describe, expect, it } from 'vitest';
import { buildFrame } from '../src/features/replay/buildFrame.js';

const t = (sec) => new Date(1_700_000_000_000 + sec * 1000).toISOString();

const sampleEvents = [
  { id: 'c0', type: 'check', at: t(0), ok: true, statusCode: 200, latencyMs: 42, errorType: null },
  {
    id: 'd1',
    type: 'deploy',
    at: t(30),
    commitSha: 'a1f9c3e',
    message: 'switch payment client',
    author: 'R. Kumar',
  },
  {
    id: 'c1',
    type: 'check',
    at: t(60),
    ok: false,
    statusCode: 500,
    latencyMs: 14,
    errorType: 'unexpected_status',
  },
  {
    id: 'c2',
    type: 'check',
    at: t(70),
    ok: false,
    statusCode: 500,
    latencyMs: 16,
    errorType: 'unexpected_status',
  },
  {
    id: 'c3',
    type: 'check',
    at: t(80),
    ok: false,
    statusCode: 500,
    latencyMs: 12,
    errorType: 'unexpected_status',
  },
  {
    id: 'io',
    type: 'incident_opened',
    at: t(80),
    startedAt: t(60),
    firstError: 'HTTP 500',
  },
  { id: 'c4', type: 'check', at: t(90), ok: true, statusCode: 200, latencyMs: 38, errorType: null },
  {
    id: 'c5',
    type: 'check',
    at: t(100),
    ok: true,
    statusCode: 200,
    latencyMs: 35,
    errorType: null,
  },
  { id: 'ir', type: 'incident_resolved', at: t(100) },
];

describe('buildFrame', () => {
  it('returns initial state with no events before the first event timestamp', () => {
    const frame = buildFrame(sampleEvents, t(-5), { initialState: 'healthy' });
    expect(frame.state).toBe('healthy');
    expect(frame.incidentStatus).toBe('none');
    expect(frame.activeEventIndex).toBe(-1);
    expect(frame.visibleChecks).toEqual([]);
    expect(frame.latestDeploy).toBeNull();
  });

  it('tracks deploy, failing streak, outage open, single-success hold, and resolve step by step', () => {
    const atDeploy = buildFrame(sampleEvents, t(35));
    expect(atDeploy.state).toBe('healthy');
    expect(atDeploy.latestDeploy?.commitSha).toBe('a1f9c3e');
    expect(atDeploy.activeEvent?.id).toBe('d1');

    const atFail2 = buildFrame(sampleEvents, t(70));
    expect(atFail2.state).toBe('failing');
    expect(atFail2.failStreak).toBe(2);
    expect(atFail2.incidentStatus).toBe('none');
    expect(atFail2.failureStart).toBe(t(60));

    const atFail3 = buildFrame(sampleEvents, t(80));
    expect(atFail3.state).toBe('down');
    expect(atFail3.incidentStatus).toBe('open');
    expect(atFail3.activeEvent?.type).toBe('incident_opened');

    const atRecover1 = buildFrame(sampleEvents, t(90));
    expect(atRecover1.state).toBe('down');
    expect(atRecover1.successStreak).toBe(1);
    expect(atRecover1.incidentStatus).toBe('open');

    const atResolved = buildFrame(sampleEvents, t(100));
    expect(atResolved.state).toBe('healthy');
    expect(atResolved.incidentStatus).toBe('resolved');
    expect(atResolved.activeEvent?.type).toBe('incident_resolved');
    expect(atResolved.visibleChecks).toHaveLength(6);
  });

  it('produces identical output regardless of input event array ordering or scrubbing backwards', () => {
    const reversed = [...sampleEvents].reverse();
    const forward = buildFrame(sampleEvents, t(70));
    const scrubbedBack = buildFrame(reversed, t(70));
    expect(scrubbedBack).toEqual(forward);
  });
});
