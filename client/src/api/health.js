/**
 * Fetches server and database readiness from /api/health.
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ status: string, database: string, uptimeSec: number }>}
 */
export async function fetchHealth(signal) {
  const response = await fetch('/api/health', { signal });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.error?.message ?? 'Server health check failed');
  }

  return data;
}
