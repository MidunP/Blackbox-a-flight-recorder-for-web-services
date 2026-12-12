import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { clearStoredAdminKey, getStoredAdminKey, setStoredAdminKey } from '../../api/adminKey.js';
import { ApiError } from '../../api/client.js';
import {
  computeMedianLatency,
  computeUptimePercent,
  formatDuration,
  formatIncidentListDate,
} from '../../api/format.js';
import { fetchIncidents } from '../../api/incidents.js';
import {
  deleteService,
  fetchService,
  fetchServiceChecks,
  fetchServiceDeploys,
  updateService,
} from '../../api/services.js';
import { useDelayedLoading } from '../../api/useDelayedLoading.js';
import { useLiveEvents } from '../../api/useLiveEvents.js';
import { AppHeader } from '../../components/AppHeader.jsx';
import { LatencyChart } from '../../components/LatencyChart.jsx';
import { LiveBanner } from '../../components/LiveBanner.jsx';
import { ServiceForm } from '../../components/ServiceForm.jsx';
import { ListSkeleton } from '../../components/Skeleton.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import { updateHistory } from './liveHistory.js';
import styles from './ServicePage.module.css';

const RANGE_OPTIONS = [
  { key: '1h', label: '1 h', ms: 60 * 60 * 1000 },
  { key: '6h', label: '6 h', ms: 6 * 60 * 60 * 1000 },
  { key: '24h', label: '24 h', ms: 24 * 60 * 60 * 1000 },
  { key: '7d', label: '7 d', ms: 7 * 24 * 60 * 60 * 1000 },
];

