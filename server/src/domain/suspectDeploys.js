export const SUSPECT_WINDOW_MS = 30 * 60 * 1000;

/**
 * Selects suspect deploys for an incident using a pure timestamp window:
 * deploys for the same service with deployedAt in [startedAt - 30 min, startedAt].
 * The most recent deploy in the window is the suspect; earlier ones follow in descending order.
 *
 * @param {Array<{ serviceId?: unknown, deployedAt: Date | string }>} deploys
 * @param {Date | string} startedAt
 * @param {unknown} [serviceId]
 * @returns {{ suspect: any | null, otherDeploys: any[] }}
 */
export function selectSuspectDeploys(deploys, startedAt, serviceId) {
  const startedMs = new Date(startedAt).getTime();
  if (Number.isNaN(startedMs)) {
    return { suspect: null, otherDeploys: [] };
  }
  const windowStartMs = startedMs - SUSPECT_WINDOW_MS;
  const targetServiceId = serviceId !== undefined ? String(serviceId) : null;

  const matching = deploys
    .filter((deploy) => {
      if (targetServiceId !== null && deploy.serviceId !== undefined) {
        if (String(deploy.serviceId) !== targetServiceId) {
          return false;
        }
      }
      const deployedMs = new Date(deploy.deployedAt).getTime();
      return !Number.isNaN(deployedMs) && deployedMs >= windowStartMs && deployedMs <= startedMs;
    })
    .sort((a, b) => new Date(b.deployedAt).getTime() - new Date(a.deployedAt).getTime());

  if (matching.length === 0) {
    return { suspect: null, otherDeploys: [] };
  }

  return {
    suspect: matching[0],
    otherDeploys: matching.slice(1),
  };
}
