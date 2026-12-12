import { expect, it } from 'vitest';
import { buildSummary } from '../src/features/services/buildSummary.js';

it('does not count unchecked services as operational', () => {
  const services = [{ state: 'healthy' }, { state: 'unknown' }];
  expect(buildSummary(services, 0).title).toBe('1 of 2 services is operational');
  services[1].state = 'healthy';
  expect(buildSummary(services, 0).title).toBe('All 2 services are operational');
});
