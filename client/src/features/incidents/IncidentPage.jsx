import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatBeforeFailureOffset, formatDuration, formatExactTime } from '../../api/format.js';
import { fetchIncident, fetchIncidentReplay } from '../../api/incidents.js';
import { useDelayedLoading } from '../../api/useDelayedLoading.js';
import { useLiveEvents } from '../../api/useLiveEvents.js';
import { AppHeader } from '../../components/AppHeader.jsx';
import { LiveBanner } from '../../components/LiveBanner.jsx';
import { ListSkeleton } from '../../components/Skeleton.jsx';
import { IncidentReplay } from '../replay/IncidentReplay.jsx';
import styles from './IncidentPage.module.css';

export function IncidentPage() {
  const { id } = useParams();
  const [incident, setIncident] = useState(null);
  const [replay, setReplay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const showSkeleton = useDelayedLoading(loading, 300);

  const loadIncident = useCallback(
    async (signal, { background = false } = {}) => {
      if (!background) {
        setLoading(true);
      }
      setError(null);
      try {
        const [incData, replayData] = await Promise.all([
          fetchIncident(id, signal),
          fetchIncidentReplay(id, signal),
        ]);
        setIncident(incData);
        setReplay(replayData);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load incident');
      } finally {
        if (!background) {
          setLoading(false);
        }
      }
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadIncident(controller.signal);
    return () => controller.abort();
  }, [loadIncident]);

  useEffect(() => {
    if (incident?.status !== 'open') {
      return undefined;
    }
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [incident?.status]);

  const handleEvent = useCallback(
    (eventName, payload) => {
      if (!payload) return;
      if (eventName === 'incident.resolved' && payload.incident?.id === id) {
        void loadIncident(undefined, { background: true });
      } else if (
        eventName === 'deploy.recorded' &&
        incident &&
        payload.deploy?.serviceId === incident.serviceId
      ) {
        void loadIncident(undefined, { background: true });
      }
    },
    [id, incident, loadIncident],
  );

  const connectionState = useLiveEvents({
    onEvent: handleEvent,
    onReconnect: () => void loadIncident(undefined, { background: true }),
  });

  const backTarget = incident?.service ? `/services/${incident.service.id}` : '/';
  const backLabel = incident?.serviceName ? `‹ ${incident.serviceName}` : '‹ All services';

  return (
    <>
      <AppHeader connectionState={connectionState} />

      <main className={styles.page}>
        <Link to={backTarget} className={styles.backLink}>
          {backLabel}
        </Link>

        <LiveBanner connectionState={connectionState} />

        {showSkeleton && <ListSkeleton rows={2} />}

        {!loading && error && (
          <section className={styles.panel} style={{ padding: '16px' }} role="alert">
            <p className={styles.errorText}>Couldn&apos;t load incident. {error}</p>
            <button
              type="button"
              className={styles.retryButton}
              onClick={() => void loadIncident()}
            >
              Try again
            </button>
          </section>
        )}

        {!loading && !error && incident && (
          <>
            <header
              className={`${styles.header} ${incident.status === 'resolved' ? styles.headerResolved : ''}`}
            >
              <h1 className={`${styles.summaryTitle} tabular`}>
                {incident.status === 'open'
                  ? `Down for ${formatDuration(incident.startedAt, nowMs)}`
                  : `Was down for ${formatDuration(incident.startedAt, incident.resolvedAt)}`}
              </h1>
              <p className={`${styles.metaLine} tabular`}>
                Started {formatExactTime(incident.startedAt)} · detected{' '}
                {formatExactTime(incident.detectedAt)}
                {incident.resolvedAt
                  ? ` · resolved ${formatExactTime(incident.resolvedAt)}`
                  : ''} · {incident.firstError}
              </p>
            </header>

            <section aria-labelledby="suspect-deploy-heading">
              <div className={styles.sectionHeader}>
                <h2 id="suspect-deploy-heading" className={styles.sectionHeading}>
                  Suspect deploy
                </h2>
                {incident.suspectDeploy && (
                  <span className={`${styles.offsetLabel} tabular`}>
                    {formatBeforeFailureOffset(
                      incident.suspectDeploy.deployedAt,
                      incident.startedAt,
                    )}
                  </span>
                )}
              </div>

              <div className={styles.panel}>
                {!incident.suspectDeploy ? (
                  <p className={styles.emptyText}>
                    No deploys recorded in the 30 minutes before this failure.
                  </p>
                ) : (
                  <>
                    <div className={styles.deployRow}>
                      <div className={styles.deployMain}>
                        <span className={styles.sha}>
                          {incident.suspectDeploy.commitSha.slice(0, 7)}
                        </span>
                        <span>&ldquo;{incident.suspectDeploy.message}&rdquo;</span>
                      </div>
                      <span className={`${styles.deployMeta} tabular`}>
                        {incident.suspectDeploy.author} ·{' '}
                        {formatExactTime(incident.suspectDeploy.deployedAt)}
                      </span>
                    </div>

                    {incident.precedingDeploys?.map((dep) => (
                      <div key={dep.id} className={styles.deployRow}>
                        <div className={styles.deployMain}>
                          <span className={styles.sha}>{dep.commitSha.slice(0, 7)}</span>
                          <span>&ldquo;{dep.message}&rdquo;</span>
                        </div>
                        <span className={`${styles.deployMeta} tabular`}>
                          {dep.author} ·{' '}
                          {formatBeforeFailureOffset(dep.deployedAt, incident.startedAt)}
                        </span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </section>

            {replay && (
              <section aria-labelledby="replay-heading">
                <div className={styles.sectionHeader}>
                  <h2 id="replay-heading" className={styles.sectionHeading}>
                    Replay
                  </h2>
                </div>
                <IncidentReplay replay={replay} />
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}
