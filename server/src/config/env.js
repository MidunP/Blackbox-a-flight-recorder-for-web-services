import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const ROOT_ENV_PATH = path.resolve(import.meta.dirname, '../../../.env');

const booleanFlagSchema = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    MONGODB_URI: z.string().trim().min(1).optional(),
    ADMIN_KEY: z.string().trim().min(1).optional(),
    DEPLOY_WEBHOOK_SECRET: z.string().trim().min(1).optional(),
    ALLOW_PRIVATE_TARGETS: booleanFlagSchema,
    CLIENT_ORIGIN: z.string().trim().url().default('http://localhost:5173'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      for (const field of ['ADMIN_KEY', 'DEPLOY_WEBHOOK_SECRET']) {
        if (['change-this-admin-key', 'change-this-deploy-secret'].includes(env[field])) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: 'Replace the example value before starting production.',
          });
        }
      }
    }
    if (env.NODE_ENV === 'production' && env.ALLOW_PRIVATE_TARGETS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ALLOW_PRIVATE_TARGETS'],
        message: 'Private targets are only supported for local development',
      });
    }
    if (env.NODE_ENV === 'production' && !env.MONGODB_URI) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required in production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.ADMIN_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ADMIN_KEY'],
        message: 'ADMIN_KEY is required in production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.DEPLOY_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DEPLOY_WEBHOOK_SECRET'],
        message: 'DEPLOY_WEBHOOK_SECRET is required in production',
      });
    }
  })
  .transform((env) => ({
    ...env,
    MONGODB_URI: env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/blackbox',
  }));

/**
 * Loads the repository root .env file when present outside test runs.
 */
export function loadEnvFileIfPresent() {
  if (process.env.NODE_ENV === 'test') {
    return;
  }
  if (fs.existsSync(ROOT_ENV_PATH)) {
    process.loadEnvFile(ROOT_ENV_PATH);
  }
}

/**
 * Validates environment variables and applies development defaults.
 * @param {Record<string, string | undefined>} [rawEnv]
 */
export function parseEnv(rawEnv = process.env) {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return result.data;
}
