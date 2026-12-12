import { formatDuration } from '../../api/format.js';

/** Summarize current observations without counting pending checks as successes. */
export function buildSummary(services, nowMs) {
  if (services.length === 0) {
    return null;
  }

  const down = services.filter((s) => s.state === 'down');
  const failing = services.filter((s) => s.state === 'failing');
  const unknown = services.filter((s) => s.state === 'unknown');
  const total = services.length;

  if (down.length > 0) {
    const lead = down[0];
    const verb = down.length === 1 ? 'is' : 'are';
    const since = lead.failureStart ? formatDuration(lead.failureStart, nowMs) : '0 s';
    return {
      title: `${down.length} of ${total} ${total === 1 ? 'service' : 'services'} ${verb} down`,
      subtitle: `${lead.name} has been down for ${since}`,
    };
  }

  if (failing.length > 0) {
    const lead = failing[0];
    const verb = failing.length === 1 ? 'is' : 'are';
    const since = lead.failureStart ? formatDuration(lead.failureStart, nowMs) : '0 s';
    return {
      title: `${failing.length} of ${total} ${total === 1 ? 'service' : 'services'} ${verb} failing`,
      subtitle: `${lead.name} has been failing for ${since}`,
    };
  }

  if (unknown.length === total) {
    return {
      title: `Monitoring ${total} ${total === 1 ? 'service' : 'services'}`,
      subtitle: 'Waiting for first check',
    };
  }

  if (unknown.length > 0) {
    const healthy = total - unknown.length;
    return {
      title: `${healthy} of ${total} services ${healthy === 1 ? 'is' : 'are'} operational`,
      subtitle: `Waiting for first check on ${unknown.length} ${unknown.length === 1 ? 'service' : 'services'}`,
    };
  }

  return {
    title: total === 1 ? '1 service is operational' : `All ${total} services are operational`,
    subtitle: null,
  };
}
