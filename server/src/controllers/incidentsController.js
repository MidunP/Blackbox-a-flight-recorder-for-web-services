import { getIncidentById, listIncidents } from '../services/incidentsService.js';
import { getIncidentReplay } from '../services/replayService.js';

export const incidentsController = {
  async list(req, res) {
    const incidents = await listIncidents(req.validatedQuery);
    res.json({ incidents });
  },

  async getById(req, res) {
    const incident = await getIncidentById(req.params.id);
    res.json({ incident });
  },

  async replay(req, res) {
    const replay = await getIncidentReplay(req.params.id);
    res.json({ replay });
  },
};
