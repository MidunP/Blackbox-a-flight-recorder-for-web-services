import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { signWebhookPayload } from '../src/lib/signatures.js';
import { Deploy } from '../src/models/Deploy.js';
import { Incident } from '../src/models/Incident.js';
import { Service } from '../src/models/Service.js';

const WEBHOOK_SECRET = 'test-webhook-secret';

describe('POST /api/deploys and suspect deploy selection', () => {
  let mongod;
  let app;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    app = createApp({
      adminKey: 'test-admin',
      webhookSecret: WEBHOOK_SECRET,
      allowPrivateTargets: true,
    });
  });

  beforeEach(async () => {
    await Promise.all([Service.deleteMany({}), Deploy.deleteMany({}), Incident.deleteMany({})]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongod?.stop();
  });

  it('rejects missing, malformed, and invalid HMAC signatures with 401 and fails closed when unconfigured', async () => {
    const svc = await Service.create({
      name: 'Auth API',
      url: 'http://127.0.0.1:4000/health',
      intervalSec: 15,
      timeoutMs: 500,
    });

    const rawBody = JSON.stringify({
      serviceId: String(svc._id),
      commitSha: 'a1f9c3e',
      message: 'switch payment client',
      author: 'R. Kumar',
      deployedAt: new Date().toISOString(),
    });

    const missingSig = await request(app)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .send(rawBody);
    expect(missingSig.status).toBe(401);
    expect(missingSig.body.error.code).toBe('INVALID_SIGNATURE');

    const badSig = await request(app)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .set('x-blackbox-signature', 'sha256=' + '0'.repeat(64))
      .send(rawBody);
    expect(badSig.status).toBe(401);

    // Signature over spaced JSON differs from compact JSON raw bytes
    const validForCompact = signWebhookPayload(rawBody, WEBHOOK_SECRET);
    const alteredWhitespaceBody = rawBody.replace(':', ': ');
    const tamperedBytes = await request(app)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .set('x-blackbox-signature', validForCompact)
      .send(alteredWhitespaceBody);
    expect(tamperedBytes.status).toBe(401);

    const unconfigured = createApp({ webhookSecret: undefined });
    const unconfiguredRes = await request(unconfigured)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .send(rawBody);
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.error.code).toBe('WEBHOOK_AUTH_UNCONFIGURED');
  });

  it('stores valid deploy once and returns 200 without duplicating on repeat delivery', async () => {
    const svc = await Service.create({
      name: 'Checkout API',
      url: 'http://127.0.0.1:4000/health',
      intervalSec: 15,
      timeoutMs: 500,
    });

    const rawBody = JSON.stringify({
      serviceId: String(svc._id),
      commitSha: 'a1f9c3e',
      message: 'switch payment client',
      author: 'R. Kumar',
      deployedAt: '2026-12-12T06:00:00.000Z',
    });
    const sig = signWebhookPayload(rawBody, WEBHOOK_SECRET);

    const first = await request(app)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .set('x-blackbox-signature', sig)
      .send(rawBody);
    expect(first.status).toBe(201);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.deploy.commitSha).toBe('a1f9c3e');

    const second = await request(app)
      .post('/api/deploys')
      .set('content-type', 'application/json')
      .set('x-blackbox-signature', sig)
      .send(rawBody);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.deploy.id).toBe(first.body.deploy.id);
    expect(await Deploy.countDocuments({ serviceId: svc._id })).toBe(1);
  });

  it('computes suspect deploy when reading incident, including late-arriving webhooks', async () => {
    const svc = await Service.create({
      name: 'Checkout API',
      url: 'http://127.0.0.1:4000/health',
      intervalSec: 15,
      timeoutMs: 500,
    });

    const startedAt = new Date('2026-12-12T06:30:00.000Z');
    const incident = await Incident.create({
      serviceId: svc._id,
      status: 'open',
      startedAt,
      detectedAt: new Date('2026-12-12T06:30:30.000Z'),
      firstError: 'HTTP 500',
    });

    // Before deploys arrive, suspectDeploy is null
    const beforeWebhook = await request(app).get(`/api/incidents/${incident._id}`);
    expect(beforeWebhook.status).toBe(200);
    expect(beforeWebhook.body.incident.suspectDeploy).toBeNull();
    expect(beforeWebhook.body.incident.precedingDeploys).toEqual([]);

    const sendDeploy = async (payload) => {
      const raw = JSON.stringify({ serviceId: String(svc._id), ...payload });
      return request(app)
        .post('/api/deploys')
        .set('content-type', 'application/json')
        .set('x-blackbox-signature', signWebhookPayload(raw, WEBHOOK_SECRET))
        .send(raw);
    };

    // Outside 30 min window (31 min before) -> excluded
    await sendDeploy({
      commitSha: '0000old',
      message: 'too old',
      author: 'A. Dev',
      deployedAt: new Date(startedAt.getTime() - 31 * 60 * 1000).toISOString(),
    });
    // Inside window (12 min before) -> preceding
    await sendDeploy({
      commitSha: '1111mid',
      message: 'earlier change',
      author: 'B. Dev',
      deployedAt: new Date(startedAt.getTime() - 12 * 60 * 1000).toISOString(),
    });
    // Inside window (2 min before, delivered late after incident already existed!) -> suspect
    await sendDeploy({
      commitSha: 'a1f9c3e',
      message: 'switch payment client',
      author: 'R. Kumar',
      deployedAt: new Date(startedAt.getTime() - 2 * 60 * 1000).toISOString(),
    });
    // After startedAt (10s after) -> excluded
    await sendDeploy({
      commitSha: '9999aft',
      message: 'after outage start',
      author: 'C. Dev',
      deployedAt: new Date(startedAt.getTime() + 10 * 1000).toISOString(),
    });

    const afterWebhook = await request(app).get(`/api/incidents/${incident._id}`);
    expect(afterWebhook.status).toBe(200);
    expect(afterWebhook.body.incident.suspectDeploy.commitSha).toBe('a1f9c3e');
    expect(afterWebhook.body.incident.precedingDeploys.map((d) => d.commitSha)).toEqual([
      '1111mid',
    ]);

    // Deleting service cleans up its deploys too
    const delRes = await request(app)
      .delete(`/api/services/${svc._id}`)
      .set('x-admin-key', 'test-admin');
    expect(delRes.status).toBe(204);
    expect(await Deploy.countDocuments({ serviceId: svc._id })).toBe(0);
  });
});
