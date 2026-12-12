import { apiRequest } from './client.js';

/**
 * @param {{ status?: 'open' | 'resolved', serviceId?: string, limit?: number }} [query]
 * @param {AbortSignal} [signal]
 */
export async function fetchIncidents(query = {}, signal) {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.serviceId) params.set('serviceId', query.serviceId);
  if (query.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const data = await apiRequest(`/api/incidents${qs ? `?${qs}` : ''}`, { signal });
  return data.incidents;
}

/**
 * @param {string} id
 * @param {AbortSignal} [signal]
 */
export async function fetchIncident(id, signal) {
  const data = await apiRequest(`/api/incidents/${encodeURIComponent(id)}`, { signal });
  return data.incident;
}

/**
 * @param {string} id
 * @param {AbortSignal} [signal]
 */
export async function fetchIncidentReplay(id, signal) {
  const data = await apiRequest(`/api/incidents/${encodeURIComponent(id)}/replay`, { signal });
  return data.replay;
}
