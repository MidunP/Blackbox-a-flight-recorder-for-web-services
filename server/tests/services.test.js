import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { Check } from '../src/models/Check.js';
import { Deploy } from '../src/models/Deploy.js';
import { updateService } from '../src/services/servicesService.js';
import { Service } from '../src/models/Service.js';

const ADMIN_KEY = 'test-admin-secret';
const PUBLIC_LOOKUP = async () => [{ address: '93.184.216.34', family: 4 }];

describe('Services API', () => {
  let mongod;
  let app;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    app = createApp({
      adminKey: ADMIN_KEY,
      allowPrivateTargets: false,
      lookupFn: PUBLIC_LOOKUP,
    });
  });

  beforeEach(async () => {
    await Promise.all([Service.deleteMany({}), Check.deleteMany({}), Deploy.deleteMany({})]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongod?.stop();
  });

  it('requires valid admin key for writes while allowing reads', async () => {
    const readRes = await request(app).get('/api/services');
    expect(readRes.status).toBe(200);
    expect(readRes.body.services).toEqual([]);

    const noKeyRes = await request(app).post('/api/services').send({
      name: 'Auth API',
      url: 'https://example.com/health',
      intervalSec: 30,
      timeoutMs: 2000,
    });
    expect(noKeyRes.status).toBe(401);
    expect(noKeyRes.body.error.code).toBe('UNAUTHORIZED');

    const badKeyRes = await request(app)
      .post('/api/services')
      .set('x-admin-key', 'wrong-key')
      .send({
        name: 'Auth API',
        url: 'https://example.com/health',
        intervalSec: 30,
        timeoutMs: 2000,
      });
    expect(badKeyRes.status).toBe(401);

    const unconfiguredApp = createApp({ adminKey: undefined });
    const unconfiguredRes = await request(unconfiguredApp)
      .post('/api/services')
      .set('x-admin-key', 'anything')
      .send({});
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.error.code).toBe('ADMIN_AUTH_UNCONFIGURED');
  });

  it('rejects timeoutMs >= intervalSec * 1000 on create and partial patch', async () => {
    const invalidCreate = await request(app)
      .post('/api/services')
      .set('x-admin-key', ADMIN_KEY)
      .send({
        name: 'Billing API',
        url: 'https://example.com/health',
        intervalSec: 10,
        timeoutMs: 10000,
      });
    expect(invalidCreate.status).toBe(400);
    expect(invalidCreate.body.error.code).toBe('VALIDATION_ERROR');

    const validCreate = await request(app)
      .post('/api/services')
      .set('x-admin-key', ADMIN_KEY)
      .send({
        name: 'Billing API',
        url: 'https://example.com/health',
        intervalSec: 30,
        timeoutMs: 15000,
      });
    expect(validCreate.status).toBe(201);

    const invalidPatch = await request(app)
      .patch(`/api/services/${validCreate.body.service.id}`)
      .set('x-admin-key', ADMIN_KEY)
      .send({ intervalSec: 10 });
    expect(invalidPatch.status).toBe(400);
    expect(invalidPatch.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects private/SSRF target URLs when ALLOW_PRIVATE_TARGETS is false', async () => {
    const loopbackRes = await request(app)
      .post('/api/services')
      .set('x-admin-key', ADMIN_KEY)
      .send({
        name: 'Local SSRF',
        url: 'http://127.0.0.1:4000/health',
        intervalSec: 30,
        timeoutMs: 2000,
      });
    expect(loopbackRes.status).toBe(400);
    expect(loopbackRes.body.error.code).toBe('SSRF_BLOCKED');

    const metadataRes = await request(app)
      .post('/api/services')
      .set('x-admin-key', ADMIN_KEY)
      .send({
        name: 'Metadata SSRF',
        url: 'http://169.254.169.254/latest/meta-data',
        intervalSec: 30,
        timeoutMs: 2000,
      });
    expect(metadataRes.status).toBe(400);
    expect(metadataRes.body.error.code).toBe('SSRF_BLOCKED');

    const fileRes = await request(app).post('/api/services').set('x-admin-key', ADMIN_KEY).send({
      name: 'File Scheme',
      url: 'file:///etc/passwd',
      intervalSec: 30,
      timeoutMs: 2000,
    });
    expect(fileRes.status).toBe(400);
    expect(fileRes.body.error.code).toBe('INVALID_URL');
  });

  it('supports create, get, patch, checks query, and cascade delete', async () => {
    const createRes = await request(app).post('/api/services').set('x-admin-key', ADMIN_KEY).send({
      name: 'Checkout API',
      url: 'https://example.com/health',
      intervalSec: 20,
      timeoutMs: 2000,
      expectedStatus: 200,
    });
    expect(createRes.status).toBe(201);
    const serviceId = createRes.body.service.id;

    const now = Date.now();
    await Check.create([
      {
        serviceId,
        at: new Date(now - 20_000),
        ok: true,
        statusCode: 200,
        latencyMs: 42,
        errorType: null,
      },
      {
        serviceId,
        at: new Date(now - 10_000),
        ok: false,
        statusCode: 500,
        latencyMs: 18,
        errorType: 'unexpected_status',
      },
    ]);

    const checksRes = await request(app)
      .get(`/api/services/${serviceId}/checks`)
      .query({
        from: new Date(now - 60_000).toISOString(),
        to: new Date(now + 1000).toISOString(),
      });
    expect(checksRes.status).toBe(200);
    expect(checksRes.body.checks).toHaveLength(2);
    expect(checksRes.body.checks[0].ok).toBe(true);
    expect(checksRes.body.checks[1].errorType).toBe('unexpected_status');

    await Deploy.create({
      serviceId,
      commitSha: 'abc1234',
      message: 'deploy test',
      author: 'Dev',
      deployedAt: new Date(now - 15_000),
    });

    const deploysRes = await request(app)
      .get(`/api/services/${serviceId}/deploys`)
      .query({
        from: new Date(now - 60_000).toISOString(),
        to: new Date(now + 1000).toISOString(),
      });
    expect(deploysRes.status).toBe(200);
    expect(deploysRes.body.deploys).toHaveLength(1);
    expect(deploysRes.body.deploys[0].commitSha).toBe('abc1234');

    const listRes = await request(app).get('/api/services');
    expect(listRes.status).toBe(200);
    expect(listRes.body.services[0].recentChecks).toHaveLength(2);
    expect(listRes.body.services[0].recentChecks[0].ok).toBe(true);

    const invalidRange = await request(app)
      .get(`/api/services/${serviceId}/checks`)
      .query({
        from: new Date(now + 10_000).toISOString(),
        to: new Date(now).toISOString(),
      });
    expect(invalidRange.status).toBe(400);

    const patchRes = await request(app)
      .patch(`/api/services/${serviceId}`)
      .set('x-admin-key', ADMIN_KEY)
      .send({ name: 'Checkout V2', expectedStatus: 204 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.service.name).toBe('Checkout V2');
    expect(patchRes.body.service.expectedStatus).toBe(204);

    const deleteRes = await request(app)
      .delete(`/api/services/${serviceId}`)
      .set('x-admin-key', ADMIN_KEY);
    expect(deleteRes.status).toBe(204);

    const afterDelete = await request(app).get(`/api/services/${serviceId}`);
    expect(afterDelete.status).toBe(404);
    expect(await Check.countDocuments({ serviceId })).toBe(0);
  });

  it('bundles only the last 30 minutes of checks and deploys per service for the dashboard', async () => {
    const [first] = await Service.create(
      ['A', 'B'].map((name) => ({
        name,
        url: 'https://example.com',
        intervalSec: 30,
        timeoutMs: 500,
      })),
    );
    const now = Date.now();
    const times = [45, 4, 1].map((minutes) => new Date(now - minutes * 60000));
    await Check.insertMany(
      times.map((at, i) => ({ serviceId: first._id, at, ok: true, latencyMs: i })),
    );
    await Deploy.insertMany(
      times.map((deployedAt, i) => ({
        serviceId: first._id,
        deployedAt,
        commitSha: 'abcd' + i,
        message: 'release',
        author: 'tester',
      })),
    );
    const { body } = await request(app).get('/api/services?view=overview').expect(200);
    const [a, b] = body.services;
    expect(a.recentChecks.map((c) => c.latencyMs)).toEqual([1, 2]);
    expect(a.recentDeploys.map((d) => d.commitSha)).toEqual(['abcd1', 'abcd2']);
    expect(b.recentChecks).toEqual([]);
    expect(b.recentDeploys).toEqual([]);
    expect((await request(app).get('/api/services')).body.services[0]).not.toHaveProperty(
      'recentDeploys',
    );
  });

  it('returns only the latest 20 checks per service in chronological order', async () => {
    const services = await Service.create(
      ['A', 'B', 'C'].map((name) => ({
        name,
        url: 'https://example.com',
        intervalSec: 30,
        timeoutMs: 500,
      })),
    );
    const start = Date.now() - 60000;
    await Check.insertMany(
      services.slice(0, 2).flatMap((service) =>
        Array.from({ length: 25 }, (_, i) => ({
          serviceId: service._id,
          at: new Date(start + i * 1000),
          ok: true,
          latencyMs: i,
        })),
      ),
    );
    const { body } = await request(app).get('/api/services').expect(200);
    for (const service of body.services.slice(0, 2)) {
      expect(service.recentChecks.map((c) => c.latencyMs)).toEqual(
        Array.from({ length: 20 }, (_, i) => i + 5),
      );
      expect(service.recentChecks.every((c) => c.serviceId === service.id)).toBe(true);
    }
    expect(body.services[2].recentChecks).toEqual([]);
  });

  it('rejects a stale patch if another editor changes timing during DNS validation', async () => {
    const service = await Service.create({
      name: 'Concurrent',
      url: 'https://example.com',
      intervalSec: 60,
      timeoutMs: 500,
    });
    const patch = updateService(
      service.id,
      { url: 'https://example.org', timeoutMs: 15000 },
      {
        lookupFn: async () => {
          await updateService(service.id, { intervalSec: 10 });
          return PUBLIC_LOOKUP();
        },
      },
    );
    await expect(patch).rejects.toMatchObject({ statusCode: 409 });
    expect(await Service.findById(service.id)).toMatchObject({
      intervalSec: 10,
      timeoutMs: 500,
      url: 'https://example.com',
    });
  });

  it('validates malformed ObjectIds cleanly', async () => {
    const res = await request(app).get('/api/services/not-an-object-id');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ID');
  });
});
