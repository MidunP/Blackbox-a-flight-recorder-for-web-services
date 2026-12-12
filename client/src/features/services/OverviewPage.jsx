import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  formatDuration,
  formatExactTime,
  formatIncidentListDate,
  formatRelativeCheck,
  formatServiceMetric,
} from '../../api/format.js';
import { fetchIncident, fetchIncidents } from '../../api/incidents.js';
import { fetchServices } from '../../api/services.js';
import { useDelayedLoading } from '../../api/useDelayedLoading.js';
import { useLiveEvents } from '../../api/useLiveEvents.js';
import { AppHeader } from '../../components/AppHeader.jsx';
import { LiveBanner } from '../../components/LiveBanner.jsx';
import { ListSkeleton } from '../../components/Skeleton.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import { RecorderRibbon } from '../../components/RecorderRibbon.jsx';
import { Tape } from '../../components/Tape.jsx';
import {
  computeTapeLatencyScale,
  DESKTOP_WINDOW_MINUTES,
  getSharedAxisTicks,
  MOBILE_WINDOW_MINUTES,
} from '../../components/tapeMath.js';
import { buildSummary } from './buildSummary.js';
import { updateHistory } from './liveHistory.js';
import styles from './OverviewPage.module.css';

const STATE_ORDER = { down: 0, failing: 1, unknown: 2, healthy: 3 };
const HISTORY_FETCH_WINDOW_MS = DESKTOP_WINDOW_MINUTES * 60_000;

function sortServiceIds(services) {
  return [...services]
    .sort((a, b) => {
      const rank = (STATE_ORDER[a.state] ?? 9) - (STATE_ORDER[b.state] ?? 9);
      if (rank !== 0) return rank;
      return a.name.localeCompare(b.name);
    })
    .map((svc) => svc.id);
}

