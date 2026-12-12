import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatBeforeFailureOffset,
  formatExactTime,
  formatServiceMetric,
} from '../../api/format.js';
import { LatencyChart } from '../../components/LatencyChart.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import { Tape } from '../../components/Tape.jsx';
import { REPLAY_SPEEDS, useReplayController } from './useReplayController.js';
import { milestones, incidentReport } from './incidentTools.js';
import styles from './IncidentReplay.module.css';

function describeEvent(ev, startedAtMs) {
  if (!ev) return null;
  if (ev.type === 'deploy') {
    return {
      label: `deploy ${ev.commitSha ? ev.commitSha.slice(0, 7) : ''}`.trim(),
      detail: ev.author || '',
      tone: 'neutral',
    };
  }
  if (ev.type === 'incident_opened') {
    return {
      label: 'incident opened',
      detail: ev.firstError || '',
      tone: 'down',
    };
  }
  if (ev.type === 'incident_resolved') {
    return {
      label: 'incident resolved',
      detail: '',
      tone: 'neutral',
    };
  }
  if (ev.type === 'check') {
    if (!ev.ok) {
      const isFirst = Number.isFinite(startedAtMs) && Math.abs(ev.timeMs - startedAtMs) < 1500;
      const errDetail = ev.statusCode
        ? `HTTP ${ev.statusCode}`
        : ev.errorType
          ? String(ev.errorType).replace(/_/g, ' ')
          : 'error';
      return {
        label: isFirst ? 'first failure' : 'failed check',
        detail: errDetail,
        tone: 'down',
      };
    }
    return {
      label: 'check ok',
      detail: typeof ev.latencyMs === 'number' ? `${ev.latencyMs} ms` : '',
      tone: 'neutral',
    };
  }
  return { label: ev.type, detail: '', tone: 'neutral' };
}

/**
 * Aligned flight-recorder replay deck (`Tape` + playhead scrubber + `LatencyChart`
 * sharing identical horizontal edges) paired with the 12-column suspect deploy and event log.
 *
 * @param {{
 *   replay: {
 *     incident?: { id?: string, startedAt?: string },
 *     windowStart: string, windowEnd: string,
 *     checks?: Array<Record<string, unknown>>,
 *     deploys?: Array<Record<string, unknown>>,
 *     events?: Array<Record<string, unknown>>,
 *     checksRetentionExpired?: boolean
 *   },
 *   suspectDeploy?: { id?: string, commitSha: string, message?: string, author?: string, deployedAt: string } | null,
 *   precedingDeploys?: Array<{ id?: string, commitSha: string, message?: string, author?: string, deployedAt: string }>,
 *   startedAt?: string | Date
 * }} props
 */
