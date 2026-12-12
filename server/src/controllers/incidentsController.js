import { getIncidentById, listIncidents } from '../services/incidentsService.js';

export const incidentsController = {
  async list(req, res) {
    const incidents = await listIncidents(req.validatedQuery);
    res.json({ incidents });
  },

  async getById(req, res) {
    const incident = await getIncidentById(req.params.id);
    res.json({ incident });
  },
};
