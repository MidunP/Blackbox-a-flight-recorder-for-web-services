import mongoose from 'mongoose';
import { AppError } from '../lib/errors.js';

/**
 * Fails fast with 503 when MongoDB is not connected instead of waiting for Mongoose command buffering.
 * @param {import('express').Request} _req
 * @param {import('express').Response} _res
 * @param {import('express').NextFunction} next
 */
export function requireDatabase(_req, _res, next) {
  if (mongoose.connection.readyState !== 1) {
    next(new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection is unavailable'));
    return;
  }
  next();
}
