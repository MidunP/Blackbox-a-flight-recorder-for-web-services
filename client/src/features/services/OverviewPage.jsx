import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  formatDuration,
  formatIncidentListDate,
  formatRelativeCheck,
  formatServiceMetric,
} from '../../api/format.js';
import { fetchIncidents } from '../../api/incidents.js';
import { fetchServices } from '../../api/services.js';
import { useDelayedLoading } from '../../api/useDelayedLoading.js';
import { useLiveEvents } from '../../api/useLiveEvents.js';
import { LiveBanner } from '../../components/LiveBanner.jsx';
import { ListSkeleton } from '../../components/Skeleton.jsx';
import { Sparkline } from '../../components/Sparkline.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import styles from './OverviewPage.module.css';

const STATE_ORDER = { down: 0, failing: 1, unknown: 2, healthy: 3 };

function sortServiceIds(services) {
  return [...services]
    .sort((a, b) => {
      const rank = (STATE_ORDER[a.state] ?? 9) - (STATE_ORDER[b.state] ?? 9);
      if (rank !== 0) return rank;
      return a.name.localeCompare(b.name);
    })
    .map((svc) => svc.id);
}

function buildSummary(services, nowMs) {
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

  return {
    title: total === 1 ? '1 service is operational' : `All ${total} services are operational`,
    subtitle: null,
  };
}

