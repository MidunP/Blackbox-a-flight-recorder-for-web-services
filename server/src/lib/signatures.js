import crypto from 'node:crypto';

const SIGNATURE_PATTERN = /^sha256=([0-9a-fA-F]{64})$/;

/**
 * Computes an HMAC-SHA256 signature header ("sha256=<hex>") over raw payload bytes.
 * @param {Buffer | string} rawBody
 * @param {string} secret
 * @returns {string}
 */
export function signWebhookPayload(rawBody, secret) {
  const buf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const digest = crypto.createHmac('sha256', secret).update(buf).digest('hex');
  return `sha256=${digest}`;
}

/**
 * Verifies an HMAC-SHA256 webhook signature over raw body bytes in constant time.
 * @param {Buffer} rawBody
 * @param {string | undefined} headerValue
 * @param {string} secret
 * @returns {boolean}
 */
export function verifyWebhookSignature(rawBody, headerValue, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof headerValue !== 'string' || !secret) {
    return false;
  }

  const match = SIGNATURE_PATTERN.exec(headerValue.trim());
  if (!match) {
    return false;
  }

  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const provided = Buffer.from(match[1], 'hex');

  if (expected.length !== provided.length) {
    return false;
  }

  return crypto.timingSafeEqual(expected, provided);
}
