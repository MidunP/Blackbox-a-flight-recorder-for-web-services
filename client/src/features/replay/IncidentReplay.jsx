import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatExactTime } from '../../api/format.js';
import { LatencyChart } from '../../components/LatencyChart.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import { buildSortedFrame, sortReplayEvents } from './buildFrame.js';
import styles from './IncidentReplay.module.css';

const SPEED_OPTIONS = [1, 10, 60];

const STATE_LABELS = {
  healthy: 'Healthy',
  failing: 'Failing',
  down: 'Down',
  unknown: 'Waiting for first check',
};

function describeEvent(ev) {
  if (ev.type === 'deploy') {
    return {
      title: `Deploy ${ev.commitSha.slice(0, 7)} — "${ev.message}"`,
      tag: ev.author,
      tone: styles.eventDeploy,
    };
  }
  if (ev.type === 'incident_opened') {
    return {
      title: `Incident opened (${ev.firstError})`,
      tag: 'down',
      tone: styles.eventFail,
    };
  }
  if (ev.type === 'incident_resolved') {
    return {
      title: 'Incident resolved',
      tag: 'healthy',
      tone: styles.eventOk,
    };
  }
  if (ev.ok) {
    return {
      title: `Check passed (HTTP ${ev.statusCode ?? 200})`,
      tag: `${ev.latencyMs} ms`,
      tone: styles.eventOk,
    };
  }
  return {
    title: `Check failed (${ev.errorType ?? `HTTP ${ev.statusCode ?? '?'}`})`,
    tag: ev.statusCode ? `HTTP ${ev.statusCode}` : 'failed',
    tone: styles.eventFail,
  };
}

function formatLastCheckSummary(check) {
  if (!check) return 'None yet';
  if (check.ok) return `${check.latencyMs} ms (HTTP ${check.statusCode ?? 200})`;
  return check.statusCode ? `HTTP ${check.statusCode}` : (check.errorType ?? 'failed');
}

/**
 * Interactive incident flight-recorder replay with scrubber, step/speed controls,
 * live frame telemetry readout, keyboard controls, synchronised SVG chart, and event list.
 *
 * @param {{ replay: {
 *   incident: Record<string, any>,
 *   windowStart: string,
 *   windowEnd: string,
 *   checksRetentionExpired: boolean,
 *   initialState: 'unknown' | 'healthy' | 'failing' | 'down',
 *   checks: Array<Record<string, any>>,
 *   deploys: Array<Record<string, any>>,
 *   events: Array<Record<string, any>>
 * } }} props
 */
