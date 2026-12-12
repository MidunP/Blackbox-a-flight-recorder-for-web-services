import {
  createService,
  deleteService,
  getServiceById,
  listServiceChecks,
  listServices,
  updateService,
} from '../services/servicesService.js';

/**
 * Builds HTTP controllers for service management and check history queries.
 * @param {{ allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 */
export function createServicesController(options = {}) {
  return {
    async list(_req, res) {
      const services = await listServices();
      res.json({ services });
    },

    async getById(req, res) {
      const service = await getServiceById(req.params.id);
      res.json({ service });
    },

    async create(req, res) {
      const service = await createService(req.validatedBody, options);
      res.status(201).json({ service });
    },

    async update(req, res) {
      const service = await updateService(req.params.id, req.validatedBody, options);
      res.json({ service });
    },

    async remove(req, res) {
      await deleteService(req.params.id);
      res.status(204).end();
    },

    async listChecks(req, res) {
      const checks = await listServiceChecks(req.params.id, req.validatedQuery);
      res.json({ checks });
    },
  };
}
