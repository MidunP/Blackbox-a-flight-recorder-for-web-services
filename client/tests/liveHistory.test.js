import { expect, it } from 'vitest';
import { updateHistory } from '../src/features/services/liveHistory.js';
import { computeUptimePercent } from '../src/api/format.js';

const stamp = (ms) => new Date(ms).toISOString();

it('drops expired failures and counts a repeated check only once', () => {
  const ok = { id: 'b', at: stamp(3601000), ok: true };
  const records = [{ id: 'a', at: stamp(0), ok: false }, ok];
  const next = updateHistory(records, ok, 'at', 1000, 3601000);
  expect(next).toEqual([ok]);
  expect(computeUptimePercent(next)).toBe('100.0%');
});
it('orders late deploys, preserves range boundaries and trims on check events', () => {
  const deploys = [1, 3].map((id) => ({ id, deployedAt: stamp(id) }));
  const next = updateHistory(deploys, { id: 2, deployedAt: stamp(2) }, 'deployedAt', 1, 3);
  expect(next.map((d) => d.id)).toEqual([1, 2, 3]);
  expect(updateHistory(next, null, 'deployedAt', 3, 4)).toEqual([deploys[1]]);
});
