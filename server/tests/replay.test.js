import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { signWebhookPayload } from '../src/lib/signatures.js';
import { Check } from '../src/models/Check.js';
import { Deploy } from '../src/models/Deploy.js';
import { Incident } from '../src/models/Incident.js';
import { Service } from '../src/models/Service.js';
import { recordCheckResult } from '../src/scheduler/scheduler.js';
import { buildFrame } from '../../client/src/features/replay/buildFrame.js';

const WEBHOOK_SECRET = 'replay-webhook-secret';

describe('GET /api/incidents/:id/replay', () => {
  let mongod;
  let app;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    app = createApp({
      adminKey: 'replay-admin',
      webhookSecret: WEBHOOK_SECRET,
      allowPrivateTargets: true,
    });
  });

  beforeEach(async () => {
    await Promise.all([
      Service.deleteMany({}),
      Check.deleteMany({}),
      Deploy.deleteMany({}),
      Incident.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongod?.stop();
  });

  it('replays a real stored incident end-to-end and matches stored records', async () => {
    const svc = await Service.create({
      name: 'Checkout API',
      url: 'http://127.0.0.1:4000/health',
      intervalSec: 10,
      timeoutMs: 500,
    });

    const base = Date.now() - 10 * 60 * 1000;
    const at = (sec) => new Date(base + sec * 1000);

    // Pre-window check (>30m before startedAt) establishes initialState === 'healthy'
    await Check.create({
      serviceId: svc._id,
      at: new Date(base - 35 * 60 * 1000),
      ok: true,
      statusCode: 200,
      latencyMs: 25,
      errorType: null,
    });

    // Healthy check inside window
    await recordCheckResult(svc._id, {
      at: at(0),
      ok: true,
      statusCode: 200,
      latencyMs: 31,
      errorType: null,
    });

    // Signed deploy webhook 2 min before failure
    const deployPayload = JSON.stringify({
      serviceId: String(svc._id),
      commitSha: 'a1f9c3e',
      message: 'switch payment client',
      author: 'R. Kumar',
      deployedAt: at(10).toISOString(),
    });
    await request(app)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .set('x-blackbox-signature', signWebhookPayload(deployPayload, WEBHOOK_SECRET))
      .send(deployPayload);

    // 3 failures -> open incident at at(130)
    for (const sec of [130, 140, 150]) {
      await recordCheckResult(svc._id, {
        at: at(sec),
        ok: false,
        statusCode: 500,
        latencyMs: 12,
        errorType: 'unexpected_status',
      });
    }

    // 2 successes -> resolve incident at at(170)
    for (const sec of [160, 170]) {
      await recordCheckResult(svc._id, {
        at: at(sec),
        ok: true,
        statusCode: 200,
        latencyMs: 28,
        errorType: null,
      });
    }

    const storedIncident = await Incident.findOne({ serviceId: svc._id }).lean();
    const res = await request(app).get(`/api/incidents/${storedIncident._id}/replay`);

    expect(res.status).toBe(200);
    const { replay } = res.body;
    expect(replay.initialState).toBe('healthy');
    expect(replay.checksRetentionExpired).toBe(false);
    expect(replay.checks).toHaveLength(6);
    expect(replay.deploys).toHaveLength(1);
    expect(replay.events).toHaveLength(9);

    // Replaying stored events with buildFrame reproduces stored state at every milestone
    const fDeploy = buildFrame(replay.events, at(10), { initialState: replay.initialState });
    expect(fDeploy.latestDeploy.commitSha).toBe('a1f9c3e');
    expect(fDeploy.state).toBe('healthy');

    const fStart = buildFrame(replay.events, storedIncident.startedAt, {
      initialState: replay.initialState,
    });
    expect(fStart.state).toBe('failing');

    const fDetected = buildFrame(replay.events, storedIncident.detectedAt, {
      initialState: replay.initialState,
    });
    expect(fDetected.state).toBe('down');
    expect(fDetected.incidentStatus).toBe('open');

    const fResolved = buildFrame(replay.events, storedIncident.resolvedAt, {
      initialState: replay.initialState,
    });
    expect(fResolved.state).toBe('healthy');
    expect(fResolved.incidentStatus).toBe('resolved');
  });

  it('returns 400 for malformed ID and 404 for unknown incident', async () => {
    const bad = await request(app).get('/api/incidents/bad/replay');
    expect(bad.status).toBe(400);

    const missing = await request(app).get('/api/incidents/650000000000000000000000/replay');
    expect(missing.status).toBe(404);
  });
});
