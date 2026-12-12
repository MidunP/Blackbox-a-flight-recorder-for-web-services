import { Router } from 'express';

/**
 * Mounts the Server-Sent Events stream at /api/events.
 * @param {ReturnType<import('../lib/eventBus.js').createEventBus>} eventBus
 */
export function createEventsRouter(eventBus) {
  const router = Router();
  router.get('/', (req, res) => {
    eventBus.subscribe(req, res);
  });
  return router;
}
