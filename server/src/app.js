import express from 'express';
import { healthRouter } from './routes/healthRoutes.js';
import { createServicesRouter } from './routes/servicesRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

/**
 * Creates the Express application without binding a network port.
 * @param {{ adminKey?: string, allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/services', createServicesRouter(options));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
