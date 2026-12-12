import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createEventBus } from './lib/eventBus.js';
import { requireDatabase } from './middleware/requireDatabase.js';
import { createDeploysRouter } from './routes/deploysRoutes.js';
import { createEventsRouter } from './routes/eventsRoutes.js';
import { healthRouter } from './routes/healthRoutes.js';
import { incidentsRouter } from './routes/incidentsRoutes.js';
import { createServicesRouter } from './routes/servicesRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

/**
 * Creates the Express application without binding a network port.
 * @param {{
 *   clientDir?: string,
 *   adminKey?: string,
 *   webhookSecret?: string,
 *   allowPrivateTargets?: boolean,
 *   lookupFn?: Function,
 *   eventBus?: ReturnType<typeof createEventBus>
 * }} [options]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const eventBus = options.eventBus ?? createEventBus();
  const app = express();
  app.disable('x-powered-by');
  app.locals.eventBus = eventBus;

  // Mount deploy webhooks before express.json() so HMAC verification reads raw socket bytes.
  app.use(
    '/api/deploys',
    requireDatabase,
    createDeploysRouter({ webhookSecret: options.webhookSecret, eventBus }),
  );

  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/services', requireDatabase, createServicesRouter({ ...options, eventBus }));
  app.use('/api/incidents', requireDatabase, incidentsRouter);
  app.use('/api/events', createEventsRouter(eventBus));

  if (options.clientDir) {
    const index = path.join(options.clientDir, 'index.html');
    if (!fs.existsSync(index))
      throw new Error('Missing client build. Run npm run build before npm start.');
    app.use('/api', notFoundHandler);
    app.use(
      '/assets',
      express.static(path.join(options.clientDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
        index: false,
      }),
    );
    app.get(['/', '/docs', '/services/:id', '/incidents/:id'], (_req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(index);
    });
  }
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
