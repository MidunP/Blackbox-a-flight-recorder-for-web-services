import express, { Router } from 'express';
import { createDeploysController } from '../controllers/deploysController.js';
import { validateBody } from '../middleware/validate.js';
import { requireWebhookSignature } from '../middleware/verifyWebhookSignature.js';
import { createDeploySchema } from '../services/deploysService.js';

/**
 * Mounts deploy webhook ingestion with raw-body HMAC verification.
 * @param {{ webhookSecret?: string, eventBus?: ReturnType<import('../lib/eventBus.js').createEventBus> }} [options]
 */
export function createDeploysRouter(options = {}) {
  const router = Router();
  const controller = createDeploysController(options);

  router.post(
    '/',
    express.raw({ type: '*/*', limit: '1mb' }),
    requireWebhookSignature(options.webhookSecret),
    validateBody(createDeploySchema),
    controller.create,
  );

  return router;
}
