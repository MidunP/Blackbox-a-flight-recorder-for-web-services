import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { Deploy } from '../models/Deploy.js';
import { Service } from '../models/Service.js';

export const createDeploySchema = z.object({
  serviceId: z.string().refine((val) => mongoose.isValidObjectId(val), 'Invalid serviceId'),
  commitSha: z.string().trim().min(4).max(64),
  message: z.string().trim().min(1).max(500),
  author: z.string().trim().min(1).max(120),
  deployedAt: z.coerce.date(),
});

/**
 * Formats a Deploy document for API responses.
 * @param {Record<string, any>} doc
 */
export function serializeDeploy(doc) {
  return {
    id: String(doc._id),
    serviceId: String(doc.serviceId),
    commitSha: doc.commitSha,
    message: doc.message,
    author: doc.author,
    deployedAt: doc.deployedAt,
    createdAt: doc.createdAt,
  };
}

/**
 * Records a deploy idempotently using the { serviceId, commitSha, deployedAt } unique index.
 * Returns { deploy, duplicate: true } when the exact webhook was already processed.
 * @param {z.infer<typeof createDeploySchema>} input
 */
export async function recordDeploy(input) {
  const serviceExists = await Service.exists({ _id: input.serviceId });
  if (!serviceExists) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  try {
    const created = await Deploy.create(input);
    return { deploy: serializeDeploy(created.toObject()), duplicate: false };
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
      const existing = await Deploy.findOne({
        serviceId: input.serviceId,
        commitSha: input.commitSha,
        deployedAt: input.deployedAt,
      }).lean();
      if (existing) {
        return { deploy: serializeDeploy(existing), duplicate: true };
      }
    }
    throw err;
  }
}
