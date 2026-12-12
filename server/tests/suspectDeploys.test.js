import { describe, expect, it } from 'vitest';
import { selectSuspectDeploys, SUSPECT_WINDOW_MS } from '../src/domain/suspectDeploys.js';

const baseMs = 1_700_000_000_000;
const startedAt = new Date(baseMs);

describe('selectSuspectDeploys', () => {
  it('includes deploy at exact 0-minute boundary (deployedAt === startedAt)', () => {
    const deploy = { serviceId: 'svc-1', commitSha: 'aaaa111', deployedAt: new Date(baseMs) };
    const result = selectSuspectDeploys([deploy], startedAt, 'svc-1');

    expect(result.suspect).toEqual(deploy);
    expect(result.otherDeploys).toEqual([]);
  });

  it('includes deploy at exact 30-minute boundary (startedAt - 30 min)', () => {
    const deploy = {
      serviceId: 'svc-1',
      commitSha: 'bbbb222',
      deployedAt: new Date(baseMs - SUSPECT_WINDOW_MS),
    };
    const result = selectSuspectDeploys([deploy], startedAt, 'svc-1');

    expect(result.suspect).toEqual(deploy);
    expect(result.otherDeploys).toEqual([]);
  });

  it('excludes deploy 1 ms before the 30-minute window', () => {
    const tooOld = {
      serviceId: 'svc-1',
      commitSha: 'cccc333',
      deployedAt: new Date(baseMs - SUSPECT_WINDOW_MS - 1),
    };
    const result = selectSuspectDeploys([tooOld], startedAt, 'svc-1');

    expect(result.suspect).toBeNull();
    expect(result.otherDeploys).toEqual([]);
  });

  it('excludes deploy 1 ms after failure start (even before detection)', () => {
    const afterStart = {
      serviceId: 'svc-1',
      commitSha: 'dddd444',
      deployedAt: new Date(baseMs + 1),
    };
    const result = selectSuspectDeploys([afterStart], startedAt, 'svc-1');

    expect(result.suspect).toBeNull();
    expect(result.otherDeploys).toEqual([]);
  });

  it('selects most recent deploy as suspect, lists older ones below, and filters by serviceId', () => {
    const oldest = {
      serviceId: 'svc-1',
      commitSha: '1111111',
      deployedAt: new Date(baseMs - 20 * 60 * 1000),
    };
    const newest = {
      serviceId: 'svc-1',
      commitSha: '2222222',
      deployedAt: new Date(baseMs - 2 * 60 * 1000),
    };
    const middle = {
      serviceId: 'svc-1',
      commitSha: '3333333',
      deployedAt: new Date(baseMs - 10 * 60 * 1000),
    };
    const otherService = {
      serviceId: 'svc-2',
      commitSha: '9999999',
      deployedAt: new Date(baseMs - 60 * 1000),
    };

    const result = selectSuspectDeploys([oldest, otherService, newest, middle], startedAt, 'svc-1');

    expect(result.suspect).toEqual(newest);
    expect(result.otherDeploys).toEqual([middle, oldest]);
  });
});
