import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';

describe('GET /api/health', () => {
  let mongod;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
  }, 30_000);

  afterAll(async () => {
    await disconnectDatabase();
    if (mongod) {
      await mongod.stop();
    }
  });

  it('returns 503 with standard error envelope when database is disconnected', async () => {
    await disconnectDatabase();
    const app = createApp();
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database connection is unavailable',
        details: null,
      },
    });
  });

  it('returns 200 when MongoDB is connected and reachable', async () => {
    await connectDatabase(mongod.getUri());

    const app = createApp();
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(typeof res.body.uptimeSec).toBe('number');
  });

  it('returns 404 with standard error envelope for unknown routes', async () => {
    const app = createApp();
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.details).toBeNull();
  });
});
