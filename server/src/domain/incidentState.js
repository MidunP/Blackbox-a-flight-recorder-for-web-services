export const FAILURES_TO_OPEN_INCIDENT = 3;
export const SUCCESSES_TO_RESOLVE_INCIDENT = 2;

/**
 * Formats a concise human-readable error label for a failed check.
 * @param {{ statusCode?: number | null, errorType?: string | null }} check
 * @returns {string}
 */
export function formatCheckError(check) {
  if (typeof check.statusCode === 'number') {
    return `HTTP ${check.statusCode}`;
  }
  if (check.errorType) {
    return check.errorType;
  }
  return 'network_error';
}

/**
 * Pure state-transition rule for a monitored service given one check outcome.
 *
 * Rules:
 * - unknown | healthy | failing + success -> healthy (no incident)
 * - 3 consecutive failures -> down, ensure open incident (startedAt = failure #1)
 * - down + 1 success -> remain down; 2 consecutive successes -> healthy & resolve incident
 *
 * @param {{
 *   state: 'unknown' | 'healthy' | 'failing' | 'down',
 *   failStreak: number,
 *   successStreak: number,
 *   failureStart: Date | null,
 *   failureFirstError?: string | null
 * }} service
 * @param {{ at: Date, ok: boolean, statusCode?: number | null, errorType?: string | null }} check
 */
export function evaluateCheckTransition(service, check) {
  if (check.ok) {
    if (service.state === 'down') {
      const successStreak = service.successStreak + 1;
      if (successStreak >= SUCCESSES_TO_RESOLVE_INCIDENT) {
        return {
          nextState: 'healthy',
          failStreak: 0,
          successStreak,
          failureStart: null,
          failureFirstError: null,
          incidentAction: {
            type: 'resolve',
            resolvedAt: check.at,
          },
        };
      }

      const failureStart = service.failureStart ?? check.at;
      const failureFirstError = service.failureFirstError ?? 'unknown';
      return {
        nextState: 'down',
        failStreak: 0,
        successStreak,
        failureStart,
        failureFirstError,
        incidentAction: {
          type: 'ensure_open',
          startedAt: failureStart,
          detectedAt: check.at,
          firstError: failureFirstError,
        },
      };
    }

    return {
      nextState: 'healthy',
      failStreak: 0,
      successStreak: service.state === 'healthy' ? service.successStreak + 1 : 1,
      failureStart: null,
      failureFirstError: null,
      incidentAction: null,
    };
  }

  const failStreak = service.failStreak + 1;
  const errorLabel = formatCheckError(check);

  if (service.state === 'down') {
    const failureStart = service.failureStart ?? check.at;
    const failureFirstError = service.failureFirstError ?? errorLabel;
    return {
      nextState: 'down',
      failStreak,
      successStreak: 0,
      failureStart,
      failureFirstError,
      incidentAction: {
        type: 'ensure_open',
        startedAt: failureStart,
        detectedAt: check.at,
        firstError: failureFirstError,
      },
    };
  }

  const failureStart = service.failStreak === 0 ? check.at : (service.failureStart ?? check.at);
  const failureFirstError =
    service.failStreak === 0 ? errorLabel : (service.failureFirstError ?? errorLabel);

  if (failStreak >= FAILURES_TO_OPEN_INCIDENT) {
    return {
      nextState: 'down',
      failStreak,
      successStreak: 0,
      failureStart,
      failureFirstError,
      incidentAction: {
        type: 'ensure_open',
        startedAt: failureStart,
        detectedAt: check.at,
        firstError: failureFirstError,
      },
    };
  }

  return {
    nextState: 'failing',
    failStreak,
    successStreak: 0,
    failureStart,
    failureFirstError,
    incidentAction: null,
  };
}
