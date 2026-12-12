import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('parseEnv', () => {
  it('applies development defaults when optional values are omitted', () => {
    const env = parseEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3001);
    expect(env.MONGODB_URI).toBe('mongodb://127.0.0.1:27017/blackbox');
    expect(env.ALLOW_PRIVATE_TARGETS).toBe(false);
    expect(env.CLIENT_ORIGIN).toBe('http://localhost:5173');
  });

  it('rejects missing required secrets in production', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/MONGODB_URI/);
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost:27017/blackbox',
      }),
    ).toThrow(/ADMIN_KEY/);
  });

  it('rejects the private demo override in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost/db',
        ADMIN_KEY: 'test',
        DEPLOY_WEBHOOK_SECRET: 'test',
        ALLOW_PRIVATE_TARGETS: 'true',
      }),
    ).toThrow(/ALLOW_PRIVATE_TARGETS/);
  });

  it('rejects example keys on production startup', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost/db',
        ADMIN_KEY: 'change-this-admin-key',
        DEPLOY_WEBHOOK_SECRET: 'change-this-deploy-secret',
      }),
    ).toThrow(/ADMIN_KEY.*DEPLOY_WEBHOOK_SECRET/);
  });

  it('rejects invalid port numbers', () => {
    expect(() => parseEnv({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ PORT: 'not-a-port' })).toThrow(/PORT/);
  });

  it('parses ALLOW_PRIVATE_TARGETS strictly as boolean', () => {
    expect(parseEnv({ ALLOW_PRIVATE_TARGETS: 'true' }).ALLOW_PRIVATE_TARGETS).toBe(true);
    expect(() => parseEnv({ ALLOW_PRIVATE_TARGETS: 'yes' })).toThrow(/ALLOW_PRIVATE_TARGETS/);
  });
});
