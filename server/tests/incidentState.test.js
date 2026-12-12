import { describe, expect, it } from 'vitest';
import { evaluateCheckTransition, formatCheckError } from '../src/domain/incidentState.js';

const t = (sec) => new Date(1_700_000_000_000 + sec * 1000);

function baseService(overrides = {}) {
  return {
    state: 'unknown',
    failStreak: 0,
    successStreak: 0,
    failureStart: null,
    failureFirstError: null,
    ...overrides,
  };
}

function okCheck(sec) {
  return { at: t(sec), ok: true, statusCode: 200, errorType: null };
}

function failCheck(sec, { statusCode = 500, errorType = 'unexpected_status' } = {}) {
  return { at: t(sec), ok: false, statusCode, errorType };
}

describe('formatCheckError', () => {
  it('formats HTTP status errors, timeouts, SSRF blocks, and network errors', () => {
    expect(formatCheckError({ statusCode: 500, errorType: 'unexpected_status' })).toBe('HTTP 500');
    expect(formatCheckError({ statusCode: null, errorType: 'timeout' })).toBe('timeout');
    expect(formatCheckError({ statusCode: null, errorType: 'ssrf_blocked' })).toBe('ssrf_blocked');
    expect(formatCheckError({ statusCode: null, errorType: 'network_error' })).toBe(
      'network_error',
    );
  });
});

