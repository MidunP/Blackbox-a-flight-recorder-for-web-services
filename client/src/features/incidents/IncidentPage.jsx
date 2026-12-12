import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatDuration, formatExactTime } from '../../api/format.js';
import { fetchIncident, fetchIncidentReplay } from '../../api/incidents.js';
import { useDelayedLoading } from '../../api/useDelayedLoading.js';
import { useLiveEvents } from '../../api/useLiveEvents.js';
import { AppHeader } from '../../components/AppHeader.jsx';
import { LiveBanner } from '../../components/LiveBanner.jsx';
import { ListSkeleton } from '../../components/Skeleton.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import { IncidentReplay } from '../replay/IncidentReplay.jsx';
import styles from './IncidentPage.module.css';

export function IncidentPage() {
  const { id } = useParams();
  const [incident, setIncident] = useState(null);
  const [replay, setReplay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const showSkeleton = useDelayedLoading(loading);

  const pending = useRef(null);
  const loadData = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    try {
      const [incData, rplData] = await Promise.all([
        fetchIncident(id, signal),
        fetchIncidentReplay(id, signal),
      ]);
      if (signal.aborted) return;
      setIncident(incData);
      setReplay(rplData);
      setError(null);
    } catch (err) {
      if (!signal.aborted && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (!signal.aborted) setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    void loadData();
    return () => pending.current?.abort();
  }, [loadData]);

  useEffect(() => {
    if (!incident || incident.status !== 'open') return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [incident]);

  const connectionState = useLiveEvents({
    onEvent(name, payload) {
      if (
        (name === 'incident.resolved' && payload?.incident?.id === id) ||
        (name === 'deploy.recorded' &&
          incident &&
          payload?.deploy?.serviceId === incident.serviceId) ||
        (name === 'check.recorded' &&
          incident?.status === 'open' &&
          payload?.check?.serviceId === incident.serviceId)
      ) {
        void loadData();
      }
    },
    onReconnect: () => void loadData(),
  });

  const serviceName = incident?.serviceName || incident?.service?.name || null;
  const backTarget = incident?.serviceId ? `/services/${incident.serviceId}` : '/';
  const backLabel = serviceName ? `‹ ${serviceName}` : '‹ All services';

  const endBoundary = incident?.resolvedAt ?? nowMs;
  const durationText = incident ? formatDuration(incident.startedAt, endBoundary) : '';

  return (
    <>
      <AppHeader connectionState={connectionState} />
      <main className={styles.page}>
        <Link to={backTarget} className={styles.backLink}>
          {backLabel}
        </Link>

        <LiveBanner connectionState={connectionState} />

        {showSkeleton && <ListSkeleton rows={3} />}

        {!loading && error && (
          <section className={styles.errorBox} role="alert">
            <h1 className={styles.errorTitle}>Could not load incident replay</h1>
            <p className={styles.errorText}>{error}</p>
            <button
              type="button"
              className={styles.retryBtn}
              onClick={() => {
                setLoading(true);
                loadData();
              }}
            >
              Try again
            </button>
          </section>
        )}

        {!loading && !error && incident && replay && (
          <>
            <header className={styles.header}>
              <div className={styles.statusLine}>
                <StatusMark
                  state={incident.status === 'resolved' ? 'healthy' : 'down'}
                  showWord={false}
                />
                <span>
                  {incident.status === 'resolved' ? 'Incident resolved' : 'Ongoing incident'}
                </span>
              </div>

              <h1 className={`${styles.headline} displayHeading tabular`}>
                {incident.status === 'resolved' ? 'Was down for' : 'Down for'} {durationText}
              </h1>

              <p className={styles.metaLine}>
                Started <span className={styles.mono}>{formatExactTime(incident.startedAt)}</span>,
                detected <span className={styles.mono}>{formatExactTime(incident.detectedAt)}</span>
                {incident.resolvedAt ? (
                  <>
                    , resolved{' '}
                    <span className={styles.mono}>{formatExactTime(incident.resolvedAt)}</span>
                  </>
                ) : null}
                {incident.firstError ? (
                  <>
                    , <span className={styles.mono}>{incident.firstError}</span>
                  </>
                ) : null}
              </p>
            </header>

            <IncidentReplay
              replay={replay}
              suspectDeploy={incident.suspectDeploy}
              precedingDeploys={incident.precedingDeploys ?? []}
              startedAt={incident.startedAt}
            />
          </>
        )}
      </main>
    </>
  );
}
