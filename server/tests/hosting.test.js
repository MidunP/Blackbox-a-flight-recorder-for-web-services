import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { it, expect } from 'vitest';
import { createApp } from '../src/app.js';

it('serves browser routes and versioned assets while keeping API errors in JSON', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blackbox-hosting-'));
  try {
    expect(() => createApp({ clientDir: dir })).toThrow(/npm run build/);
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<main>Blackbox</main>');
    fs.writeFileSync(path.join(dir, 'assets', 'main-hash.js'), 'export default 1');
    const app = createApp({ clientDir: dir });
    for (const route of ['/', '/docs', '/services/new', '/services/abc', '/incidents/abc']) {
      await request(app)
        .get(route)
        .expect(200, '<main>Blackbox</main>')
        .expect('Cache-Control', 'no-cache');
    }
    await request(app)
      .get('/assets/main-hash.js')
      .expect(200)
      .expect('Cache-Control', /immutable/);
    for (const route of ['/api/missing', '/assets/missing.js', '/.env', '/break']) {
      const res = await request(app).get(route).expect(404).expect('Content-Type', /json/);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