function useCompactTapeWindow() {
  const [compact, setCompact] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mql = window.matchMedia('(max-width: 639px)');
    const onChange = (event) => setCompact(event.matches);
    setCompact(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return compact ? MOBILE_WINDOW_MINUTES : DESKTOP_WINDOW_MINUTES;
}

export function OverviewPage() {
  const [services, setServices] = useState([]);
  const [displayOrder, setDisplayOrder] = useState([]);
  const [checksByService, setChecksByService] = useState({});
  const [deploysByService, setDeploysByService] = useState({});
  const [incidents, setIncidents] = useState([]);
  const [activeIncidentDetail, setActiveIncidentDetail] = useState(null);
  const [newTickByService, setNewTickByService] = useState({});
  const [hoveredTickByService, setHoveredTickByService] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const windowMinutes = useCompactTapeWindow();
  const pointerInsideRef = useRef(false);
  const previousStatesRef = useRef(new Map());
  const servicesRef = useRef(services);
  const activeOpenIdRef = useRef(null);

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

      const nextChecks = {};
      const nextDeploys = {};
      const nextMap = new Map();
      for (const svc of serviceList) {
        nextChecks[svc.id] = svc.recentChecks ?? [];
        nextDeploys[svc.id] = svc.recentDeploys ?? [];
        nextMap.set(svc.id, svc.state);
      }
      previousStatesRef.current = nextMap;

      const openIncident = incidentList.find((inc) => inc.status === 'open') ?? null;
      activeOpenIdRef.current = openIncident?.id ?? null;
      const openDetail = openIncident ? await fetchIncident(openIncident.id, signal) : null;

      setNowMs(Date.now());
      setServices(serviceList);
      setChecksByService(nextChecks);
      setDeploysByService(nextDeploys);
      setIncidents(incidentList);
      setActiveIncidentDetail(openDetail);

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
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to reach server');
    } finally {
      if (!background && !signal?.aborted) {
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

  const refreshActiveIncident = useCallback(async (incidentId) => {
    if (!incidentId) {
      setActiveIncidentDetail(null);
      return;
    }
    try {
      const detail = await fetchIncident(incidentId);
      setActiveIncidentDetail(detail);
    } catch {
      // Non-fatal; next reconnect or reload catches up.
    }
  }, []);

  const handleEvent = useCallback(
    (eventName, payload) => {
      if (!payload) return;

      if (eventName === 'service.created' && payload.service) {
        const created = payload.service;
        previousStatesRef.current.set(created.id, created.state);
        setServices((prev) => [...prev.filter((s) => s.id !== created.id), created]);
        setChecksByService((prev) => ({ ...prev, [created.id]: [] }));
        setDeploysByService((prev) => ({ ...prev, [created.id]: [] }));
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
          const next = prev.map((svc) => (svc.id === updated.id ? updated : svc));
          if (!pointerInsideRef.current) {
            setDisplayOrder(sortServiceIds(next));
          }
          return next;
        });
        return;
      }

      if (eventName === 'service.deleted' && payload.serviceId) {
        const removedId = payload.serviceId;
        previousStatesRef.current.delete(removedId);
        setServices((prev) => prev.filter((s) => s.id !== removedId));
        setDisplayOrder((prev) => prev.filter((id) => id !== removedId));
        setChecksByService((prev) => {
          const next = { ...prev };
          delete next[removedId];
          return next;
        });
        setDeploysByService((prev) => {
          const next = { ...prev };
          delete next[removedId];
          return next;
        });
        setIncidents((prev) => prev.filter((inc) => inc.serviceId !== removedId));
        setActiveIncidentDetail((prev) => (prev?.serviceId === removedId ? null : prev));
        return;
      }

      if (eventName === 'check.recorded' && payload.service && payload.check) {
        const updated = payload.service;
        const now = Date.now();
        setNowMs(now);
        setServices((prev) => prev.map((svc) => (svc.id === updated.id ? updated : svc)));
        setChecksByService((prev) => ({
          ...prev,
          [updated.id]: updateHistory(
            prev[updated.id] ?? [],
            payload.check,
            'at',
            now - HISTORY_FETCH_WINDOW_MS,
            now + 5000,
          ),
        }));
        setNewTickByService((prev) => ({ ...prev, [updated.id]: payload.check.id }));
        return;
      }

      if (eventName === 'deploy.recorded' && payload.deploy) {
        const dep = payload.deploy;
        const now = Date.now();
        setNowMs(now);
        setDeploysByService((prev) => ({
          ...prev,
          [dep.serviceId]: updateHistory(
            prev[dep.serviceId] ?? [],
            dep,
            'deployedAt',
            now - HISTORY_FETCH_WINDOW_MS,
            now + 5000,
          ),
        }));
        if (activeOpenIdRef.current) {
          void refreshActiveIncident(activeOpenIdRef.current);
        }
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
          const merged = [nextInc, ...filtered]
            .sort((a, b) => {
              if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
              return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
            })
            .slice(0, 10);
          const openInc = merged.find((i) => i.status === 'open') ?? null;
          activeOpenIdRef.current = openInc?.id ?? null;
          void refreshActiveIncident(openInc?.id ?? null);
          return merged;
        });
      }
    },
    [refreshActiveIncident],
  );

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

  const windowEndMs = nowMs;
  const windowStartMs = windowEndMs - windowMinutes * 60_000;
  const sharedAxisTicks = useMemo(() => getSharedAxisTicks(windowMinutes), [windowMinutes]);

  const sharedMaxLatency = useMemo(() => {
    const allChecks = Object.values(checksByService).flat();
    return computeTapeLatencyScale(allChecks);
  }, [checksByService]);

  const summary = buildSummary(orderedServices, nowMs, {
    activeIncident: activeIncidentDetail,
  });
  const [status, setStatus] = useState(null);
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const counts = { healthy: 0, failing: 0, down: 0, unknown: 0 };
  for (const service of orderedServices) counts[service.state] += 1;
  const visibleServices = orderedServices.filter(
    ({ name, url, state }) =>
      (!status || state === status) &&
      (!search || name.toLowerCase().includes(search) || url.toLowerCase().includes(search)),
  );

  return (
    <>
      <AppHeader connectionState={connectionState} />

      <main className={styles.page}>
        <LiveBanner connectionState={connectionState} />

        <div className="sr-only" aria-live="polite">
          {announcement}
        </div>

        {showSkeleton && <ListSkeleton rows={3} />}

        {!loading && error && (
          <section className={styles.emptyInline} role="alert">
            <p className={styles.emptyCopy}>
              Couldn&apos;t load services. Check that the server is running.
            </p>
            <button type="button" className={styles.primaryAction} onClick={() => void loadAll()}>
              Try again
            </button>
          </section>
        )}

        {!loading && !error && orderedServices.length === 0 && (
          <section className={styles.emptyInline}>
            <RecorderRibbon className={styles.ribbon} />
            <h1 className={styles.summaryTitle}>No services yet.</h1>
            <p className={styles.emptyCopy}>
              Add a URL to start recording response times, outages and deployments.
            </p>
            <div className={styles.emptyActions}>
              <AddServiceLink />
              <Link to="/docs" className={styles.inlineLink}>
                How Blackbox works
              </Link>
            </div>
          </section>
        )}

        {!loading && !error && orderedServices.length > 0 && (
          <>
            {summary && (
              <header className={styles.summaryHeader}>
                <span className={styles.overline} data-tone={summary.tone}>
                  System status
                </span>
                <h1 className={styles.summaryTitle}>{summary.title}</h1>
                {summary.baseSubtitle && (
                  <p className={styles.summarySubtitle}>
                    {summary.baseSubtitle}
                    {summary.suspectSha && (
                      <>
                        {' '}
                        Suspect deploy <span className="mono">{summary.suspectSha}</span>,{' '}
                        {summary.suspectWhen}.
                      </>
                    )}
                    {summary.incidentId && (
                      <>
                        {' '}
                        <Link to={`/incidents/${summary.incidentId}`} className={styles.inlineLink}>
                          Inspect incident
                        </Link>
                      </>
                    )}
                  </p>
                )}
                <div
                  role="group"
                  aria-label="Filter services by status"
                  className={styles.statusFilters}
                >
                  {Object.entries(counts).map(([state, count]) => (
                    <button
                      key={state}
                      type="button"
                      data-state={state}
                      aria-pressed={status === state}
                      onClick={() => setStatus(status === state ? null : state)}
                    >
                      <StatusMark state={state} compact />
                      <strong>{count}</strong>
                    </button>
                  ))}
                </div>
              </header>
            )}

            <div className={styles.toolbar}>
              <h2 className={styles.servicesHeading}>
                Services{' '}
                <span aria-live="polite">
                  {search || status ? visibleServices.length + ' of ' : ''}
                  {orderedServices.length}
                </span>
              </h2>
              {status && (
                <button type="button" className={styles.clear} onClick={() => setStatus(null)}>
                  All states
                </button>
              )}
              <label className={styles.search}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <circle cx="8.5" cy="8.5" r="5.9" />
                  <path d="m13 13 4 4" strokeLinecap="round" />
                </svg>
                <input
                  type="search"
                  aria-label="Filter services by name or URL"
                  placeholder="Filter services"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setQuery('');
                  }}
                />
              </label>
              <AddServiceLink />
            </div>
            <section
              aria-label="Monitored services"
              className={styles.panel}
              onMouseEnter={() => {
                pointerInsideRef.current = true;
              }}
              onMouseLeave={() => {
                pointerInsideRef.current = false;
                setDisplayOrder(sortServiceIds(servicesRef.current));
              }}
            >
              <div className={styles.axisHeader} aria-hidden="true">
                <span className={styles.axisLabelName}>Name and status</span>
                <span className={styles.axisMetricSpacer}>Last check</span>
                <div className={styles.axisTrack}>
                  {sharedAxisTicks.map((tick, idx) => (
                    <span
                      key={tick.label}
                      className={`${styles.axisTick} ${
                        idx === 0
                          ? styles.axisTickStart
                          : idx === sharedAxisTicks.length - 1
                            ? styles.axisTickEnd
                            : ''
                      }`}
                      style={
                        idx > 0 && idx < sharedAxisTicks.length - 1
                          ? { left: `${tick.xPct}%` }
                          : undefined
                      }
                    >
                      {tick.label}
                    </span>
                  ))}
                </div>
              </div>

              {visibleServices.length === 0 && (
                <div className={styles.noIncidents}>
                  No matching services.{' '}
                  <button
                    type="button"
                    className={styles.clear}
                    onClick={() => {
                      setQuery('');
                      setStatus(null);
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
              {visibleServices.map((service) => {
                const hoveredTick = hoveredTickByService[service.id] ?? null;
                const metricText = hoveredTick
                  ? hoveredTick.ok
                    ? `${formatExactTime(hoveredTick.at)} · ${hoveredTick.latencyMs} ms`
                    : `${formatExactTime(hoveredTick.at)} · ${
                        hoveredTick.errorType === 'unexpected_status'
                          ? `HTTP ${hoveredTick.statusCode ?? '?'}`
                          : (hoveredTick.errorType ?? 'fail').replace(/_/g, ' ')
                      }`
                  : formatServiceMetric(service);
                const metricIsDown = hoveredTick ? !hoveredTick.ok : Boolean(service.lastErrorType);

                return (
                  <div key={service.id} className={styles.serviceRow}>
                    <div className={styles.identityCell}>
                      <Link
                        to={`/services/${service.id}`}
                        className={styles.rowLink}
                        title={`${service.name} (${service.url})`}
                      >
                        {service.name}
                      </Link>
                      <StatusMark state={service.state} compact />
                    </div>

                    <span
                      className={`${styles.metricCell} ${metricIsDown ? styles.metricDown : ''}`}
                    >
                      <span>{metricText}</span>
                      {!hoveredTick && (
                        <small>{formatRelativeCheck(service.lastCheckedAt, nowMs)}</small>
                      )}
                    </span>

                    <div className={styles.tapeCell}>
                      <Tape
                        checks={checksByService[service.id] ?? service.recentChecks ?? []}
                        deploys={deploysByService[service.id] ?? []}
                        windowStartMs={windowStartMs}
                        windowEndMs={windowEndMs}
                        windowMinutes={windowMinutes}
                        maxLatencyMs={sharedMaxLatency}
                        newTickId={newTickByService[service.id] ?? null}
                        onHoverTick={(tick) =>
                          setHoveredTickByService((prev) =>
                            prev[service.id] === tick ? prev : { ...prev, [service.id]: tick },
                          )
                        }
                      >
                        <Link
                          to={`/services/${service.id}`}
                          className={styles.tapeLink}
                          aria-hidden="true"
                          tabIndex={-1}
                        />
                      </Tape>
                    </div>
                  </div>
                );
              })}
            </section>

            <section aria-labelledby="recent-incidents-heading">
              <h2 id="recent-incidents-heading" className={styles.sectionHeading}>
                Recent incidents
              </h2>
              <div className={styles.panel}>
                {incidents.length === 0 ? (
                  <p className={styles.noIncidents}>No incidents recorded yet.</p>
                ) : (
                  incidents.map((inc) => (
                    <Link key={inc.id} to={`/incidents/${inc.id}`} className={styles.incidentRow}>
                      <span className={styles.incidentTime}>
                        {formatIncidentListDate(inc.startedAt, nowMs)}
                      </span>
                      <span className={styles.incidentService} title={inc.serviceName ?? ''}>
                        {inc.serviceName ?? 'Deleted service'}
                      </span>
                      <span className={styles.incidentError}>{inc.firstError}</span>
                      <span
                        className={`${
                          inc.status === 'open' ? styles.incidentOpen : styles.incidentResolved
                        } tabular`}
                      >
                        {inc.status === 'open'
                          ? 'Ongoing'
                          : `Resolved · ${formatDuration(inc.startedAt, inc.resolvedAt)}`}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}

function AddServiceLink() {
  const button = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    function showPreview() {
      if (window.location.hash !== '#add-service') return;
      button.current?.scrollIntoView({ block: 'center' });
      button.current?.focus({ preventScroll: true });
      setVisible(true);
    }
    showPreview();
    window.addEventListener('hashchange', showPreview);
    return () => window.removeEventListener('hashchange', showPreview);
  }, []);

  useEffect(() => {
    if (!visible) return;
    function dismiss(event) {
      if (event.key === 'Escape') setVisible(false);
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [visible]);

  return (
    <span
      className={styles.addAnchor}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setVisible(true);
      }}
      onPointerLeave={() => setVisible(false)}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) setVisible(true);
      }}
      onBlur={() => setVisible(false)}
    >
      <Link
        id="add-service"
        ref={button}
        to="/services/new"
        className={styles.addService}
        aria-describedby="add-service-hint"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none">
          <path
            d="M9 3.5v11M3.5 9h11"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        Add service
      </Link>
      <span id="add-service-hint" role="tooltip" className={styles.addHint} hidden={!visible}>
        <strong>Step 1 · Add a service</strong>
        Give it a name and enter its health check URL.
      </span>
    </span>
  );
}