export function OverviewPage() {
  const [services, setServices] = useState([]);
  const [displayOrder, setDisplayOrder] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const pointerInsideRef = useRef(false);
  const previousStatesRef = useRef(new Map());
  const servicesRef = useRef(services);

  useEffect(() => {
    servicesRef.current = services;
  }, [services]);

  const showSkeleton = useDelayedLoading(loading, 300);

  const loadAll = useCallback(async (signal, { background = false } = {}) => {
    if (!background) {
      setLoading(true);
    }
    setError(null);
    try {
      const [serviceList, incidentList] = await Promise.all([
        fetchServices(signal),
        fetchIncidents({ limit: 10 }, signal),
      ]);
      const nextMap = new Map();
      for (const svc of serviceList) {
        nextMap.set(svc.id, svc.state);
      }
      previousStatesRef.current = nextMap;
      setServices(serviceList);
      if (!pointerInsideRef.current) {
        setDisplayOrder(sortServiceIds(serviceList));
      } else {
        setDisplayOrder((prev) => {
          const idSet = new Set(serviceList.map((s) => s.id));
          const kept = prev.filter((id) => idSet.has(id));
          const missing = serviceList.map((s) => s.id).filter((id) => !kept.includes(id));
          return [...kept, ...missing];
        });
      }
      setIncidents(incidentList);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to reach server');
    } finally {
      if (!background) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const handleEvent = useCallback((eventName, payload) => {
    if (!payload) return;

    if (eventName === 'service.created' && payload.service) {
      const created = { ...payload.service, recentChecks: [] };
      previousStatesRef.current.set(created.id, created.state);
      setServices((prev) => [...prev.filter((s) => s.id !== created.id), created]);
      setDisplayOrder((prev) =>
        pointerInsideRef.current
          ? [...prev, created.id]
          : sortServiceIds([...servicesRef.current, created]),
      );
      return;
    }

    if (eventName === 'service.updated' && payload.service) {
      const updated = payload.service;
      const prevState = previousStatesRef.current.get(updated.id);
      if (prevState && prevState !== updated.state) {
        const label =
          updated.state === 'healthy'
            ? 'Healthy'
            : updated.state === 'failing'
              ? 'Failing'
              : updated.state === 'down'
                ? 'Down'
                : 'Waiting for first check';
        setAnnouncement(`${updated.name} is now ${label}`);
      }
      previousStatesRef.current.set(updated.id, updated.state);

      setServices((prev) => {
        const next = prev.map((svc) =>
          svc.id === updated.id ? { ...updated, recentChecks: svc.recentChecks ?? [] } : svc,
        );
        if (!pointerInsideRef.current) {
          setDisplayOrder(sortServiceIds(next));
        }
        return next;
      });
      return;
    }

    if (eventName === 'service.deleted' && payload.serviceId) {
      previousStatesRef.current.delete(payload.serviceId);
      setServices((prev) => prev.filter((s) => s.id !== payload.serviceId));
      setDisplayOrder((prev) => prev.filter((id) => id !== payload.serviceId));
      setIncidents((prev) => prev.filter((inc) => inc.serviceId !== payload.serviceId));
      return;
    }

    if (eventName === 'check.recorded' && payload.service && payload.check) {
      const updated = payload.service;
      setServices((prev) =>
        prev.map((svc) => {
          if (svc.id !== updated.id) return svc;
          const nextChecks = [...(svc.recentChecks ?? []), payload.check].slice(-20);
          return { ...updated, recentChecks: nextChecks };
        }),
      );
      return;
    }

    if (
      (eventName === 'incident.opened' || eventName === 'incident.resolved') &&
      payload.incident
    ) {
      const nextInc = {
        ...payload.incident,
        serviceName: payload.service?.name ?? payload.incident.serviceName,
      };
      setIncidents((prev) => {
        const filtered = prev.filter((i) => i.id !== nextInc.id);
        return [nextInc, ...filtered]
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
            return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
          })
          .slice(0, 10);
      });
    }
  }, []);

  const handleReconnect = useCallback(() => {
    void loadAll(undefined, { background: true });
  }, [loadAll]);

  const connectionState = useLiveEvents({
    onEvent: handleEvent,
    onReconnect: handleReconnect,
  });

  const orderedServices = useMemo(() => {
    const byId = new Map(services.map((s) => [s.id, s]));
    const ordered = [];
    for (const id of displayOrder) {
      const svc = byId.get(id);
      if (svc) {
        ordered.push(svc);
        byId.delete(id);
      }
    }
    for (const svc of byId.values()) {
      ordered.push(svc);
    }
    return ordered;
  }, [services, displayOrder]);

  const summary = buildSummary(orderedServices, nowMs);
  const showTopAddButton = !loading && !error && orderedServices.length > 0;

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <Link to="/" className={styles.brand}>
          Blackbox
        </Link>
        {showTopAddButton && (
          <Link to="/services/new" className={styles.primaryAction}>
            Add service
          </Link>
        )}
      </header>

      <LiveBanner connectionState={connectionState} />

      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      {showSkeleton && <ListSkeleton rows={3} />}

      {!loading && error && (
        <section className={styles.errorState} role="alert">
          <p className={styles.stateMessage}>
            Couldn&apos;t load services. Check that the server is running.
          </p>
          <button type="button" className={styles.primaryAction} onClick={() => void loadAll()}>
            Try again
          </button>
        </section>
      )}

      {!loading && !error && orderedServices.length === 0 && (
        <section className={styles.emptyState}>
          <p className={styles.stateMessage}>No services yet. Add a URL to start recording.</p>
          <Link to="/services/new" className={styles.primaryAction}>
            Add service
          </Link>
        </section>
      )}

      {!loading && !error && orderedServices.length > 0 && (
        <>
          {summary && (
            <section className={styles.summaryBlock}>
              <h1 className={styles.summaryTitle}>{summary.title}</h1>
              {summary.subtitle && <p className={styles.summarySubtitle}>{summary.subtitle}</p>}
            </section>
          )}

          <section
            aria-label="Monitored services"
            className={styles.surfaceGroup}
            onMouseEnter={() => {
              pointerInsideRef.current = true;
            }}
            onMouseLeave={() => {
              pointerInsideRef.current = false;
              setDisplayOrder(sortServiceIds(servicesRef.current));
            }}
          >
            {orderedServices.map((service) => (
              <Link key={service.id} to={`/services/${service.id}`} className={styles.serviceRow}>
                <span className={styles.statusCell}>
                  <StatusMark state={service.state} compact />
                </span>
                <span className={styles.serviceIdentity}>
                  <span className={styles.serviceName} title={`${service.name} (${service.url})`}>
                    {service.name}
                  </span>
                </span>
                <span className={styles.sparkCell}>
                  <Sparkline checks={service.recentChecks} />
                </span>
                <span className={`${styles.serviceMetric} tabular`}>
                  {formatServiceMetric(service)}
                </span>
                <span className={`${styles.serviceChecked} tabular`}>
                  {formatRelativeCheck(service.lastCheckedAt, nowMs)}
                </span>
              </Link>
            ))}
          </section>

          <section aria-labelledby="recent-incidents-heading">
            <h2 id="recent-incidents-heading" className={styles.sectionHeading}>
              Recent incidents
            </h2>
            <div className={styles.surfaceGroup}>
              {incidents.length === 0 ? (
                <p className={styles.noIncidents}>No incidents recorded yet.</p>
              ) : (
                incidents.map((inc) => (
                  <Link key={inc.id} to={`/incidents/${inc.id}`} className={styles.incidentRow}>
                    <span className={`${styles.incidentTime} tabular`}>
                      {formatIncidentListDate(inc.startedAt, nowMs)}
                    </span>
                    <span className={styles.incidentService} title={inc.serviceName ?? ''}>
                      {inc.serviceName ?? 'Deleted service'}
                    </span>
                    <span
                      className={`${
                        inc.status === 'open'
                          ? styles.incidentStatusOpen
                          : styles.incidentStatusResolved
                      } tabular`}
                    >
                      {inc.status === 'open'
                        ? 'ongoing'
                        : `resolved · ${formatDuration(inc.startedAt, inc.resolvedAt)}`}
                    </span>
                  </Link>
                ))
              )}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
