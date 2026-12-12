import { createApp } from './app.js';
import { disconnectDatabase, startDatabaseConnectionLoop } from './config/database.js';
import { loadEnvFileIfPresent, parseEnv } from './config/env.js';
import { logger } from './lib/logger.js';

loadEnvFileIfPresent();
const env = parseEnv();

const app = createApp();
const dbLoop = startDatabaseConnectionLoop(env.MONGODB_URI, logger);

const server = app.listen(env.PORT, () => {
  logger.info('Blackbox API listening', { port: env.PORT, env: env.NODE_ENV });
});

async function shutdown(signal) {
  logger.info('Shutting down server', { signal });
  dbLoop.stop();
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
