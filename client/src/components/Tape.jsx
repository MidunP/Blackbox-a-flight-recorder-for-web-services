import { useMemo, useRef, useState } from 'react';
import { formatExactTime } from '../api/format.js';
import {
  buildTapeModel,
  DESKTOP_WINDOW_MINUTES,
  getSharedAxisTicks,
  timeToPositionPct,
} from './tapeMath.js';
import styles from './Tape.module.css';

/**
 * Flight-recorder time tape strip rendering recorded checks and deploy markers
 * against a fixed chronological axis. Missing time spans stay blank.
 * Supports instant pointer hover inspection across checks without adding layout clutter.
 *
 * @param {{
 *   children?: import("react").ReactNode,
 *   checks?: Array<Record<string, any>>,
 *   deploys?: Array<Record<string, any>>,
 *   windowStartMs: number,
 *   windowEndMs: number,
 *   windowMinutes?: number,
 *   maxLatencyMs?: number,
 *   newTickId?: string | null,
 *   playheadMs?: number | null,
 *   size?: 'row' | 'large',
 *   onSelectDeploy?: (deploy: Record<string, any>) => void,
 *   onHoverTick?: (tick: Record<string, any> | null) => void
 * }} props
 */
export function Tape({
  children,
  checks = [],
  deploys = [],
  windowStartMs,
  windowEndMs,
  windowMinutes = DESKTOP_WINDOW_MINUTES,
  maxLatencyMs,
  newTickId = null,
  playheadMs = null,
  size = 'row',
  onSelectDeploy,
  onHoverTick,
}) {
  const trackRef = useRef(null);
  const [hoveredTickId, setHoveredTickId] = useState(null);

  const model = useMemo(
    () =>
      buildTapeModel({
        checks,
        deploys,
        windowStartMs,
        windowEndMs,
        maxLatencyMs,
        windowMinutes,
      }),
    [checks, deploys, windowStartMs, windowEndMs, maxLatencyMs, windowMinutes],
  );

  const guides = getSharedAxisTicks(windowMinutes).slice(1, -1);
  const playheadPct =
    playheadMs !== null ? timeToPositionPct(playheadMs, windowStartMs, windowEndMs) : null;

  const hoveredTick = hoveredTickId
    ? (model.ticks.find((t) => t.id === hoveredTickId) ?? null)
    : null;

  function handlePointerMove(event) {
    if (!trackRef.current || model.ticks.length === 0) return;
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relPct = ((event.clientX - rect.left) / rect.width) * 100;
    let nearest = null;
    let bestDist = Infinity;
    for (const tick of model.ticks) {
      const dist = Math.abs(tick.xPct - relPct);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = tick;
      }
    }
    const chosen = nearest && bestDist <= 6 ? nearest : null;
    setHoveredTickId(chosen?.id ?? null);
    onHoverTick?.(chosen);
  }

  function handlePointerLeave() {
    setHoveredTickId(null);
    onHoverTick?.(null);
  }

  return (
    <div className={styles.wrapper}>
      <span className="sr-only">{model.ariaSummary}</span>
      <div
        ref={trackRef}
        className={`${styles.track} ${size === 'large' ? styles.trackLarge : ''}`}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
      >
        {children}
        {guides.map((guide) => (
          <span
            key={guide.label}
            className={styles.guide}
            style={{ left: `${guide.xPct}%` }}
            aria-hidden="true"
          />
        ))}

        {hoveredTick && (
          <span
            className={styles.hoverLine}
            style={{ left: `clamp(2px, ${hoveredTick.xPct}%, calc(100% - 2px))` }}
            aria-hidden="true"
          />
        )}

        {model.ticks.map((tick) => {
          const tip = tick.ok
            ? `${formatExactTime(tick.at)} · ${tick.latencyMs} ms (HTTP ${tick.statusCode ?? 200})`
            : `${formatExactTime(tick.at)} · Failed (${tick.errorType ?? `HTTP ${tick.statusCode ?? '?'}`})`;
          const clampedLeft = `clamp(2px, ${tick.xPct}%, calc(100% - 2px))`;
          return (
            <span
              key={tick.id}
              className={`${styles.tick} ${tick.ok ? styles.tickOk : styles.tickDown} ${
                hoveredTickId === tick.id ? styles.tickHovered : ''
              } ${newTickId && tick.id === newTickId ? styles.tickNew : ''}`}
              style={{ left: clampedLeft, height: `${Math.round(tick.heightRatio * 100)}%` }}
              title={tip}
            />
          );
        })}

        {model.deployMarkers.map((dep) => {
          const clampedLeft = `clamp(6px, ${dep.xPct}%, calc(100% - 6px))`;
          const tipPosClass =
            dep.xPct < 12 ? styles.deployTipLeft : dep.xPct > 88 ? styles.deployTipRight : '';
          return (
            <button
              key={dep.id}
              type="button"
              className={styles.deployButton}
              style={{ left: clampedLeft }}
              aria-label={`Deploy ${dep.shortSha}: ${dep.message} (${dep.author}) at ${formatExactTime(dep.deployedAt)}`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onSelectDeploy?.(dep);
              }}
            >
              <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
                <polygon
                  points="5.5,0.8 10.2,5.5 5.5,10.2 0.8,5.5"
                  fill="currentColor"
                  stroke="var(--surface)"
                  strokeWidth="1.2"
                />
              </svg>
              <span className={`${styles.deployTip} ${tipPosClass}`} aria-hidden="true">
                {dep.shortSha}
              </span>
            </button>
          );
        })}

        {playheadPct !== null && (
          <span
            className={styles.playhead}
            style={{ left: `clamp(1px, ${playheadPct}%, calc(100% - 1px))` }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}
