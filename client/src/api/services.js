import { apiRequest } from './client.js';

/**
 * @param {AbortSignal} [signal]
 */
export async function fetchServices(signal) {
  const data = await apiRequest('/api/services?view=overview', { signal });
  return data.services;
}

/**
 * @param {string} id
 * @param {AbortSignal} [signal]
 */
export async function fetchService(id, signal) {
  const data = await apiRequest(`/api/services/${encodeURIComponent(id)}`, { signal });
  return data.service;
}

/**
 * @param {Record<string, unknown>} payload
 * @param {string} adminKey
 */
export async function createService(payload, adminKey) {
  const data = await apiRequest('/api/services', {
    method: 'POST',
    body: payload,
    adminKey,
  });
  return data.service;
}

/**
 * @param {string} id
 * @param {Record<string, unknown>} payload
 * @param {string} adminKey
 */
export async function updateService(id, payload, adminKey) {
  const data = await apiRequest(`/api/services/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
    adminKey,
  });
  return data.service;
}

/**
 * @param {string} id
 * @param {string} adminKey
 */
export async function deleteService(id, adminKey) {
  await apiRequest(`/api/services/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    adminKey,
  });
}

/**
 * @param {string} id
 * @param {{ from: Date, to: Date }} range
 * @param {AbortSignal} [signal]
 */
export async function fetchServiceChecks(id, range, signal) {
  const params = new URLSearchParams({
    from: range.from.toISOString(),
    to: range.to.toISOString(),
  });
  const data = await apiRequest(`/api/services/${encodeURIComponent(id)}/checks?${params}`, {
    signal,
  });
  return data.checks;
}

/**
 * @param {string} id
 * @param {{ from: Date, to: Date }} range
 * @param {AbortSignal} [signal]
 */
export async function fetchServiceDeploys(id, range, signal) {
  const params = new URLSearchParams({
    from: range.from.toISOString(),
    to: range.to.toISOString(),
  });
  const data = await apiRequest(`/api/services/${encodeURIComponent(id)}/deploys?${params}`, {
    signal,
  });
  return data.deploys;
}
