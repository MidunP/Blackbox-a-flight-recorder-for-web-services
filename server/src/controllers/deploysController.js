import { recordDeploy } from '../services/deploysService.js';

/**
 * Builds controller for incoming deploy webhooks.
 * @param {{ eventBus?: ReturnType<import('../lib/eventBus.js').createEventBus> }} [options]
 */
export function createDeploysController(options = {}) {
  const { eventBus } = options;

  return {
    async create(req, res) {
      const { deploy, duplicate } = await recordDeploy(req.validatedBody);
      if (duplicate) {
        res.status(200).json({ deploy, duplicate: true });
        return;
      }

      eventBus?.publish('deploy.recorded', { deploy });
      res.status(201).json({ deploy, duplicate: false });
    },
  };
}
