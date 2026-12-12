import mongoose from 'mongoose';
import { AppError } from '../lib/errors.js';

/**
 * Validates that a route parameter is a valid MongoDB ObjectId.
 * @param {string} [paramName]
 * @returns {import('express').RequestHandler}
 */
export function validateObjectIdParam(paramName = 'id') {
  return (req, _res, next) => {
    const value = req.params[paramName];
    if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
      next(new AppError(400, 'INVALID_ID', `Invalid ${paramName} identifier`));
      return;
    }
    next();
  };
}

/**
 * Parses req.body against a Zod schema and attaches the parsed data to req.validatedBody.
 * @param {import('zod').ZodTypeAny} schema
 * @returns {import('express').RequestHandler}
 */
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(result.error);
      return;
    }
    req.validatedBody = result.data;
    next();
  };
}

/**
 * Parses req.query against a Zod schema and attaches the parsed data to req.validatedQuery.
 * @param {import('zod').ZodTypeAny} schema
 * @returns {import('express').RequestHandler}
 */
export function validateQuery(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(result.error);
      return;
    }
    req.validatedQuery = result.data;
    next();
  };
}