describe('evaluateCheckTransition', () => {
  it('moves unknown to healthy on first success without opening an incident', () => {
    const next = evaluateCheckTransition(baseService(), okCheck(10));
    expect(next).toEqual({
      nextState: 'healthy',
      failStreak: 0,
      successStreak: 1,
      failureStart: null,
      failureFirstError: null,
      incidentAction: null,
    });
  });

  it('recovers from fewer than 3 failures without opening an incident', () => {
    let svc = baseService({ state: 'healthy', successStreak: 5 });

    const f1 = evaluateCheckTransition(svc, failCheck(10, { statusCode: 503 }));
    expect(f1.nextState).toBe('failing');
    expect(f1.failStreak).toBe(1);
    expect(f1.failureStart).toEqual(t(10));
    expect(f1.failureFirstError).toBe('HTTP 503');
    expect(f1.incidentAction).toBeNull();

    svc = { ...svc, ...f1, state: f1.nextState };
    const f2 = evaluateCheckTransition(
      svc,
      failCheck(20, { statusCode: null, errorType: 'timeout' }),
    );
    expect(f2.nextState).toBe('failing');
    expect(f2.failStreak).toBe(2);
    expect(f2.failureStart).toEqual(t(10));
    expect(f2.failureFirstError).toBe('HTTP 503');
    expect(f2.incidentAction).toBeNull();

    svc = { ...svc, ...f2, state: f2.nextState };
    const recovery = evaluateCheckTransition(svc, okCheck(30));
    expect(recovery.nextState).toBe('healthy');
    expect(recovery.failStreak).toBe(0);
    expect(recovery.successStreak).toBe(1);
    expect(recovery.failureStart).toBeNull();
    expect(recovery.failureFirstError).toBeNull();
    expect(recovery.incidentAction).toBeNull();
  });

  it('opens an incident on the 3rd consecutive failure with startedAt at failure #1 and detectedAt at failure #3', () => {
    let svc = baseService({ state: 'healthy' });
    const f1 = evaluateCheckTransition(svc, failCheck(10, { statusCode: 502 }));
    svc = { ...svc, ...f1, state: f1.nextState };
    const f2 = evaluateCheckTransition(svc, failCheck(20, { statusCode: 500 }));
    svc = { ...svc, ...f2, state: f2.nextState };
    const f3 = evaluateCheckTransition(
      svc,
      failCheck(30, { statusCode: null, errorType: 'timeout' }),
    );

    expect(f3.nextState).toBe('down');
    expect(f3.failStreak).toBe(3);
    expect(f3.successStreak).toBe(0);
    expect(f3.failureStart).toEqual(t(10));
    expect(f3.failureFirstError).toBe('HTTP 502');
    expect(f3.incidentAction).toEqual({
      type: 'ensure_open',
      startedAt: t(10),
      detectedAt: t(30),
      firstError: 'HTTP 502',
    });
  });

  it('opens an incident even when starting from unknown and failing 3 times', () => {
    let svc = baseService({ state: 'unknown' });
    for (const sec of [10, 20]) {
      const r = evaluateCheckTransition(
        svc,
        failCheck(sec, { statusCode: null, errorType: 'network_error' }),
      );
      svc = { ...svc, ...r, state: r.nextState };
      expect(svc.state).toBe('failing');
    }
    const f3 = evaluateCheckTransition(
      svc,
      failCheck(30, { statusCode: null, errorType: 'network_error' }),
    );
    expect(f3.nextState).toBe('down');
    expect(f3.incidentAction?.type).toBe('ensure_open');
    expect(f3.incidentAction?.startedAt).toEqual(t(10));
    expect(f3.incidentAction?.detectedAt).toEqual(t(30));
  });

  it('keeps ensuring open incident on subsequent failures while down (crash-recovery repeatable)', () => {
    const downSvc = baseService({
      state: 'down',
      failStreak: 3,
      successStreak: 0,
      failureStart: t(10),
      failureFirstError: 'HTTP 500',
    });

    const f4 = evaluateCheckTransition(downSvc, failCheck(40, { statusCode: 503 }));
    expect(f4.nextState).toBe('down');
    expect(f4.failStreak).toBe(4);
    expect(f4.failureStart).toEqual(t(10));
    expect(f4.failureFirstError).toBe('HTTP 500');
    expect(f4.incidentAction).toEqual({
      type: 'ensure_open',
      startedAt: t(10),
      detectedAt: t(40),
      firstError: 'HTTP 500',
    });
  });

  it('requires 2 consecutive successes while down to resolve the incident and resets on a single failure', () => {
    let svc = baseService({
      state: 'down',
      failStreak: 3,
      successStreak: 0,
      failureStart: t(10),
      failureFirstError: 'HTTP 500',
    });

    const s1 = evaluateCheckTransition(svc, okCheck(40));
    expect(s1.nextState).toBe('down');
    expect(s1.failStreak).toBe(0);
    expect(s1.successStreak).toBe(1);
    expect(s1.failureStart).toEqual(t(10));
    expect(s1.incidentAction).toEqual({
      type: 'ensure_open',
      startedAt: t(10),
      detectedAt: t(40),
      firstError: 'HTTP 500',
    });

    // Flapping back to failure after 1 success keeps original failureStart and stays down
    svc = { ...svc, ...s1, state: s1.nextState };
    const flapFail = evaluateCheckTransition(svc, failCheck(50, { statusCode: 502 }));
    expect(flapFail.nextState).toBe('down');
    expect(flapFail.failStreak).toBe(1);
    expect(flapFail.successStreak).toBe(0);
    expect(flapFail.failureStart).toEqual(t(10));

    svc = { ...svc, ...flapFail, state: flapFail.nextState };
    const s1Again = evaluateCheckTransition(svc, okCheck(60));
    expect(s1Again.nextState).toBe('down');
    expect(s1Again.successStreak).toBe(1);

    svc = { ...svc, ...s1Again, state: s1Again.nextState };
    const s2 = evaluateCheckTransition(svc, okCheck(70));
    expect(s2.nextState).toBe('healthy');
    expect(s2.failStreak).toBe(0);
    expect(s2.successStreak).toBe(2);
    expect(s2.failureStart).toBeNull();
    expect(s2.failureFirstError).toBeNull();
    expect(s2.incidentAction).toEqual({
      type: 'resolve',
      resolvedAt: t(70),
    });
  });
});
