import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError, formatErrorPayload } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * Responds with a structured 404 when no route matches.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function notFoundHandler(req, res) {
  res
    .status(404)
    .json(formatErrorPayload('NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

/**
 * Central Express error handler returning the standard error envelope.
 * @param {unknown} err
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} _next
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json(formatErrorPayload(err.code, err.message, err.details));
    return;
  }

  if (err instanceof ZodError) {
    res
      .status(400)
      .json(formatErrorPayload('VALIDATION_ERROR', 'Request validation failed', err.issues));
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json(formatErrorPayload('INVALID_ID', `Invalid identifier for ${err.path}`));
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    res
      .status(400)
      .json(formatErrorPayload('VALIDATION_ERROR', 'Model validation failed', err.errors));
    return;
  }

  if (
    err instanceof mongoose.Error.MongooseServerSelectionError ||
    (err instanceof Error && err.name === 'MongoNetworkError')
  ) {
    res
      .status(503)
      .json(formatErrorPayload('DATABASE_UNAVAILABLE', 'Database connection is unavailable'));
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    res.status(400).json(formatErrorPayload('INVALID_JSON', 'Malformed JSON request body'));
    return;
  }

  logger.error('Unhandled server error', {
    message: err instanceof Error ? err.message : String(err),
  });
  res.status(500).json(formatErrorPayload('INTERNAL_ERROR', 'An unexpected server error occurred'));
}
