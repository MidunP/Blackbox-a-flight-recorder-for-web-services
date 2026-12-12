import { Router } from 'express';
import { createServicesController } from '../controllers/servicesController.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { validateBody, validateObjectIdParam, validateQuery } from '../middleware/validate.js';
import {
  checksQuerySchema,
  createServiceSchema,
  updateServiceSchema,
} from '../services/servicesService.js';

/**
 * Mounts service CRUD and check history endpoints.
 * @param {{ adminKey?: string, allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 */
export function createServicesRouter(options = {}) {
  const router = Router();
  const controller = createServicesController(options);
  const adminAuth = requireAdmin(options.adminKey);

  router.get('/', controller.list);
  router.post('/', adminAuth, validateBody(createServiceSchema), controller.create);

  router.get('/:id', validateObjectIdParam('id'), controller.getById);
  router.patch(
    '/:id',
    adminAuth,
    validateObjectIdParam('id'),
    validateBody(updateServiceSchema),
    controller.update,
  );
  router.delete('/:id', adminAuth, validateObjectIdParam('id'), controller.remove);

  router.get(
    '/:id/checks',
    validateObjectIdParam('id'),
    validateQuery(checksQuerySchema),
    controller.listChecks,
  );

  router.get(
    '/:id/deploys',
    validateObjectIdParam('id'),
    validateQuery(checksQuerySchema),
    controller.listDeploys,
  );

  return router;
}
