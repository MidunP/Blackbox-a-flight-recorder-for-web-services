import { expect, it } from 'vitest';
import { buildSummary } from '../src/features/services/buildSummary.js';

it('does not count unchecked services as operational', () => {
  const services = [{ state: 'healthy' }, { state: 'unknown' }];
  expect(buildSummary(services, 0).title).toBe('1 of 2 services is operational.');
  services[1].state = 'healthy';
  expect(buildSummary(services, 0).title).toBe('All 2 services are operational.');
});

it('formats down summary with affected count and matching suspect deploy attribution', () => {
  const now = 1_700_000_240_000;
  const services = [
    { id: 's1', name: 'Checkout API', state: 'down', failureStart: now - 4 * 60 * 1000 },
    { id: 's2', name: 'Auth API', state: 'healthy' },
    { id: 's3', name: 'Billing API', state: 'healthy' },
  ];
  const summary = buildSummary(services, now, {
    activeIncident: {
      id: 'inc1',
      serviceId: 's1',
      startedAt: new Date(now - 4 * 60 * 1000).toISOString(),
      suspectDeploy: {
        commitSha: 'a1f9c3e777',
        deployedAt: new Date(now - 6 * 60 * 1000).toISOString(),
      },
    },
  });

  expect(summary.title).toBe('Checkout API has been down for 4 min.');
  expect(summary.baseSubtitle).toBe('1 of 3 services affected.');
  expect(summary.suspectSha).toBe('a1f9c3e');
  expect(summary.suspectWhen).toBe('2 min before');
  expect(summary.incidentId).toBe('inc1');
});
