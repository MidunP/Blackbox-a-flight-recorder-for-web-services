import {
  createService,
  deleteService,
  getServiceById,
  listServiceChecks,
  listServiceDeploys,
  listServices,
  updateService,
} from '../services/servicesService.js';

/**
 * Builds HTTP controllers for service management and check history queries.
 * @param {{ allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 */
export function createServicesController(options = {}) {
  const { eventBus } = options;

  return {
    async list(req, res) {
      const services = await listServices({ overview: req.query.view === 'overview' });
      res.json({ services });
    },

    async getById(req, res) {
      const service = await getServiceById(req.params.id);
      res.json({ service });
    },

    async create(req, res) {
      const service = await createService(req.validatedBody, options);
      eventBus?.publish('service.created', { service });
      res.status(201).json({ service });
    },

    async update(req, res) {
      const service = await updateService(req.params.id, req.validatedBody, options);
      eventBus?.publish('service.updated', { service });
      res.json({ service });
    },

    async remove(req, res) {
      await deleteService(req.params.id);
      eventBus?.publish('service.deleted', { serviceId: req.params.id });
      res.status(204).end();
    },

    async listChecks(req, res) {
      const checks = await listServiceChecks(req.params.id, req.validatedQuery);
      res.json({ checks });
    },

    async listDeploys(req, res) {
      const deploys = await listServiceDeploys(req.params.id, req.validatedQuery);
      res.json({ deploys });
    },
  };
}
