import crypto from 'node:crypto';
import { AppError } from '../lib/errors.js';

/**
 * Computes a fixed-length SHA-256 digest so timingSafeEqual never leaks key length.
 * @param {string} value
 * @returns {Buffer}
 */
function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Middleware requiring a valid x-admin-key header matching the configured ADMIN_KEY.
 * @param {string | undefined} expectedAdminKey
 * @returns {import('express').RequestHandler}
 */
export function requireAdmin(expectedAdminKey) {
  const expectedDigest = expectedAdminKey ? sha256(expectedAdminKey) : null;

  return (req, _res, next) => {
    if (!expectedDigest) {
      next(new AppError(503, 'ADMIN_AUTH_UNCONFIGURED', 'Admin authentication is not configured'));
      return;
    }

    const provided = req.get('x-admin-key');
    if (typeof provided !== 'string' || provided.length === 0) {
      next(new AppError(401, 'UNAUTHORIZED', 'Valid admin key is required'));
      return;
    }

    const providedDigest = sha256(provided);
    if (!crypto.timingSafeEqual(expectedDigest, providedDigest)) {
      next(new AppError(401, 'UNAUTHORIZED', 'Valid admin key is required'));
      return;
    }

    next();
  };
}
