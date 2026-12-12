import { pingDatabase } from '../config/database.js';
import { formatErrorPayload } from '../lib/errors.js';

/**
 * Reports process and database readiness; returns 503 if MongoDB is unreachable.
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 */
export async function getHealth(_req, res) {
  const dbReady = await pingDatabase();
  if (!dbReady) {
    res
      .status(503)
      .json(formatErrorPayload('DATABASE_UNAVAILABLE', 'Database connection is unavailable'));
    return;
  }

  res.status(200).json({
    status: 'ok',
    database: 'connected',
    uptimeSec: Math.floor(process.uptime()),
  });
}
