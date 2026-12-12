import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getStoredAdminKey, setStoredAdminKey } from '../../api/adminKey.js';
import {
  computeMedianLatency,
  computeUptimePercent,
  formatDuration,
  formatIncidentListDate,
  formatIntervalReadable,
  formatTimeoutReadable,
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

const RANGES = [
  { key: '1h', label: '1 h', ms: 60 * 60_000 },
  { key: '6h', label: '6 h', ms: 6 * 60 * 60_000 },
  { key: '24h', label: '24 h', ms: 24 * 60 * 60_000 },
  { key: '7d', label: '7 d', ms: 7 * 24 * 60 * 60_000 },
];

function buildStateSentence(service, openIncident) {
  if (!service) return '';
  if (service.state === 'down') {
    if (openIncident?.startedAt) {
      return `${service.name} has been down for ${formatDuration(openIncident.startedAt)}.`;
    }
    return `${service.name} is down.`;
  }
  if (service.state === 'failing') {
    return `${service.name} is failing checks. An incident opens after 3 consecutive failures.`;
  }
  if (service.state === 'healthy') {
    return `${service.name} is operational — checking every ${formatIntervalReadable(
      service.intervalSec,
    )} expecting HTTP ${service.expectedStatus} (${formatTimeoutReadable(
      service.timeoutMs,
    )} timeout).`;
  }
  return `${service.name} is waiting for its first health check.`;
}

export function ServicePage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [service, setService] = useState(null);
  const [checks, setChecks] = useState([]);
  const [deploys, setDeploys] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [rangeKey, setRangeKey] = useState('1h');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [editing, setEditing] = useState(false);
  const [savedNotice, setSavedNotice] = useState(null);
  const [deleteAdminKey, setDeleteAdminKey] = useState(() => getStoredAdminKey());
  const [confirmation, setConfirmation] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const showSkeleton = useDelayedLoading(loading);

  const activeRangeConfig = useMemo(
    () => RANGES.find((r) => r.key === rangeKey) ?? RANGES[0],
    [rangeKey],
  );

  const [windowAnchorMs, setWindowAnchorMs] = useState(() => Date.now());
  const range = useMemo(
    () => ({
      from: new Date(windowAnchorMs - activeRangeConfig.ms),
      to: new Date(windowAnchorMs),
    }),
    [windowAnchorMs, activeRangeConfig],
  );

  const pending = useRef(null);
  const loadServiceData = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    try {
      const now = Date.now();
      const win = { from: new Date(now - activeRangeConfig.ms), to: new Date(now) };
      const [svc, svcChecks, svcDeploys, svcIncidents] = await Promise.all([
        fetchService(id, signal),
        fetchServiceChecks(id, win, signal),
        fetchServiceDeploys(id, win, signal),
        fetchIncidents({ serviceId: id, limit: 25 }, signal),
      ]);
      if (signal.aborted) return;
      setWindowAnchorMs(now);
      setService(svc);
      setChecks(svcChecks);
      setDeploys(svcDeploys);
      setIncidents(svcIncidents);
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
  }, [id, activeRangeConfig]);

  useEffect(() => {
    setLoading(true);
    void loadServiceData();
    return () => pending.current?.abort();
  }, [loadServiceData]);

  const connectionState = useLiveEvents({
    onReconnect: () => void loadServiceData(),
    onEvent(name, evt) {
      if (name === 'service.deleted' && evt?.serviceId === id) {
        navigate('/');
        return;
      }
      const check = name === 'check.recorded' && evt?.check?.serviceId === id ? evt.check : null;
      const deploy =
        name === 'deploy.recorded' && evt?.deploy?.serviceId === id ? evt.deploy : null;
      const updated = name === 'service.updated' && evt?.service?.id === id;
      const incident =
        (name === 'incident.opened' || name === 'incident.resolved') &&
        evt?.incident?.serviceId === id
          ? evt.incident
          : null;
      if (!check && !deploy && !updated && !incident) return;
      // A snapshot started before this event may no longer include the latest data.
      if (pending.current || error) {
        void loadServiceData();
        return;
      }
      if (evt.service?.id === id) setService(evt.service);
      if (incident) {
        setIncidents((prev) =>
          [incident, ...prev.filter((item) => item.id !== incident.id)].slice(0, 25),
        );
      }
      if (check || deploy) {
        const now = Date.now();
        const from = now - activeRangeConfig.ms;
        setWindowAnchorMs(now);
        setChecks((prev) => updateHistory(prev, check, 'at', from, now));
        setDeploys((prev) => updateHistory(prev, deploy, 'deployedAt', from, now));
      }
    },
  });

  async function handleSaveEdit(payload, adminKey) {
    const updated = await updateService(id, payload, adminKey);
    setService(updated);
    setDeleteAdminKey(adminKey);
    setEditing(false);
    setSavedNotice('Monitoring settings saved.');
  }

  async function handleDelete(event) {
    event.preventDefault();
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      setDeleteError(null);
      return;
    }

    if (confirmation !== service.name) {
      setDeleteError('Enter the service name exactly as shown.');
      return;
    }
    const trimmedKey = deleteAdminKey.trim();
    if (!trimmedKey) {
      setDeleteError('Enter your admin key to delete this service.');
      return;
    }

    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteService(id, trimmedKey);
      setStoredAdminKey(trimmedKey);
      navigate('/');
    } catch (err) {
      setDeleteError(err.message || 'Could not delete service.');
    } finally {
      setDeleting(false);
    }
  }

  const openIncident = useMemo(
    () => incidents.find((inc) => inc.status === 'open') ?? null,
    [incidents],
  );
  const uptime = useMemo(() => computeUptimePercent(checks), [checks]);
  const median = useMemo(() => computeMedianLatency(checks), [checks]);

  return (
    <>
      <AppHeader connectionState={connectionState} />
      <main className={styles.page}>
        <Link to="/" className={styles.backLink}>
          ‹ All services
        </Link>

        <LiveBanner connectionState={connectionState} />

        {showSkeleton && <ListSkeleton rows={3} />}

        {!loading && error && (
          <section className={styles.errorBox} role="alert">
            <h1>Could not load service</h1>
            <p>{error}</p>
            <button
              type="button"
              className={styles.retryBtn}
              onClick={() => {
                setLoading(true);
                loadServiceData();
              }}
            >
              Try again
            </button>
          </section>
        )}

        {!loading && !error && service && (
          <>
            <header className={styles.header}>
              <div className={styles.headerMain}>
                <div className={styles.metaRow}>
                  <StatusMark state={service.state} />
                  <span className={styles.urlText}>{service.url}</span>
                </div>

                <h1 className={`${styles.title} displayHeading`}>{service.name}</h1>

                <p className={styles.stateSentence}>{buildStateSentence(service, openIncident)}</p>
              </div>

              <button
                type="button"
                className={`${styles.editButton} ${editing ? styles.editButtonActive : ''}`}
                aria-expanded={editing}
                onClick={() => {
                  setEditing((v) => !v);
                  setConfirmingDelete(false);
                  setConfirmation('');
                  setSavedNotice(null);
                }}
              >
                {editing ? 'Done editing' : 'Edit service'}
              </button>
            </header>

            {savedNotice && !editing && (
              <p className={styles.savedNotice} role="status">
                {savedNotice}
              </p>
            )}

            {editing && (
              <section className={styles.editDrawer} aria-label="Edit service settings">
                <ServiceForm
                  key={service.id}
                  mode="edit"
                  initialValues={service}
                  submitLabel="Save changes"
                  onCancel={() => {
                    setEditing(false);
                    setConfirmingDelete(false);
                    setConfirmation('');
                  }}
                  onSubmit={handleSaveEdit}
                />

                <div className={styles.deletePanel}>
                  <h2 className={styles.deleteHeading}>Delete service</h2>
                  <p className={styles.deleteCopy}>
                    Stops scheduled health checks and permanently removes checks, deploys, and
                    incidents for {service.name}.
                  </p>
                  <form className={styles.deleteForm} onSubmit={handleDelete} noValidate>
                    {confirmingDelete && (
                      <div className={styles.deleteInputRow}>
                        <input
                          type="text"
                          className={styles.deleteInput}
                          aria-label="Service name to confirm deletion"
                          placeholder={`Type ${service.name} to confirm`}
                          autoComplete="off"
                          value={confirmation}
                          onChange={(event) => {
                            setConfirmation(event.target.value);
                            setDeleteError(null);
                          }}
                        />
                        <input
                          type="password"
                          className={styles.deleteInput}
                          placeholder="Admin key to confirm deletion"
                          aria-label="Admin key to delete service"
                          value={deleteAdminKey}
                          onChange={(e) => {
                            setDeleteAdminKey(e.target.value);
                            setDeleteError(null);
                          }}
                        />
                        <button
                          type="button"
                          className={styles.deleteCancel}
                          onClick={() => {
                            setConfirmingDelete(false);
                            setConfirmation('');
                            setDeleteError(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                    {deleteError && (
                      <p className={styles.errorText} role="alert">
                        {deleteError}
                      </p>
                    )}
                    <div>
                      <button
                        type="submit"
                        className={`${styles.deleteBtn} ${
                          confirmingDelete ? styles.deleteBtnConfirm : ''
                        }`}
                        disabled={deleting || (confirmingDelete && confirmation !== service.name)}
                      >
                        {deleting
                          ? 'Deleting…'
                          : confirmingDelete
                            ? `Confirm delete ${service.name}`
                            : 'Delete service'}
                      </button>
                    </div>
                  </form>
                </div>
              </section>
            )}

            <section className={styles.chartPanel} aria-label="Latency history">
              <div className={styles.chartToolbar}>
                <p className={styles.metricsLine}>
                  <span>
                    Uptime <span className={styles.metricValue}>{uptime ?? '—'}</span>
                  </span>
                  <span>
                    Median latency{' '}
                    <span className={styles.metricValue}>
                      {median !== null ? `${median} ms` : '—'}
                    </span>
                  </span>
                  <span>
                    Checks <span className={styles.metricValue}>{checks.length}</span>
                  </span>
                </p>

                <div className={styles.rangeGroup} role="group" aria-label="Time range">
                  {RANGES.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      className={`${styles.rangeBtn} ${
                        rangeKey === r.key ? styles.rangeBtnActive : ''
                      }`}
                      aria-pressed={rangeKey === r.key}
                      onClick={() => setRangeKey(r.key)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <LatencyChart checks={checks} deploys={deploys} range={range} />
            </section>

            <section aria-label="Service incidents">
              <h2 className={styles.sectionTitle}>Incidents</h2>
              <div className={styles.panel}>
                {incidents.length === 0 ? (
                  <p className={styles.emptyPanel}>No incidents recorded for this service.</p>
                ) : (
                  <ul className={styles.incidentList}>
                    {incidents.map((inc) => (
                      <li key={inc.id} className={styles.incidentRow}>
                        <span className={styles.incidentDate}>
                          {formatIncidentListDate(inc.startedAt)}
                        </span>
                        <span className={styles.incidentReason}>
                          {inc.firstError || 'Health check failure'}
                        </span>
                        <span
                          className={`${styles.incidentStatus} ${
                            inc.status === 'open' ? styles.incidentOngoing : ''
                          }`}
                        >
                          {inc.status === 'open'
                            ? 'ongoing'
                            : formatDuration(inc.startedAt, inc.resolvedAt)}
                        </span>
                        <Link to={`/incidents/${inc.id}`}>Replay</Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}
