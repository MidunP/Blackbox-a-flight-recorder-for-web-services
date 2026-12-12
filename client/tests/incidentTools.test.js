import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IncidentReplay } from '../src/features/replay/IncidentReplay.jsx';
import { expect, it } from 'vitest';
import { incidentReport, milestones, replayBounds } from '../src/features/replay/incidentTools.js';
import { computeTapeLatencyScale } from '../src/components/tapeMath.js';
import { buildFrame } from '../src/features/replay/buildFrame.js';

const at = (sec) => new Date(sec * 1000).toISOString();
const incident = {
  id: 'sample',
  serviceName: 'Checkout',
  service: { url: 'private-url' },
  startedAt: at(1800),
  detectedAt: at(1820),
  resolvedAt: at(1840),
  status: 'resolved',
  firstError: 'HTTP 500',
};
const suspect = { deployedAt: at(1750), commitSha: 'abcd123', message: 'internal-message' };
const replay = {
  incident,
  windowStart: at(0),
  windowEnd: at(1840),
  checksRetentionExpired: true,
  checks: [
    { at: at(1700), ok: false },
    { at: at(1800), ok: false },
    { at: at(1840), ok: true, latencyMs: 45 },
  ],
  events: [
    { type: 'deploy', at: at(1750), ...suspect },
    { type: 'check', at: at(1800) },
    { type: 'incident_resolved', at: at(1840) },
  ],
};

it('preserves unobserved time before and after replay events', () => {
  expect(replayBounds(replay, [{ timeMs: 1750000 }])).toEqual({
    windowStartMs: 0,
    windowEndMs: 1840000,
  });
});
it('omits nonexistent milestones for an open incident without deploys', () => {
  expect(milestones({ ...incident, resolvedAt: null }, null).map((p) => p.label)).toEqual([
    'First failure',
    'Detected',
  ]);
  expect(milestones(incident, suspect).map((p) => p.timeMs)).toEqual([
    1750000, 1800000, 1820000, 1840000,
  ]);
});
it('exports only recorded incident counts and whitelisted milestone details', () => {
  const report = incidentReport(replay, suspect);
  expect(report).toMatchObject({
    recordedChecks: 2,
    failedChecks: 1,
    checksRetentionExpired: true,
    suspectDeploy: { commitSha: 'abcd123' },
  });
  expect(report.timeline.map((event) => event.type)).toEqual(['deploy', 'incident_resolved']);
  expect(JSON.stringify(report)).not.toMatch(/internal-message|private-url/);
  expect(incidentReport(replay, null).suspectDeploy).toBeNull();
});
it('handles thirty days of ten-second checks without overflowing the argument stack', () => {
  expect(computeTapeLatencyScale(Array(259200).fill({ ok: true, latencyMs: 122 }))).toBe(125);
});
it('opens a new incident after a previous recovery inside the replay window', () => {
  const events = [false, false, false, true, true, false, false, false].map((ok, i) => ({
    type: 'check',
    ok,
    at: at(i),
  }));
  expect(buildFrame(events, at(7))).toMatchObject({
    state: 'down',
    incidentStatus: 'open',
    failureStart: at(5),
  });
});

it('renders the replay deck using the server response fields and jump controls', () => {
  const html = renderToStaticMarkup(
    createElement(IncidentReplay, { replay, suspectDeploy: suspect }),
  );
  expect(html).not.toContain('NaN');
  expect(html).toContain('Export JSON');
  expect(html).toContain('First failure');
  expect(html).toContain('min="0"');
  expect(html).toContain('max="1840000"');
  expect(html).toContain('Resolved');
});
