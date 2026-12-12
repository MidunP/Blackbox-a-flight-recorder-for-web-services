import { Router } from 'express';
import { incidentsController } from '../controllers/incidentsController.js';
import { validateObjectIdParam, validateQuery } from '../middleware/validate.js';
import { listIncidentsQuerySchema } from '../services/incidentsService.js';

export const incidentsRouter = Router();

incidentsRouter.get('/', validateQuery(listIncidentsQuerySchema), incidentsController.list);
incidentsRouter.get('/:id', validateObjectIdParam('id'), incidentsController.getById);
incidentsRouter.get('/:id/replay', validateObjectIdParam('id'), incidentsController.replay);
