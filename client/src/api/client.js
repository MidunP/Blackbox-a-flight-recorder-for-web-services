export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Performs a JSON API request and throws ApiError with server envelope details on failure.
 * @param {string} path
 * @param {{
 *   method?: string,
 *   body?: unknown,
 *   adminKey?: string,
 *   signal?: AbortSignal
 * }} [options]
 */
export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, adminKey, signal } = options;
  const headers = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (adminKey) {
    headers['x-admin-key'] = adminKey;
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (response.status === 204) {
    return null;
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    if (!response.ok) {
      throw new ApiError(response.status, 'HTTP_ERROR', `Request failed (${response.status})`);
    }
    return null;
  }

  if (!response.ok) {
    const err = data?.error;
    throw new ApiError(
      response.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? `Request failed (${response.status})`,
      err?.details ?? null,
    );
  }

  return data;
}
