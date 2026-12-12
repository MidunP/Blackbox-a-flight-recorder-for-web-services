/**
 * Builds the canonical error response shape used across all API endpoints.
 * @param {string} code
 * @param {string} message
 * @param {unknown} [details]
 * @returns {{ error: { code: string, message: string, details: unknown } }}
 */
export function formatErrorPayload(code, message, details = null) {
  return {
    error: {
      code,
      message,
      details,
    },
  };
}

/**
 * Operational error with an explicit HTTP status code and machine-readable code.
 */
export class AppError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} code
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
