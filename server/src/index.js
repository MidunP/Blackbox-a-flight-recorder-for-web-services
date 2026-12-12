import path from 'node:path';
import { createApp } from './app.js';
import { disconnectDatabase, startDatabaseConnectionLoop } from './config/database.js';
import { loadEnvFileIfPresent, parseEnv } from './config/env.js';
import { createEventBus } from './lib/eventBus.js';
import { logger } from './lib/logger.js';
import { createScheduler } from './scheduler/scheduler.js';

loadEnvFileIfPresent();
const serveClient = process.argv.includes('--serve-client');
const env = parseEnv(serveClient ? { ...process.env, NODE_ENV: 'production' } : process.env);

const eventBus = createEventBus();
const app = createApp({
  clientDir: serveClient ? path.resolve(import.meta.dirname, '../../client/dist') : undefined,
  adminKey: env.ADMIN_KEY,
  webhookSecret: env.DEPLOY_WEBHOOK_SECRET,
  allowPrivateTargets: env.ALLOW_PRIVATE_TARGETS,
  eventBus,
});
const dbLoop = startDatabaseConnectionLoop(env.MONGODB_URI, logger);
const scheduler = createScheduler({
  allowPrivateTargets: env.ALLOW_PRIVATE_TARGETS,
  eventBus,
  logger,
});
scheduler.start();

const server = app.listen(env.PORT, () => {
  logger.info('Blackbox API listening', {
    port: env.PORT,
    env: env.NODE_ENV,
    allowPrivateTargets: env.ALLOW_PRIVATE_TARGETS,
  });
});

async function shutdown(signal) {
  logger.info('Shutting down server', { signal });
  dbLoop.stop();
  await scheduler.stop();
  eventBus.closeAll();
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
