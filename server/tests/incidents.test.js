import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createDemoTargetApp } from '../../demo-target/src/app.js';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { createEventBus } from '../src/lib/eventBus.js';
import { Check } from '../src/models/Check.js';
import { Incident } from '../src/models/Incident.js';
import { Service } from '../src/models/Service.js';
import { executeCheck } from '../src/scheduler/checker.js';
import { createScheduler, recordCheckResult } from '../src/scheduler/scheduler.js';
import { ensureOpenIncident } from '../src/services/incidentsService.js';

function listenHttp(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

function closeHttp(server) {
  return new Promise((resolve) => server.close(resolve));
}

function parseSseFrames(raw) {
  return raw
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block && !block.startsWith(':'))
    .map((block) => {
      const lines = block.split('\n');
      const eventLine = lines.find((l) => l.startsWith('event: '));
      const dataLine = lines.find((l) => l.startsWith('data: '));
      return {
        event: eventLine ? eventLine.slice(7) : null,
        data: dataLine ? JSON.parse(dataLine.slice(6)) : null,
      };
    });
}

describe('Incidents and SSE', () => {
  let mongod;
  let demo;
  let app;
  let eventBus;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    demo = await listenHttp(createDemoTargetApp());
  });

  beforeEach(async () => {
    eventBus = createEventBus({ heartbeatMs: 60_000 });
    app = createApp({
      adminKey: 'test-admin',
      allowPrivateTargets: true,
      eventBus,
    });
    await Promise.all([Service.deleteMany({}), Check.deleteMany({}), Incident.deleteMany({})]);
    await fetch(`${demo.baseUrl}/heal`, { method: 'POST' });
  });

  afterAll(async () => {
    eventBus?.closeAll();
    if (demo?.server) {
      await closeHttp(demo.server);
    }
    await disconnectDatabase();
    await mongod?.stop();
  });

  it('opens exactly one incident on 3 failures against demo target and resolves on 2 successes', async () => {
    const service = await Service.create({
      name: 'Demo Service',
      url: `${demo.baseUrl}/health`,
      intervalSec: 10,
      timeoutMs: 500,
    });

    await fetch(`${demo.baseUrl}/break`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'error', statusCode: 500 }),
    });

    // Failure 1 -> failing
    const r1 = await executeCheck(service, { allowPrivateTargets: true });
    await recordCheckResult(service._id, r1, { eventBus });
    expect((await Service.findById(service._id)).state).toBe('failing');
    expect(await Incident.countDocuments({ serviceId: service._id })).toBe(0);

    // Failure 2 -> failing
    const r2 = await executeCheck(service, { allowPrivateTargets: true });
    await recordCheckResult(service._id, r2, { eventBus });
    expect((await Service.findById(service._id)).state).toBe('failing');
    expect(await Incident.countDocuments({ serviceId: service._id })).toBe(0);

    // Failure 3 -> down + open incident
    const r3 = await executeCheck(service, { allowPrivateTargets: true });
    await recordCheckResult(service._id, r3, { eventBus });
    expect((await Service.findById(service._id)).state).toBe('down');

    // Failure 4 -> still only 1 open incident
    const r4 = await executeCheck(service, { allowPrivateTargets: true });
    await recordCheckResult(service._id, r4, { eventBus });

    const openIncidents = await Incident.find({ serviceId: service._id }).lean();
    expect(openIncidents).toHaveLength(1);
    expect(openIncidents[0].status).toBe('open');
    expect(openIncidents[0].firstError).toBe('HTTP 500');
    expect(openIncidents[0].startedAt).toEqual(r1.at);
    expect(openIncidents[0].detectedAt).toEqual(r3.at);

    // Heal -> 1st success keeps service down
    await fetch(`${demo.baseUrl}/heal`, { method: 'POST' });
    const s1 = await executeCheck(service, { allowPrivateTargets: true });
    await recordCheckResult(service._id, s1, { eventBus });
    expect((await Service.findById(service._id)).state).toBe('down');
    expect((await Incident.findById(openIncidents[0]._id)).status).toBe('open');

    // 2nd consecutive success resolves incident and sets healthy
    const s2 = await executeCheck(service, { allowPrivateTargets: true });
    await recordCheckResult(service._id, s2, { eventBus });
    expect((await Service.findById(service._id)).state).toBe('healthy');
    const resolved = await Incident.findById(openIncidents[0]._id).lean();
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolvedAt).toEqual(s2.at);
  });

  it('enforces at most one open incident via MongoDB partial unique index under concurrent opens', async () => {
    const service = await Service.create({
      name: 'Race Service',
      url: `${demo.baseUrl}/health`,
      intervalSec: 10,
      timeoutMs: 500,
    });

    const now = new Date();
    const results = await Promise.all([
      ensureOpenIncident({
        serviceId: service._id,
        startedAt: now,
        detectedAt: now,
        firstError: 'HTTP 500',
      }),
      ensureOpenIncident({
        serviceId: service._id,
        startedAt: now,
        detectedAt: now,
        firstError: 'HTTP 500',
      }),
    ]);

    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await Incident.countDocuments({ serviceId: service._id, status: 'open' })).toBe(1);

    // Resolving allows a future outage to open a new incident cleanly
    await Incident.updateOne(
      { serviceId: service._id, status: 'open' },
      { status: 'resolved', resolvedAt: new Date() },
    );
    const second = await ensureOpenIncident({
      serviceId: service._id,
      startedAt: new Date(),
      detectedAt: new Date(),
      firstError: 'timeout',
    });
    expect(second.created).toBe(true);
    expect(await Incident.countDocuments({ serviceId: service._id })).toBe(2);
  });

  it('recovers from crash between setting down state and opening incident, and survives scheduler restart mid-outage', async () => {
    const t1 = new Date(Date.now() - 30_000);
    const service = await Service.create({
      name: 'Restart Service',
      url: `${demo.baseUrl}/health`,
      intervalSec: 10,
      timeoutMs: 500,
      state: 'failing',
      failStreak: 2,
      failureStart: t1,
      failureFirstError: 'HTTP 502',
      nextCheckAt: new Date(Date.now() - 1000),
    });

    // Simulate scheduler restart reading streaks/failureStart from DB
    await fetch(`${demo.baseUrl}/break`, { method: 'POST' });
    const restartedScheduler = createScheduler({
      allowPrivateTargets: true,
      eventBus,
    });
    await restartedScheduler.tick();
    await restartedScheduler.stop();

    const afterRestart = await Service.findById(service._id).lean();
    expect(afterRestart.state).toBe('down');
    expect(afterRestart.failStreak).toBe(3);

    const createdIncidents = await Incident.find({ serviceId: service._id }).lean();
    expect(createdIncidents).toHaveLength(1);
    expect(createdIncidents[0].startedAt).toEqual(t1);
    expect(createdIncidents[0].firstError).toBe('HTTP 502');

    // Simulate process crash having deleted/missed the incident while service is already down
    await Incident.deleteMany({ serviceId: service._id });
    await recordCheckResult(service._id, {
      at: new Date(),
      ok: false,
      statusCode: 500,
      latencyMs: 12,
      errorType: 'unexpected_status',
    });

    const recoveredIncidents = await Incident.find({ serviceId: service._id }).lean();
    expect(recoveredIncidents).toHaveLength(1);
    expect(recoveredIncidents[0].startedAt).toEqual(t1);
    expect(recoveredIncidents[0].firstError).toBe('HTTP 502');
  });

  it('lists and fetches incidents through the HTTP API', async () => {
    const svc = await Service.create({
      name: 'Checkout API',
      url: `${demo.baseUrl}/health`,
      intervalSec: 10,
      timeoutMs: 500,
    });

    const olderResolved = await Incident.create({
      serviceId: svc._id,
      status: 'resolved',
      startedAt: new Date(Date.now() - 120_000),
      detectedAt: new Date(Date.now() - 100_000),
      resolvedAt: new Date(Date.now() - 60_000),
      firstError: 'timeout',
    });
    const activeOpen = await Incident.create({
      serviceId: svc._id,
      status: 'open',
      startedAt: new Date(Date.now() - 30_000),
      detectedAt: new Date(Date.now() - 10_000),
      firstError: 'HTTP 500',
    });

    const listRes = await request(app).get('/api/incidents');
    expect(listRes.status).toBe(200);
    expect(listRes.body.incidents.map((i) => i.id)).toEqual([
      String(activeOpen._id),
      String(olderResolved._id),
    ]);
    expect(listRes.body.incidents[0].serviceName).toBe('Checkout API');

    const openOnly = await request(app).get('/api/incidents').query({ status: 'open' });
    expect(openOnly.status).toBe(200);
    expect(openOnly.body.incidents).toHaveLength(1);

    const detailRes = await request(app).get(`/api/incidents/${activeOpen._id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.incident.service.name).toBe('Checkout API');

    const badId = await request(app).get('/api/incidents/bad-id');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('INVALID_ID');

    const missing = await request(app).get(`/api/incidents/${svc._id}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('INCIDENT_NOT_FOUND');
  });

  it('streams connected, incident.opened, check.recorded, service.updated, and incident.resolved over SSE', async () => {
    const apiServer = await listenHttp(app);
    const service = await Service.create({
      name: 'Streamed API',
      url: `${demo.baseUrl}/health`,
      intervalSec: 10,
      timeoutMs: 500,
    });

    const controller = new AbortController();
    const res = await fetch(`${apiServer.baseUrl}/api/events`, { signal: controller.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    async function readUntil(predicate) {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const frames = parseSseFrames(buffer);
        if (predicate(frames)) {
          return frames;
        }
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      return parseSseFrames(buffer);
    }

    const initialFrames = await readUntil((f) => f.some((e) => e.event === 'connected'));
    expect(initialFrames[0].event).toBe('connected');

    for (let i = 0; i < 3; i += 1) {
      await recordCheckResult(
        service._id,
        {
          at: new Date(Date.now() + i * 1000),
          ok: false,
          statusCode: 500,
          latencyMs: 10,
          errorType: 'unexpected_status',
        },
        { eventBus },
      );
    }

    for (let i = 3; i < 5; i += 1) {
      await recordCheckResult(
        service._id,
        {
          at: new Date(Date.now() + i * 1000),
          ok: true,
          statusCode: 200,
          latencyMs: 5,
          errorType: null,
        },
        { eventBus },
      );
    }

    const allFrames = await readUntil((f) => f.some((e) => e.event === 'incident.resolved'));
    const names = allFrames.map((f) => f.event);
    expect(names).toContain('incident.opened');
    expect(names).toContain('check.recorded');
    expect(names).toContain('service.updated');
    expect(names).toContain('incident.resolved');

    await reader.cancel().catch(() => {});
    controller.abort();
    eventBus.closeAll();
    await closeHttp(apiServer.server);
  });
});