export function IncidentReplay({ replay, suspectDeploy = null, precedingDeploys = [], startedAt }) {
  const {
    windowStartMs,
    windowEndMs,
    sortedEvents,
    currentTimeMs,
    playing,
    speed,
    setSpeed,
    frame,
    jumpToTime,
    scrubToTime,
    togglePlay,
    stepEvent,
    handleKeyDown,
  } = useReplayController(replay);

  const [hoveredTick, setHoveredTick] = useState(null);
  const eventListRef = useRef(null);
  const activeItemRef = useRef(null);

  useEffect(() => {
    const listEl = eventListRef.current;
    const itemEl = activeItemRef.current;
    if (!listEl || !itemEl) return;

    const itemTop = itemEl.offsetTop;
    const itemBottom = itemTop + itemEl.offsetHeight;
    if (itemTop < listEl.scrollTop || itemBottom > listEl.scrollTop + listEl.clientHeight) {
      listEl.scrollTop = Math.max(
        0,
        itemTop - Math.round(listEl.clientHeight / 2) + Math.round(itemEl.offsetHeight / 2),
      );
    }
  }, [frame.activeEventIndex]);

  const spanMs = Math.max(1000, windowEndMs - windowStartMs);
  const midMs = Math.round(windowStartMs + spanMs / 2);
  const startedAtMs = startedAt
    ? new Date(startedAt).getTime()
    : replay?.incident?.startedAt
      ? new Date(replay.incident.startedAt).getTime()
      : NaN;

  // The clock ticks every 50 ms, but the log only changes at event boundaries.
  const activeIndex = frame.activeEventIndex;
  const eventRows = useMemo(
    () =>
      sortedEvents.map((ev, idx) => {
        const isActive = idx === activeIndex;
        const isPast = idx <= activeIndex;
        const desc = describeEvent(ev, startedAtMs);

        return (
          <li key={ev.id || `${ev.type}-${ev.timeMs}-${idx}`} ref={isActive ? activeItemRef : null}>
            <button
              type="button"
              className={`${styles.eventButton} ${
                !isPast ? styles.eventButtonFuture : ''
              } ${isActive ? styles.eventButtonActive : ''}`}
              aria-current={isActive ? 'step' : undefined}
              onClick={() => jumpToTime(ev.timeMs)}
            >
              <span className={styles.eventTime}>{formatExactTime(ev.timeMs)}</span>
              <span className={styles.eventText}>
                <span
                  className={`${styles.eventSummary} ${
                    desc?.tone === 'down' ? styles.eventFailure : ''
                  }`}
                >
                  {desc?.label}
                </span>
                {desc?.detail && <span className={styles.eventDetail}>{desc.detail}</span>}
              </span>
            </button>
          </li>
        );
      }),
    [activeIndex, sortedEvents, startedAtMs, jumpToTime],
  );

  function downloadReport() {
    const report = incidentReport(replay, suspectDeploy);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'blackbox-incident-' + report.incidentId + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const activeDescription = describeEvent(frame.activeEvent, startedAtMs);
  const lastCheckSummary = hoveredTick
    ? hoveredTick.ok
      ? `${hoveredTick.latencyMs} ms · ${formatExactTime(hoveredTick.at)}`
      : `${
          hoveredTick.statusCode
            ? `HTTP ${hoveredTick.statusCode}`
            : hoveredTick.errorType?.replace(/_/g, ' ') || 'failed'
        } · ${formatExactTime(hoveredTick.at)}`
    : frame.lastCheck
      ? frame.lastCheck.ok
        ? `${frame.lastCheck.latencyMs} ms`
        : frame.lastCheck.statusCode
          ? `HTTP ${frame.lastCheck.statusCode}`
          : formatServiceMetric({
              lastLatencyMs: null,
              lastErrorType: frame.lastCheck.errorType || 'failed',
            })
      : '—';

  const streakLabel =
    frame.failStreak > 0
      ? `Consecutive failures · ${frame.failStreak}`
      : frame.successStreak > 0 && frame.state !== 'healthy'
        ? `Recovery ${frame.successStreak}/2`
        : frame.state === 'unknown'
          ? 'Waiting for data'
          : 'No active failure streak';

  const ariaValueText = `${formatExactTime(currentTimeMs)} — ${frame.state}${
    activeDescription ? `, ${activeDescription.label}` : ''
  }`;

  const pinMarkers = [
    ...(replay?.deploys ?? []).map((dep) => ({
      id: `pin-dep-${dep.id || dep.deployedAt}`,
      pct: Math.min(
        100,
        Math.max(0, ((new Date(dep.deployedAt).getTime() - windowStartMs) / spanMs) * 100),
      ),
      kind: 'deploy',
    })),
    ...(Number.isFinite(startedAtMs)
      ? [
          {
            id: 'pin-failure-start',
            pct: Math.min(100, Math.max(0, ((startedAtMs - windowStartMs) / spanMs) * 100)),
            kind: 'failure',
          },
        ]
      : []),
  ];

  return (
    <section
      className={styles.replaySection}
      aria-label="Incident replay"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.milestones} role="group" aria-label="Incident milestones">
        {milestones(replay.incident, suspectDeploy).map(({ label, timeMs }) => (
          <button
            key={label}
            type="button"
            onClick={() => jumpToTime(timeMs)}
            aria-current={currentTimeMs === timeMs ? 'time' : undefined}
          >
            {label} <span className={styles.mono}>{formatExactTime(timeMs)}</span>
          </button>
        ))}
        <button
          type="button"
          className={styles.download}
          onClick={downloadReport}
          title="Save the incident summary and key events as JSON"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4" />
          </svg>
          Export JSON
        </button>
      </div>
      <div className={styles.deckPanel}>
        <div className={styles.telemetryBar}>
          <div className={styles.telemetryLeft}>
            <StatusMark state={frame.state} compact />
            <span className={styles.telemetryMeta}>{streakLabel}</span>
            {frame.latestDeploy && (
              <span className={styles.telemetryMeta}>
                Latest deploy{' '}
                <span className={styles.mono}>{frame.latestDeploy.commitSha.slice(0, 7)}</span>
              </span>
            )}
          </div>

          <div className={styles.telemetryRight}>
            <span className={styles.telemetryMeta}>
              {hoveredTick ? 'Tick: ' : 'Last: '}
              <span className={styles.mono}>{lastCheckSummary}</span>
            </span>
            <span className={styles.replayClock}>{formatExactTime(currentTimeMs)}</span>
          </div>
        </div>

        <div className={styles.trackColumn}>
          <Tape
            size="large"
            checks={replay?.checks ?? []}
            deploys={replay?.deploys ?? []}
            windowStartMs={windowStartMs}
            windowEndMs={windowEndMs}
            playheadMs={currentTimeMs}
            onSelectDeploy={(dep) => jumpToTime(new Date(dep.deployedAt).getTime())}
            onHoverTick={setHoveredTick}
          />

          <div className={styles.scrubberBlock}>
            <div className={styles.scrubberRail} aria-hidden="true">
              {pinMarkers.map((pin) => (
                <span
                  key={pin.id}
                  className={`${styles.scrubberPin} ${
                    pin.kind === 'failure' ? styles.scrubberPinFailure : styles.scrubberPinDeploy
                  }`}
                  style={{ left: `${pin.pct.toFixed(3)}%` }}
                />
              ))}
            </div>
            <input
              type="range"
              className={styles.scrubber}
              min={windowStartMs}
              max={windowEndMs}
              step={1000}
              value={Math.min(windowEndMs, Math.max(windowStartMs, Math.round(currentTimeMs)))}
              onChange={(e) => scrubToTime(Number(e.target.value))}
              aria-label="Incident replay timeline"
              aria-valuetext={ariaValueText}
            />
          </div>

          <LatencyChart
            flushX
            compact
            checks={replay?.checks ?? []}
            deploys={replay?.deploys ?? []}
            range={{ from: new Date(windowStartMs), to: new Date(windowEndMs) }}
            highlightTimeMs={currentTimeMs}
          />

          <div className={styles.axisRow} aria-hidden="true">
            <span>{formatExactTime(windowStartMs)}</span>
            <span>{formatExactTime(midMs)}</span>
            <span>{formatExactTime(windowEndMs)}</span>
          </div>
        </div>

        <div className={styles.transportRow}>
          <div className={styles.transportLeft}>
            <button
              type="button"
              className={styles.playButton}
              onClick={togglePlay}
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              aria-pressed={playing}
            >
              {playing ? (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <rect x="2" y="1.5" width="3" height="9" />
                  <rect x="7" y="1.5" width="3" height="9" />
                </svg>
              ) : (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <polygon points="2.5,1.5 10.5,6 2.5,10.5" />
                </svg>
              )}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>

            <div className={styles.stepGroup}>
              <button
                type="button"
                className={styles.stepButton}
                onClick={() => stepEvent(-1)}
                disabled={currentTimeMs <= windowStartMs}
                aria-label="Step to previous event"
              >
                ‹
              </button>
              <button
                type="button"
                className={styles.stepButton}
                onClick={() => stepEvent(1)}
                disabled={currentTimeMs >= windowEndMs}
                aria-label="Step to next event"
              >
                ›
              </button>
            </div>

            <div className={styles.speedGroup} role="group" aria-label="Replay speed">
              {REPLAY_SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`${styles.speedButton} ${speed === s ? styles.speedButtonActive : ''}`}
                  aria-pressed={speed === s}
                  onClick={() => setSpeed(s)}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>

          <p className={styles.shortcutHint}>
            <kbd>Space</kbd> Play or pause <kbd>←</kbd> <kbd>→</kbd> Step <kbd>Home</kbd>{' '}
            <kbd>End</kbd> Jump
          </p>
        </div>

        {replay?.checksRetentionExpired && (
          <p className={styles.retentionNote}>
            Check samples older than 30 days are outside local retention.
          </p>
        )}
      </div>

      <div className={styles.splitGrid}>
        <section className={`${styles.sectionBlock} ${styles.suspectCol}`}>
          <h2 className={styles.sectionTitle}>Suspect deploy</h2>
          <div className={styles.panel}>
            {suspectDeploy ? (
              <>
                <div className={styles.suspectPrimary}>
                  <div className={styles.suspectTitleRow}>
                    <button
                      type="button"
                      className={styles.shaButton}
                      onClick={() => jumpToTime(new Date(suspectDeploy.deployedAt).getTime())}
                    >
                      {suspectDeploy.commitSha.slice(0, 7)}
                    </button>
                    <span className={styles.commitMessage}>
                      {suspectDeploy.message || 'No commit message'}
                    </span>
                  </div>
                  <p className={styles.suspectMeta}>
                    {suspectDeploy.author || 'Unknown author'}
                    {startedAt
                      ? `, ${formatBeforeFailureOffset(suspectDeploy.deployedAt, startedAt)}`
                      : ''}
                    {' · '}
                    <span className={styles.mono}>{formatExactTime(suspectDeploy.deployedAt)}</span>
                  </p>
                </div>

                {precedingDeploys.length > 0 && (
                  <div className={styles.precedingBlock}>
                    <p className={styles.precedingLabel}>
                      Earlier deploys in the 30 min pre-failure window
                    </p>
                    <ul className={styles.precedingList}>
                      {precedingDeploys.map((dep) => (
                        <li key={dep.id || dep.deployedAt} className={styles.precedingItem}>
                          <button
                            type="button"
                            className={styles.shaButton}
                            onClick={() => jumpToTime(new Date(dep.deployedAt).getTime())}
                          >
                            {dep.commitSha.slice(0, 7)}
                          </button>
                          <span>{dep.message || 'Deploy'}</span>
                          <span className={styles.mono}>{formatExactTime(dep.deployedAt)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <p className={styles.emptyCopy}>
                No deploy recorded in the 30 minutes before failure.
              </p>
            )}
          </div>
        </section>

        <section className={`${styles.sectionBlock} ${styles.eventLogCol}`}>
          <h2 className={styles.sectionTitle}>Event log</h2>
          <div className={`${styles.panel} ${styles.eventPanel}`}>
            {sortedEvents.length === 0 ? (
              <p className={styles.emptyCopy}>No events recorded inside this window.</p>
            ) : (
              <ul
                ref={eventListRef}
                className={styles.eventList}
                aria-label="Incident timeline events"
              >
                {eventRows}
              </ul>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