export function ServicePage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [rangeKey, setRangeKey] = useState('1h');
  const [rangeAnchorMs, setRangeAnchorMs] = useState(() => Date.now());
  const [service, setService] = useState(null);
  const [checks, setChecks] = useState([]);
  const [deploys, setDeploys] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmName, setConfirmName] = useState('');
  const [deleteAdminKey, setDeleteAdminKey] = useState(() => getStoredAdminKey());
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const showSkeleton = useDelayedLoading(loading, 300);

  const rangeMs = (RANGE_OPTIONS.find((r) => r.key === rangeKey) ?? RANGE_OPTIONS[0]).ms;
  const activeRange = useMemo(() => {
    const to = new Date(rangeAnchorMs);
    const from = new Date(rangeAnchorMs - rangeMs);
    return { from, to };
  }, [rangeMs, rangeAnchorMs]);

  const loadData = useCallback(
    async (signal, { background = false } = {}) => {
      if (!background) {
        setLoading(true);
      }
      setError(null);
      try {
        const to = new Date();
        const from = new Date(to.getTime() - rangeMs);
        setRangeAnchorMs(to.getTime());

        const [svc, chk, dep, inc] = await Promise.all([
          fetchService(id, signal),
          fetchServiceChecks(id, { from, to }, signal),
          fetchServiceDeploys(id, { from, to }, signal),
          fetchIncidents({ serviceId: id, limit: 20 }, signal),
        ]);
        setService(svc);
        setChecks(chk);
        setDeploys(dep);
        setIncidents(inc);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load service');
      } finally {
        if (!background) {
          setLoading(false);
        }
      }
    },
    [id, rangeMs],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleEvent = useCallback(
    (eventName, payload) => {
      if (!payload) return;
      if (eventName === 'service.updated' && payload.service?.id === id) {
        setService(payload.service);
        return;
      }
      if (eventName === 'service.deleted' && payload.serviceId === id) {
        navigate('/');
        return;
      }
      const check =
        eventName === 'check.recorded' && payload.service?.id === id ? payload.check : null;
      const deploy =
        eventName === 'deploy.recorded' && payload.deploy?.serviceId === id ? payload.deploy : null;
      if (check || deploy) {
        if (check) setService(payload.service);
        const now = Date.now();
        setRangeAnchorMs(now);
        setChecks((prev) => updateHistory(prev, check, 'at', now - rangeMs, now));
        setDeploys((prev) => updateHistory(prev, deploy, 'deployedAt', now - rangeMs, now));
        return;
      }
      if (
        (eventName === 'incident.opened' || eventName === 'incident.resolved') &&
        payload.incident?.serviceId === id
      ) {
        setIncidents((prev) => {
          const rest = prev.filter((item) => item.id !== payload.incident.id);
          return [payload.incident, ...rest];
        });
      }
    },
    [id, navigate, rangeMs],
  );

  const connectionState = useLiveEvents({
    onEvent: handleEvent,
    onReconnect: () => void loadData(undefined, { background: true }),
  });

  async function handleSaveSettings(payload, adminKey) {
    const updated = await updateService(id, payload, adminKey);
    setService(updated);
    setDeleteAdminKey(adminKey);
  }

  async function handleDelete(event) {
    event.preventDefault();
    setDeleteError('');
    const key = deleteAdminKey.trim() || getStoredAdminKey().trim();
    if (!key) {
      setDeleteError('Enter the admin key before deleting.');
      return;
    }

    setDeleting(true);
    try {
      setStoredAdminKey(key);
      await deleteService(id, key);
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAdminKey();
        setDeleteError('Admin key was rejected. Check and retry.');
      } else {
        setDeleteError(err instanceof Error ? err.message : 'Unable to delete service.');
      }
      setDeleting(false);
    }
  }

  const uptime = computeUptimePercent(checks);
  const medianLatency = computeMedianLatency(checks);

  return (
    <>
      <AppHeader connectionState={connectionState} />

      <main className={styles.page}>
        <Link to="/" className={styles.backLink}>
          ‹ All services
        </Link>

        <LiveBanner connectionState={connectionState} />

        {showSkeleton && <ListSkeleton rows={4} />}

        {!loading && error && (
          <section className={styles.panel} role="alert">
            <p className={styles.errorText}>Couldn&apos;t load service. {error}</p>
            <button type="button" className={styles.retryButton} onClick={() => void loadData()}>
              Try again
            </button>
          </section>
        )}

        {!loading && !error && service && (
          <>
            <header className={styles.header}>
              <div className={styles.headerText}>
                <h1 className={styles.title} title={service.name}>
                  {service.name}
                </h1>
                <div className={styles.metaStrip}>
                  <span className={styles.urlText} title={service.url}>
                    {service.url}
                  </span>
                  <span className={styles.configTag}>Every {service.intervalSec} s</span>
                  <span className={styles.configTag}>Timeout {service.timeoutMs} ms</span>
                  <span className={styles.configTag}>Expect {service.expectedStatus}</span>
                </div>
              </div>
              <StatusMark state={service.state} pill />
            </header>

            <div className={styles.rangeBar} role="group" aria-label="Time range">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`${styles.rangeButton} ${rangeKey === opt.key ? styles.rangeActive : ''}`}
                  aria-pressed={rangeKey === opt.key}
                  onClick={() => setRangeKey(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <section className={styles.panel} aria-label="Service metrics and latency">
              <div className={styles.metricsRow}>
                <div>
                  <span className={styles.metricLabel}>Uptime</span>
                  <span className={`${styles.metricValue} tabular`}>{uptime ?? '—'}</span>
                </div>
                <div>
                  <span className={styles.metricLabel}>Median latency</span>
                  <span className={`${styles.metricValue} tabular`}>
                    {medianLatency !== null ? `${medianLatency} ms` : '—'}
                  </span>
                </div>
                <div>
                  <span className={styles.metricLabel}>Checks</span>
                  <span className={`${styles.metricValue} tabular`}>{checks.length}</span>
                </div>
              </div>

              <LatencyChart checks={checks} deploys={deploys} range={activeRange} />
            </section>

            <h2 className={styles.sectionHeading}>Incidents</h2>
            <section className={styles.listGroup}>
              {incidents.length === 0 ? (
                <p className={styles.emptyText}>No incidents recorded for this service.</p>
              ) : (
                incidents.map((inc) => (
                  <Link key={inc.id} to={`/incidents/${inc.id}`} className={styles.incidentRow}>
                    <span className="tabular">
                      {formatIncidentListDate(inc.startedAt)} · {inc.firstError}
                    </span>
                    <span
                      className={`${
                        inc.status === 'open' ? styles.openBadge : styles.resolvedBadge
                      } tabular`}
                    >
                      {inc.status === 'open'
                        ? 'ongoing ›'
                        : `resolved · ${formatDuration(inc.startedAt, inc.resolvedAt)} ›`}
                    </span>
                  </Link>
                ))
              )}
            </section>

            <h2 className={styles.sectionHeading}>Settings</h2>
            <section className={styles.formPanel}>
              <ServiceForm
                key={service.id}
                mode="edit"
                initialValues={service}
                submitLabel="Save changes"
                onSubmit={handleSaveSettings}
              />
            </section>

            <h2 className={styles.sectionHeading}>Delete service</h2>
            <form className={styles.deletePanel} onSubmit={handleDelete}>
              <p className={styles.deleteCopy}>
                Type <strong>{service.name}</strong> to remove this service and its check history.
              </p>
              <label htmlFor="confirm-delete-name" className="sr-only">
                Confirm service name
              </label>
              <input
                id="confirm-delete-name"
                type="text"
                className={styles.deleteInput}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={service.name}
              />
              {!getStoredAdminKey() && (
                <>
                  <label htmlFor="delete-admin-key" className="sr-only">
                    Admin key
                  </label>
                  <input
                    id="delete-admin-key"
                    type="password"
                    className={styles.deleteInput}
                    value={deleteAdminKey}
                    onChange={(e) => setDeleteAdminKey(e.target.value)}
                    placeholder="Admin key"
                  />
                </>
              )}
              {deleteError && (
                <p className={styles.errorText} role="alert">
                  {deleteError}
                </p>
              )}
              <button
                type="submit"
                className={styles.deleteButton}
                disabled={deleting || confirmName !== service.name}
              >
                {deleting ? 'Deleting…' : 'Delete service'}
              </button>
            </form>
          </>
        )}
      </main>
    </>
  );
}
