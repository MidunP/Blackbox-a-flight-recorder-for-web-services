import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createDemoTargetApp } from '../../demo-target/src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { Check } from '../src/models/Check.js';
import { Service } from '../src/models/Service.js';
import { updateService } from '../src/services/servicesService.js';
import { executeCheck } from '../src/scheduler/checker.js';
import {
  claimDueServices,
  createScheduler,
  MAX_CONCURRENT_CHECKS,
} from '../src/scheduler/scheduler.js';

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
      });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

describe('Checker and Scheduler', () => {
  let mongod;
  let demo;
  let redirectTargetHit = false;
  let redirectServer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    demo = await startServer(createDemoTargetApp());
    redirectServer = await startServer((req, res) => {
      if (req.url === '/secret') {
        redirectTargetHit = true;
        res.writeHead(200).end('secret');
        return;
      }
      res.writeHead(302, { location: `${redirectServer.baseUrl}/secret` }).end();
    });
  });

  beforeEach(async () => {
    redirectTargetHit = false;
    await Promise.all([Service.deleteMany({}), Check.deleteMany({})]);
    await fetch(`${demo.baseUrl}/heal`, { method: 'POST' });
  });

  afterAll(async () => {
    if (demo?.server) {
      await closeServer(demo.server);
    }
    if (redirectServer?.server) {
      await closeServer(redirectServer.server);
    }
    await disconnectDatabase();
    await mongod?.stop();
  });

  it('checks demo target through healthy, broken 500, timeout, and healed states', async () => {
    const service = {
      url: `${demo.baseUrl}/health`,
      timeoutMs: 2000,
      expectedStatus: 200,
    };

    const okResult = await executeCheck(service, { allowPrivateTargets: true });
    expect(okResult.ok).toBe(true);
    expect(okResult.statusCode).toBe(200);
    expect(okResult.errorType).toBeNull();

    await fetch(`${demo.baseUrl}/break`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'error', statusCode: 500 }),
    });
    const errorResult = await executeCheck(service, { allowPrivateTargets: true });
    expect(errorResult.ok).toBe(false);
    expect(errorResult.statusCode).toBe(500);
    expect(errorResult.errorType).toBe('unexpected_status');

    await fetch(`${demo.baseUrl}/break`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'timeout', delayMs: 800 }),
    });
    const timeoutResult = await executeCheck(
      { ...service, timeoutMs: 150 },
      { allowPrivateTargets: true },
    );
    expect(timeoutResult.ok).toBe(false);
    expect(timeoutResult.statusCode).toBeNull();
    expect(timeoutResult.errorType).toBe('timeout');
    expect(timeoutResult.latencyMs).toBeGreaterThanOrEqual(120);

    await fetch(`${demo.baseUrl}/heal`, { method: 'POST' });
    const healedResult = await executeCheck(service, { allowPrivateTargets: true });
    expect(healedResult.ok).toBe(true);
    expect(healedResult.statusCode).toBe(200);
  });

  it('includes DNS lookup in the check deadline', async () => {
    const result = await executeCheck(
      { url: 'http://slow.example/health', timeoutMs: 100, expectedStatus: 200 },
      {
        lookupFn: async () => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          return [];
        },
      },
    );
    expect(result.errorType).toBe('timeout');
  });

  it.each([
    [{ expectedStatus: 204 }, 0],
    [{ url: 'https://example.org/health' }, 0],
    [{ timeoutMs: 300 }, 0],
    [{ intervalSec: 60 }, 0],
    [{ name: 'Renamed' }, 1],
  ])('uses only checks compatible with a mid-flight edit %j', async (patch, expected) => {
    const service = await Service.create({
      name: 'Original',
      url: demo.baseUrl,
      intervalSec: 10,
      timeoutMs: 500,
      nextCheckAt: new Date(0),
    });
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const scheduler = createScheduler({
      checkFn: async () => {
        await gate;
        return {
          at: new Date(),
          ok: false,
          statusCode: 204,
          latencyMs: 3,
          errorType: 'unexpected_status',
        };
      },
    });
    try {
      await scheduler.tick();
      expect(scheduler.inFlightCount()).toBe(1);
      await updateService(service.id, patch, {
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      });
    } finally {
      release();
      await scheduler.stop();
    }
    expect(await Check.countDocuments({ serviceId: service._id })).toBe(expected);
    const current = await Service.findById(service.id);
    expect(current.failStreak).toBe(expected);
    expect(current.state).toBe(expected ? 'failing' : 'unknown');
    if (!expected) expect(current.nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('does not overlap checks when the previous run is still pending', async () => {
    const service = await Service.create({
      name: 'Pending',
      url: demo.baseUrl,
      intervalSec: 10,
      timeoutMs: 500,
      nextCheckAt: new Date(0),
    });
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const scheduler = createScheduler({
      checkFn: async () => {
        await gate;
        return { at: new Date(), ok: true, statusCode: 200, latencyMs: 5, errorType: null };
      },
    });
    try {
      await scheduler.tick();
      await Service.updateOne({ _id: service._id }, { nextCheckAt: new Date(0) });
      await scheduler.tick();
      expect(scheduler.inFlightCount()).toBe(1);
    } finally {
      release();
      await scheduler.stop();
    }
    expect(await Check.countDocuments({})).toBe(1);
  });

  it('does not follow HTTP redirects', async () => {
    const result = await executeCheck(
      { url: `${redirectServer.baseUrl}/start`, timeoutMs: 500, expectedStatus: 200 },
      { allowPrivateTargets: true },
    );

    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(302);
    expect(result.errorType).toBe('unexpected_status');
    expect(redirectTargetHit).toBe(false);
  });

  it('never claims a due service twice under concurrent claims', async () => {
    const now = new Date();
    await Service.create({
      name: 'Single Due',
      url: `${demo.baseUrl}/health`,
      intervalSec: 10,
      timeoutMs: 500,
      nextCheckAt: new Date(now.getTime() - 1000),
    });

    const [claimA, claimB] = await Promise.all([
      claimDueServices(10, now),
      claimDueServices(10, now),
    ]);

    expect(claimA.length + claimB.length).toBe(1);
  });

  it('caps concurrent checks at 10 and isolates failing checks', async () => {
    const past = new Date(Date.now() - 1000);
    const docs = Array.from({ length: 15 }, (_, index) => ({
      name: `Service-${index}`,
      url: `${demo.baseUrl}/health`,
      intervalSec: 60,
      timeoutMs: 500,
      nextCheckAt: past,
    }));
    await Service.create(docs);

    let peakConcurrent = 0;
    let currentConcurrent = 0;
    let releaseGate;
    const gate = new Promise((resolve) => {
      releaseGate = resolve;
    });

    const scheduler = createScheduler({
      allowPrivateTargets: true,
      checkFn: async (svc) => {
        if (svc.name === 'Service-0') {
          throw new Error('Simulated check bug');
        }
        currentConcurrent += 1;
        peakConcurrent = Math.max(peakConcurrent, currentConcurrent);
        await gate;
        currentConcurrent -= 1;
        return {
          at: new Date(),
          ok: true,
          statusCode: 200,
          latencyMs: 5,
          errorType: null,
        };
      },
      logger: { info() {}, warn() {}, error() {} },
    });

    await scheduler.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(scheduler.inFlightCount()).toBeLessThanOrEqual(MAX_CONCURRENT_CHECKS);
    expect(peakConcurrent).toBeLessThanOrEqual(MAX_CONCURRENT_CHECKS);

    releaseGate();
    await scheduler.stop();

    const savedCount = await Check.countDocuments({});
    expect(savedCount).toBe(9);
  });

  it('discards check result if the service is deleted mid-check', async () => {
    const service = await Service.create({
      name: 'Ephemeral Service',
      url: `${demo.baseUrl}/health`,
      intervalSec: 60,
      timeoutMs: 1000,
      nextCheckAt: new Date(Date.now() - 1000),
    });

    let notifyStarted;
    const started = new Promise((resolve) => {
      notifyStarted = resolve;
    });
    let releaseCheck;
    const gate = new Promise((resolve) => {
      releaseCheck = resolve;
    });

    const scheduler = createScheduler({
      allowPrivateTargets: true,
      checkFn: async () => {
        notifyStarted();
        await gate;
        return {
          at: new Date(),
          ok: true,
          statusCode: 200,
          latencyMs: 25,
          errorType: null,
        };
      },
      logger: { info() {}, warn() {}, error() {} },
    });

    const tickPromise = scheduler.tick();
    await started;
    await Service.deleteOne({ _id: service._id });
    releaseCheck();
    await tickPromise;
    await scheduler.stop();

    expect(await Check.countDocuments({ serviceId: service._id })).toBe(0);
  });
});
