import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * SIMULATED DEMO SCRIPT:
 * Sends a signed deploy webhook for the monitored demo service and immediately
 * breaks the demo target so Blackbox opens an incident with a suspect deploy.
 */

const rootEnvPath = path.resolve(import.meta.dirname, '../../.env');
if (fs.existsSync(rootEnvPath)) {
  process.loadEnvFile(rootEnvPath);
}

const apiUrl = process.env.BLACKBOX_URL || 'http://127.0.0.1:3001';
const demoUrl = process.env.DEMO_TARGET_URL || 'http://127.0.0.1:4000';
const webhookSecret = process.env.DEPLOY_WEBHOOK_SECRET;

if (!webhookSecret) {
  console.error('Missing DEPLOY_WEBHOOK_SECRET in environment or .env');
  process.exit(1);
}

async function resolveServiceId() {
  if (process.env.SERVICE_ID) {
    return process.env.SERVICE_ID;
  }

  const res = await fetch(`${apiUrl}/api/services`);
  if (!res.ok) {
    throw new Error(`Failed to fetch services: HTTP ${res.status}`);
  }
  const data = await res.json();
  const match = data.services.find((svc) => svc.url.startsWith(demoUrl)) ?? data.services[0];
  if (!match) {
    throw new Error('No monitored services found. Register the demo target service first.');
  }
  return match.id;
}

async function run() {
  const serviceId = await resolveServiceId();
  const commitSha = crypto.randomBytes(4).toString('hex');
  const deployedAt = new Date().toISOString();

  const rawBody = JSON.stringify({
    serviceId,
    commitSha,
    message: '[simulated] deploy faulty payment handler',
    author: 'demo-simulator',
    deployedAt,
  });

  const digest = crypto.createHmac('sha256', webhookSecret).update(rawBody, 'utf8').digest('hex');

  console.log(`[SIMULATED DEMO] Sending signed deploy webhook ${commitSha} for ${serviceId}...`);
  const deployRes = await fetch(`${apiUrl}/api/deploys`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-blackbox-signature': `sha256=${digest}`,
    },
    body: rawBody,
  });

  if (!deployRes.ok) {
    throw new Error(`Deploy webhook failed (${deployRes.status}): ${await deployRes.text()}`);
  }

  console.log(`[SIMULATED DEMO] Breaking demo target at ${demoUrl}/break (HTTP 500)...`);
  const breakRes = await fetch(`${demoUrl}/break`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'error', statusCode: 500 }),
  });

  if (!breakRes.ok) {
    throw new Error(`Failed to break demo target (${breakRes.status}): ${await breakRes.text()}`);
  }

  console.log('[SIMULATED DEMO] Done. Wait 3 check intervals to see the incident and suspect.');
  console.log(`[SIMULATED DEMO] Heal later with: curl -X POST ${demoUrl}/heal`);
}

run().catch((err) => {
  console.error('[SIMULATED DEMO] Error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
