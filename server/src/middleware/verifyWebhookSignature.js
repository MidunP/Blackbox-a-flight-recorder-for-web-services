import { AppError } from '../lib/errors.js';
import { verifyWebhookSignature } from '../lib/signatures.js';

/**
 * Verifies HMAC-SHA256 over the raw request body before parsing JSON.
 * Expects express.raw() to have populated req.body as a Buffer.
 * @param {string | undefined} webhookSecret
 * @returns {import('express').RequestHandler}
 */
export function requireWebhookSignature(webhookSecret) {
  return (req, _res, next) => {
    if (!webhookSecret) {
      next(
        new AppError(
          503,
          'WEBHOOK_AUTH_UNCONFIGURED',
          'Deploy webhook authentication is not configured',
        ),
      );
      return;
    }

    if (!Buffer.isBuffer(req.body)) {
      next(new AppError(400, 'INVALID_BODY', 'Expected raw webhook body'));
      return;
    }

    const signature = req.get('x-blackbox-signature') ?? req.get('x-hub-signature-256');
    if (!verifyWebhookSignature(req.body, signature, webhookSecret)) {
      next(new AppError(401, 'INVALID_SIGNATURE', 'Valid webhook signature is required'));
      return;
    }

    try {
      const text = req.body.toString('utf8');
      req.body = text.length > 0 ? JSON.parse(text) : {};
    } catch {
      next(new AppError(400, 'INVALID_JSON', 'Malformed JSON request body'));
      return;
    }

    next();
  };
}
