import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildSortedFrame, sortReplayEvents } from './buildFrame.js';

export const REPLAY_SPEEDS = [1, 10, 60];

/**
 * Manages incident replay clock, keyboard stepping, speed selection,
 * and deterministic frame reconstruction across checks, deploys, and incident transitions.
 *
 * @param {{
 *   incident?: { id?: string, startedAt?: string },
 *   window?: { from: string, to: string },
 *   initialState?: string,
 *   checks?: Array<{ id?: string, at: string, ok: boolean, latencyMs?: number, statusCode?: number | null, errorType?: string | null }>,
 *   deploys?: Array<{ id?: string, commitSha: string, deployedAt: string }>,
 *   events?: Array<Record<string, unknown>>
 * } | null} replay
 */
export function useReplayController(replay) {
  const sortedEvents = useMemo(
    () =>
      sortReplayEvents(replay?.events ?? []).map((ev) => ({
        ...ev,
        timeMs: new Date(ev.at).getTime(),
      })),
    [replay?.events],
  );

  const { windowStartMs, windowEndMs } = useMemo(() => {
    const fallbackTimes = [
      ...(replay?.checks ?? []).map((c) => new Date(c.at).getTime()),
      ...(replay?.deploys ?? []).map((d) => new Date(d.deployedAt).getTime()),
      ...sortedEvents.map((e) => e.timeMs),
    ].filter((t) => Number.isFinite(t));

    const start = replay?.window?.from
      ? new Date(replay.window.from).getTime()
      : fallbackTimes.length > 0
        ? Math.min(...fallbackTimes)
        : Date.now() - 30 * 60_000;

    const end = replay?.window?.to
      ? new Date(replay.window.to).getTime()
      : fallbackTimes.length > 0
        ? Math.max(...fallbackTimes)
        : Date.now();

    return {
      windowStartMs: start,
      windowEndMs: Math.max(start + 1000, end),
    };
  }, [replay?.window?.from, replay?.window?.to, replay?.checks, replay?.deploys, sortedEvents]);

  const incidentId = replay?.incident?.id ?? null;
  const initializedIdRef = useRef(null);

  const [currentTimeMs, setCurrentTimeMs] = useState(windowStartMs);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    if (!incidentId) return;
    if (initializedIdRef.current !== incidentId) {
      initializedIdRef.current = incidentId;
      setCurrentTimeMs(windowStartMs);
      setPlaying(false);
    }
  }, [incidentId, windowStartMs]);

  useEffect(() => {
    if (!playing) return undefined;
    let lastTickMs = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.max(16, now - lastTickMs);
      lastTickMs = now;
      setCurrentTimeMs((prev) => {
        const next = prev + dt * speed;
        if (next >= windowEndMs) {
          setPlaying(false);
          return windowEndMs;
        }
        return next;
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [playing, speed, windowEndMs]);

  const frame = useMemo(
    () =>
      buildSortedFrame(sortedEvents, currentTimeMs, {
        initialState: replay?.initialState || 'unknown',
      }),
    [sortedEvents, currentTimeMs, replay?.initialState],
  );

  const jumpToTime = useCallback(
    (ms) => {
      setPlaying(false);
      setCurrentTimeMs(Math.min(windowEndMs, Math.max(windowStartMs, ms)));
    },
    [windowStartMs, windowEndMs],
  );

  const scrubToTime = useCallback(
    (ms) => {
      setPlaying(false);
      setCurrentTimeMs(Math.min(windowEndMs, Math.max(windowStartMs, ms)));
    },
    [windowStartMs, windowEndMs],
  );

  const togglePlay = useCallback(() => {
    setPlaying((wasPlaying) => {
      if (!wasPlaying && currentTimeMs >= windowEndMs) {
        setCurrentTimeMs(windowStartMs);
      }
      return !wasPlaying;
    });
  }, [currentTimeMs, windowStartMs, windowEndMs]);

  const stepEvent = useCallback(
    (direction) => {
      setPlaying(false);
      if (sortedEvents.length === 0) return;

      if (direction > 0) {
        const nextEvent = sortedEvents.find((ev) => ev.timeMs > currentTimeMs);
        setCurrentTimeMs(nextEvent ? nextEvent.timeMs : windowEndMs);
      } else {
        let prevEvent = null;
        for (let i = sortedEvents.length - 1; i >= 0; i -= 1) {
          if (sortedEvents[i].timeMs < currentTimeMs) {
            prevEvent = sortedEvents[i];
            break;
          }
        }
        setCurrentTimeMs(prevEvent ? prevEvent.timeMs : windowStartMs);
      }
    },
    [sortedEvents, currentTimeMs, windowStartMs, windowEndMs],
  );

  const handleKeyDown = useCallback(
    (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName;

      if (event.key === ' ') {
        if (tag === 'BUTTON' || tag === 'A') return;
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepEvent(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepEvent(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        jumpToTime(windowStartMs);
      } else if (event.key === 'End') {
        event.preventDefault();
        jumpToTime(windowEndMs);
      }
    },
    [togglePlay, stepEvent, jumpToTime, windowStartMs, windowEndMs],
  );

  return {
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
  };
}
