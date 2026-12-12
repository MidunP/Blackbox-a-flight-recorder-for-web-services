/** Only auto-select a unique registration for the demo health endpoint. */
export function findDemoService(services, baseUrl) {
  const healthUrl = new URL(baseUrl.replace(/\/+$/, '') + '/health').href;
  const matches = services.filter((service) => new URL(service.url).href === healthUrl);
  if (matches.length !== 1) {
    throw new Error('Register a single demo health endpoint or specify SERVICE_ID.');
  }
  return matches[0];
}
