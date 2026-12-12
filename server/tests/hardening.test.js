import http from 'node:http';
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
import { executeCheck } from '../src/scheduler/checker.js';
import { createScheduler, recordCheckResult } from '../src/scheduler/scheduler.js';

const ADMIN_KEY = 'hardening-admin';
const WEBHOOK_SECRET = 'hardening-webhook';

function startHttpServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

function closeHttpServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

describe('Phase 6 hardening and failure paths', () => {
  let mongod;
  let app;
  let slowBodyServer;
  let targetMode = 'ok';

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    app = createApp({
      adminKey: ADMIN_KEY,
      webhookSecret: WEBHOOK_SECRET,
      allowPrivateTargets: true,
    });
    slowBodyServer = await startHttpServer((req, res) => {
      if (targetMode === 'slow-body') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.write('partial');
        // Never ends until client times out
        req.on('close', () => res.end());
        return;
      }
      if (targetMode === 'fail') {
        res.writeHead(503).end('unavailable');
        return;
      }
      res.writeHead(200).end('ok');
    });
  });

  beforeEach(async () => {
    targetMode = 'ok';
    await Promise.all([
      Service.deleteMany({}),
      Check.deleteMany({}),
      Deploy.deleteMany({}),
      Incident.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    if (slowBodyServer?.server) {
      await closeHttpServer(slowBodyServer.server);
    }
    await disconnectDatabase();
    await mongod?.stop();
  });

  it('rejects malformed JSON and invalid query filters cleanly', async () => {
    const badJson = await request(app)
      .post('/api/services')
      .set('x-admin-key', ADMIN_KEY)
      .set('content-type', 'application/json')
      .send('{ bad json');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe('INVALID_JSON');

    const badIncidentFilter = await request(app).get('/api/incidents').query({ status: 'bogus' });
    expect(badIncidentFilter.status).toBe(400);
    expect(badIncidentFilter.body.error.code).toBe('VALIDATION_ERROR');

    const badLimit = await request(app).get('/api/incidents').query({ limit: '500' });
    expect(badLimit.status).toBe(400);
  });

  it('times out slow-drip targets that send 200 headers but hang the response body', async () => {
    targetMode = 'slow-body';
    const result = await executeCheck(
      { url: `${slowBodyServer.baseUrl}/`, timeoutMs: 150, expectedStatus: 200 },
      { allowPrivateTargets: true },
    );

    expect(result.ok).toBe(false);
    expect(result.statusCode).toBeNull();
    expect(result.errorType).toBe('timeout');
  });

  it('creates zero duplicate incidents across multiple scheduler restarts mid-outage', async () => {
    targetMode = 'fail';
    const service = await Service.create({
      name: 'Restart Hardening',
      url: `${slowBodyServer.baseUrl}/`,
      intervalSec: 10,
      timeoutMs: 500,
      nextCheckAt: new Date(Date.now() - 1000),
    });

    async function runOneDueTick() {
      await Service.updateOne({ _id: service._id }, { nextCheckAt: new Date(Date.now() - 1000) });
      const sched = createScheduler({
        allowPrivateTargets: true,
        logger: { info() {}, warn() {}, error() {} },
      });
      await sched.tick();
      await sched.stop();
    }

    // Two failures under scheduler 1 & 2
    await runOneDueTick();
    await runOneDueTick();
    expect((await Service.findById(service._id)).state).toBe('failing');
    expect(await Incident.countDocuments({ serviceId: service._id })).toBe(0);

    // Third failure under scheduler 3 opens exactly 1 incident
    await runOneDueTick();
    expect((await Service.findById(service._id)).state).toBe('down');
    expect(await Incident.countDocuments({ serviceId: service._id })).toBe(1);

    // Fourth & fifth failures under new schedulers never duplicate the incident
    await runOneDueTick();
    await runOneDueTick();
    expect(await Incident.countDocuments({ serviceId: service._id })).toBe(1);

    // Heal -> 1 success under scheduler 6 keeps down, 2nd success under scheduler 7 resolves
    targetMode = 'ok';
    await runOneDueTick();
    expect((await Service.findById(service._id)).state).toBe('down');
    expect(await Incident.countDocuments({ serviceId: service._id, status: 'open' })).toBe(1);

    await runOneDueTick();
    expect((await Service.findById(service._id)).state).toBe('healthy');
    expect(await Incident.countDocuments({ serviceId: service._id, status: 'open' })).toBe(0);
    expect(await Incident.countDocuments({ serviceId: service._id, status: 'resolved' })).toBe(1);
  });

  it('fails fast with 503 on API routes and pauses scheduler cleanly when database is unavailable', async () => {
    const svc = await Service.create({
      name: 'DB Drop Test',
      url: `${slowBodyServer.baseUrl}/`,
      intervalSec: 10,
      timeoutMs: 500,
    });

    const logs = [];
    const scheduler = createScheduler({
      allowPrivateTargets: true,
      logger: {
        info(msg) {
          logs.push({ level: 'info', msg });
        },
        warn(msg) {
          logs.push({ level: 'warn', msg });
        },
        error(msg) {
          logs.push({ level: 'error', msg });
        },
      },
    });

    await disconnectDatabase();

    const [healthRes, servicesRes, incidentsRes, deployRes] = await Promise.all([
      request(app).get('/api/health'),
      request(app).get('/api/services'),
      request(app).get('/api/incidents'),
      request(app)
        .post('/api/deploys')
        .set('content-type', 'application/json')
        .set('x-blackbox-signature', signWebhookPayload('{}', WEBHOOK_SECRET))
        .send('{}'),
    ]);

    expect(healthRes.status).toBe(503);
    expect(servicesRes.status).toBe(503);
    expect(servicesRes.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(incidentsRes.status).toBe(503);
    expect(deployRes.status).toBe(503);

    // Scheduler logs warning once and survives ticks while disconnected
    await scheduler.tick();
    await scheduler.tick();
    expect(logs.filter((l) => l.level === 'warn')).toHaveLength(1);

    // Reconnect and verify scheduler resumes cleanly
    await connectDatabase(mongod.getUri());
    await Service.updateOne({ _id: svc._id }, { nextCheckAt: new Date(Date.now() - 1000) });
    await scheduler.tick();
    await scheduler.stop();

    expect(logs.some((l) => l.level === 'info' && l.msg.includes('resuming'))).toBe(true);
    expect(await Check.countDocuments({ serviceId: svc._id })).toBe(1);
  });

  it('converges stale open incidents if process stopped between setting healthy state and resolving incident', async () => {
    const svc = await Service.create({
      name: 'Converge Service',
      url: `${slowBodyServer.baseUrl}/`,
      intervalSec: 10,
      timeoutMs: 500,
      state: 'healthy',
      successStreak: 2,
    });

    await Incident.create({
      serviceId: svc._id,
      status: 'open',
      startedAt: new Date(Date.now() - 60_000),
      detectedAt: new Date(Date.now() - 40_000),
      firstError: 'HTTP 500',
    });

    await recordCheckResult(svc._id, {
      at: new Date(),
      ok: true,
      statusCode: 200,
      latencyMs: 12,
      errorType: null,
    });

    const inc = await Incident.findOne({ serviceId: svc._id }).lean();
    expect(inc.status).toBe('resolved');
    expect(inc.resolvedAt).toBeTruthy();
  });
});