export function IncidentReplay({ replay }) {
  const windowStartMs = new Date(replay.windowStart).getTime();
  const windowEndMs = Math.max(windowStartMs + 1000, new Date(replay.windowEnd).getTime());
  const timeSpan = windowEndMs - windowStartMs;

  const sortedEvents = useMemo(() => sortReplayEvents(replay.events ?? []), [replay.events]);

  const [currentTimeMs, setCurrentTimeMs] = useState(windowStartMs);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  const eventListRef = useRef(null);
  const eventRowRefs = useRef([]);

  useEffect(() => {
    setCurrentTimeMs(windowStartMs);
    setPlaying(false);
  }, [replay.incident.id, windowStartMs]);

  useEffect(() => {
    if (!playing) {
      return undefined;
    }
    const tickMs = 100;
    const id = setInterval(() => {
      setCurrentTimeMs((prev) => {
        const next = prev + tickMs * speed;
        if (next >= windowEndMs) {
          setPlaying(false);
          return windowEndMs;
        }
        return next;
      });
    }, tickMs);
    return () => clearInterval(id);
  }, [playing, speed, windowEndMs]);

  const frame = useMemo(
    () =>
      buildSortedFrame(sortedEvents, currentTimeMs, {
        initialState: replay.initialState,
      }),
    [sortedEvents, currentTimeMs, replay.initialState],
  );

  useEffect(() => {
    if (frame.activeEventIndex < 0) return;
    const container = eventListRef.current;
    const row = eventRowRefs.current[frame.activeEventIndex];
    if (!container || !row) return;
    const cRect = container.getBoundingClientRect();
    const rRect = row.getBoundingClientRect();
    if (rRect.top < cRect.top) {
      container.scrollTop -= cRect.top - rRect.top;
    } else if (rRect.bottom > cRect.bottom) {
      container.scrollTop += rRect.bottom - cRect.bottom;
    }
  }, [frame.activeEventIndex]);

  const togglePlay = useCallback(() => {
    setPlaying((prev) => {
      if (!prev && currentTimeMs >= windowEndMs) {
        setCurrentTimeMs(windowStartMs);
      }
      return !prev;
    });
  }, [currentTimeMs, windowEndMs, windowStartMs]);

  const stepEvent = useCallback(
    (direction) => {
      if (sortedEvents.length === 0) return;
      setPlaying(false);

      if (direction > 0) {
        const nextEv = sortedEvents.find((ev) => new Date(ev.at).getTime() > currentTimeMs);
        if (!nextEv) {
          setCurrentTimeMs(windowEndMs);
          return;
        }
        const nextMs = new Date(nextEv.at).getTime();
        setCurrentTimeMs(Math.min(windowEndMs, Math.max(windowStartMs, nextMs)));
      } else {
        let prevEv = null;
        for (let i = sortedEvents.length - 1; i >= 0; i -= 1) {
          if (new Date(sortedEvents[i].at).getTime() < currentTimeMs) {
            prevEv = sortedEvents[i];
            break;
          }
        }
        if (!prevEv) {
          setCurrentTimeMs(windowStartMs);
          return;
        }
        const prevMs = new Date(prevEv.at).getTime();
        setCurrentTimeMs(Math.min(windowEndMs, Math.max(windowStartMs, prevMs)));
      }
    },
    [sortedEvents, currentTimeMs, windowStartMs, windowEndMs],
  );

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    if (event.key === ' ') {
      if (event.target instanceof HTMLElement && event.target.tagName === 'BUTTON') {
        return;
      }
      event.preventDefault();
      togglePlay();
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepEvent(1);
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepEvent(-1);
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      setPlaying(false);
      setCurrentTimeMs(windowStartMs);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      setPlaying(false);
      setCurrentTimeMs(windowEndMs);
    }
  }

  const failureMs = new Date(replay.incident.startedAt).getTime();
  const failurePct = Math.min(100, Math.max(0, ((failureMs - windowStartMs) / timeSpan) * 100));

  return (
    <section
      className={styles.panel}
      aria-label="Incident replay"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
    >
      {replay.checksRetentionExpired && (
        <p className={styles.retentionNotice}>
          Checks older than 30 days have expired, so only deploy and incident events remain.
        </p>
      )}

      <div className={styles.controls}>
        <div className={styles.playbackGroup}>
          <button
            type="button"
            className={styles.playButton}
            onClick={togglePlay}
            aria-label={playing ? 'Pause replay' : 'Play replay'}
            aria-pressed={playing}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
              {playing ? (
                <>
                  <rect x="2.5" y="2" width="3" height="10" rx="0.8" />
                  <rect x="8.5" y="2" width="3" height="10" rx="0.8" />
                </>
              ) : (
                <path d="M3 2.2L11.8 7L3 11.8V2.2Z" />
              )}
            </svg>
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>

          <div className={styles.stepGroup} role="group" aria-label="Step events">
            <button
              type="button"
              className={styles.stepButton}
              aria-label="Previous event"
              title="Previous event (Left arrow)"
              onClick={() => stepEvent(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              className={styles.stepButton}
              aria-label="Next event"
              title="Next event (Right arrow)"
              onClick={() => stepEvent(1)}
            >
              ›
            </button>
          </div>

          <div className={styles.speedGroup} role="group" aria-label="Playback speed">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                className={`${styles.speedButton} ${speed === opt ? styles.speedActive : ''}`}
                aria-pressed={speed === opt}
                onClick={() => setSpeed(opt)}
              >
                {opt}×
              </button>
            ))}
          </div>
        </div>

        <StatusMark state={frame.state} compact pill />
      </div>

      <div className={styles.readoutStrip}>
        <div className={styles.readoutCell}>
          <span className={styles.readoutLabel}>Replay time</span>
          <span className={`${styles.readoutValue} tabular`}>{formatExactTime(currentTimeMs)}</span>
        </div>
        <div className={styles.readoutCell}>
          <span className={styles.readoutLabel}>Failure streak</span>
          <span className={`${styles.readoutValue} tabular`}>{frame.failStreak} / 3</span>
        </div>
        <div className={styles.readoutCell}>
          <span className={styles.readoutLabel}>Last check</span>
          <span className={`${styles.readoutValue} tabular`}>
            {formatLastCheckSummary(frame.lastCheck)}
          </span>
        </div>
        <div className={styles.readoutCell}>
          <span className={styles.readoutLabel}>Active deploy</span>
          <span
            className={`${styles.readoutValue} ${frame.latestDeploy ? styles.monoValue : ''}`}
            title={frame.latestDeploy?.message ?? ''}
          >
            {frame.latestDeploy ? frame.latestDeploy.commitSha.slice(0, 7) : 'None yet'}
          </span>
        </div>
      </div>

      <div className={styles.scrubberBlock}>
        <div className={styles.markerTrack} aria-hidden="false">
          {replay.deploys.map((deploy) => {
            const depMs = new Date(deploy.deployedAt).getTime();
            const pct = Math.min(100, Math.max(0, ((depMs - windowStartMs) / timeSpan) * 100));
            return (
              <button
                key={deploy.id}
                type="button"
                className={`${styles.markerButton} ${styles.deployMarker}`}
                style={{ left: `${pct}%` }}
                title={`Jump to deploy ${deploy.commitSha.slice(0, 7)} (${formatExactTime(depMs)})`}
                aria-label={`Jump to deploy ${deploy.commitSha.slice(0, 7)}`}
                onClick={() => {
                  setPlaying(false);
                  setCurrentTimeMs(depMs);
                }}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <polygon points="5,0.5 9.5,5 5,9.5 0.5,5" fill="currentColor" />
                </svg>
              </button>
            );
          })}
          <button
            type="button"
            className={`${styles.markerButton} ${styles.failureMarker}`}
            style={{ left: `${failurePct}%` }}
            title={`Jump to failure start (${formatExactTime(failureMs)})`}
            aria-label="Jump to failure start"
            onClick={() => {
              setPlaying(false);
              setCurrentTimeMs(failureMs);
            }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <circle cx="5" cy="5" r="4" fill="currentColor" />
            </svg>
          </button>
        </div>

        <input
          type="range"
          className={styles.slider}
          min={windowStartMs}
          max={windowEndMs}
          step={1000}
          value={Math.min(windowEndMs, Math.max(windowStartMs, currentTimeMs))}
          aria-label="Incident replay timeline"
          aria-valuetext={`${formatExactTime(currentTimeMs)}, ${STATE_LABELS[frame.state] ?? 'Unknown'}`}
          onChange={(e) => {
            setPlaying(false);
            setCurrentTimeMs(Number(e.target.value));
          }}
        />

        <div className={`${styles.timeAxis} tabular`}>
          <span>{formatExactTime(windowStartMs)}</span>
          <span>{formatExactTime(windowEndMs)}</span>
        </div>
      </div>

      <p className={styles.keyboardHint}>
        Space: play or pause · Left/Right: step events · Home/End: jump
      </p>

      <LatencyChart
        checks={replay.checks}
        deploys={replay.deploys}
        range={{ from: new Date(windowStartMs), to: new Date(windowEndMs) }}
        highlightTimeMs={currentTimeMs}
      />

      <ul ref={eventListRef} className={styles.eventList} aria-label="Incident timeline events">
        {sortedEvents.length === 0 ? (
          <li className={styles.retentionNotice}>No events recorded in this replay window.</li>
        ) : (
          sortedEvents.map((ev, idx) => {
            const info = describeEvent(ev);
            const active = idx === frame.activeEventIndex;
            return (
              <li key={ev.id} className={styles.eventItem}>
                <button
                  ref={(el) => {
                    eventRowRefs.current[idx] = el;
                  }}
                  type="button"
                  aria-current={active ? 'step' : undefined}
                  className={`${styles.eventRow} ${active ? styles.eventRowActive : ''}`}
                  onClick={() => {
                    setPlaying(false);
                    setCurrentTimeMs(new Date(ev.at).getTime());
                  }}
                >
                  <span className={`${styles.eventTime} tabular`}>{formatExactTime(ev.at)}</span>
                  <span className={styles.eventDesc}>{info.title}</span>
                  <span className={`${styles.eventTag} ${info.tone} tabular`}>{info.tag}</span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}
