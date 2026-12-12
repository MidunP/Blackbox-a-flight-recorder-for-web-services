import express from 'express';

/**
 * Creates a controllable demo target API for simulating outages and recovery.
 * @returns {import('express').Express}
 */
export function createDemoTargetApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const state = {
    mode: 'ok',
    statusCode: 500,
    delayMs: 15000,
  };

  app.get('/health', (req, res) => {
    if (state.mode === 'ok') {
      res.status(200).json({ status: 'ok' });
      return;
    }

    if (state.mode === 'timeout') {
      const timer = setTimeout(() => {
        if (!res.headersSent) {
          res.status(503).json({ status: 'broken', mode: 'timeout' });
        }
      }, state.delayMs);

      req.on('close', () => {
        clearTimeout(timer);
      });
      return;
    }

    res.status(state.statusCode).json({ status: 'broken', mode: 'error' });
  });

  app.post('/break', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mode = body.mode === 'timeout' ? 'timeout' : 'error';
    const statusCode =
      Number.isInteger(body.statusCode) && body.statusCode >= 400 && body.statusCode <= 599
        ? body.statusCode
        : 500;
    const delayMs =
      Number.isInteger(body.delayMs) && body.delayMs >= 100 && body.delayMs <= 60000
        ? body.delayMs
        : 15000;

    state.mode = mode;
    state.statusCode = statusCode;
    state.delayMs = delayMs;

    res.status(200).json({ status: 'broken', ...state });
  });

  app.post('/heal', (_req, res) => {
    state.mode = 'ok';
    res.status(200).json({ status: 'ok' });
  });

  return app;
}
