import { useMemo, useRef, useState } from 'react';
import { formatExactTime } from '../api/format.js';
import styles from './LatencyChart.module.css';

const WIDTH = 800;
const HEIGHT = 210;

/**
 * Hand-written interactive SVG latency chart with horizontal gridlines,
 * unit-labelled axes, check + deploy inspection (hover, click-to-pin, arrow keys),
 * failure gap markers, and optional aligned X axis (`flushX`) + `--recorder` playhead.
 *
 * @param {{
 *   checks: Array<{ id?: string, at: string | Date, ok: boolean, latencyMs: number, statusCode?: number | null, errorType?: string | null }>,
 *   deploys?: Array<{ id?: string, commitSha: string, message: string, author: string, deployedAt: string | Date }>,
 *   range?: { from: Date, to: Date },
 *   highlightTimeMs?: number | null,
 *   flushX?: boolean,
 *   compact?: boolean
 * }} props
 */
export function LatencyChart({
  checks,
  deploys = [],
  range,
  highlightTimeMs = null,
  flushX = false,
  compact = false,
}) {
  const [hoveredItem, setHoveredItem] = useState(null);
  const [pinnedItem, setPinnedItem] = useState(null);
  const svgRef = useRef(null);

  const chartHeight = compact ? 164 : HEIGHT;
  const showXAxisLabels = !(flushX && compact);
  const pad = flushX
    ? { top: 20, right: 0, bottom: showXAxisLabels ? 26 : 6, left: 0 }
    : { top: 24, right: 14, bottom: 26, left: 54 };
  const plotW = WIDTH - pad.left - pad.right;
  const plotH = chartHeight - pad.top - pad.bottom;

  const bounds = useMemo(() => {
    let first = Infinity;
    let last = -Infinity;
    let peak = null;
    for (const check of checks) {
      const time = new Date(check.at).getTime();
      first = Math.min(first, time);
      last = Math.max(last, time);
      if (check.ok) peak = Math.max(peak ?? 0, check.latencyMs);
    }
    for (const deploy of deploys) {
      const time = new Date(deploy.deployedAt).getTime();
      first = Math.min(first, time);
      last = Math.max(last, time);
    }
    return { first, last, peak };
  }, [checks, deploys]);
  const minMs =
    range?.from.getTime() ?? (Number.isFinite(bounds.first) ? bounds.first : Date.now() - 3600000);
  const maxMs = range?.to.getTime() ?? (Number.isFinite(bounds.last) ? bounds.last : Date.now());
  const timeSpan = Math.max(1000, maxMs - minMs);
  const rawMaxLatency = bounds.peak ?? 100;
  const maxY = Math.max(50, Math.ceil(rawMaxLatency / 50) * 50);
  const midY = Math.round(maxY / 2);

  const xForMs = (ms) => {
    const ratio = Math.min(1, Math.max(0, (ms - minMs) / timeSpan));
    return pad.left + ratio * plotW;
  };
  const yForLatency = (ms) => {
    const ratio = Math.min(1, Math.max(0, ms / maxY));
    return pad.top + plotH - ratio * plotH;
  };

  const baselineY = pad.top + plotH;

  const { segments, failedPoints, singlePoints, plottedPoints } = useMemo(() => {
    const segs = [];
    let activeSegment = [];
    const failed = [];
    const singles = [];
    const allPlotted = [];

    for (let i = 0; i < checks.length; i += 1) {
      const check = checks[i];
      const atMs = new Date(check.at).getTime();
      const x = Number(xForMs(atMs).toFixed(1));
      if (check.ok) {
        const y = Number(yForLatency(check.latencyMs).toFixed(1));
        activeSegment.push({ x, y });
        allPlotted.push({ idx: i, x, y, atMs, check });
      } else {
        if (activeSegment.length === 1) {
          singles.push(activeSegment[0]);
        } else if (activeSegment.length > 1) {
          segs.push(activeSegment);
        }
        activeSegment = [];
        failed.push({
          x,
          y: baselineY,
          label: check.errorType ?? `HTTP ${check.statusCode ?? '?'}`,
        });
        allPlotted.push({ idx: i, x, y: baselineY, atMs, check });
      }
    }
    if (activeSegment.length === 1) {
      singles.push(activeSegment[0]);
    } else if (activeSegment.length > 1) {
      segs.push(activeSegment);
    }

    return {
      segments: segs,
      failedPoints: failed,
      singlePoints: singles,
      plottedPoints: allPlotted,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checks, minMs, timeSpan, maxY, flushX]);

  const deployMarkers = deploys.map((deploy, idx) => ({
    idx,
    x: Number(xForMs(new Date(deploy.deployedAt).getTime()).toFixed(1)),
    deploy,
  }));

  function handlePointerMove(event) {
    if (!svgRef.current || (plottedPoints.length === 0 && deployMarkers.length === 0)) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((event.clientX - rect.left) / rect.width) * WIDTH;
    if (relX < pad.left - 8 || relX > pad.left + plotW + 8) {
      setHoveredItem(null);
      return;
    }

    let nearestDeploy = null;
    let bestDeployDist = Infinity;
    for (const marker of deployMarkers) {
      const dist = Math.abs(marker.x - relX);
      if (dist < bestDeployDist) {
        bestDeployDist = dist;
        nearestDeploy = marker.idx;
      }
    }
    if (nearestDeploy !== null && bestDeployDist <= 10) {
      setHoveredItem({ type: 'deploy', idx: nearestDeploy });
      return;
    }

    let nearest = null;
    let bestDist = Infinity;
    for (const pt of plottedPoints) {
      const dist = Math.abs(pt.x - relX);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = pt.idx;
      }
    }
    setHoveredItem(nearest !== null ? { type: 'check', idx: nearest } : null);
  }

  function handleChartClick() {
    if (!hoveredItem) {
      setPinnedItem(null);
      return;
    }
    setPinnedItem((prev) =>
      prev && prev.type === hoveredItem.type && prev.idx === hoveredItem.idx ? null : hoveredItem,
    );
  }

  function handleChartKeyDown(event) {
    if (event.key === 'Escape') {
      setPinnedItem(null);
      setHoveredItem(null);
      return;
    }
    if (plottedPoints.length === 0) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const active =
      pinnedItem?.type === 'check'
        ? pinnedItem.idx
        : hoveredItem?.type === 'check'
          ? hoveredItem.idx
          : null;
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const nextIdx =
      active === null
        ? event.key === 'ArrowRight'
          ? 0
          : plottedPoints.length - 1
        : Math.min(plottedPoints.length - 1, Math.max(0, active + step));
    setPinnedItem({ type: 'check', idx: nextIdx });
  }

  const activeItem = pinnedItem ?? hoveredItem;
  const activePoint =
    activeItem?.type === 'check'
      ? (plottedPoints.find((p) => p.idx === activeItem.idx) ?? null)
      : null;
  const activeDeploy =
    activeItem?.type === 'deploy'
      ? (deployMarkers.find((d) => d.idx === activeItem.idx) ?? null)
      : null;

  const gridTicks = [
    { value: 0, y: yForLatency(0) },
    { value: midY, y: yForLatency(midY) },
    { value: maxY, y: yForLatency(maxY) },
  ];

  const xTicks = [
    { label: formatExactTime(new Date(minMs)), x: pad.left, anchor: 'start' },
    {
      label: formatExactTime(new Date(minMs + timeSpan / 2)),
      x: pad.left + plotW / 2,
      anchor: 'middle',
    },
    { label: formatExactTime(new Date(maxMs)), x: pad.left + plotW, anchor: 'end' },
  ];

  return (
    <div className={styles.wrapper}>
      {!compact && (
        <div className={`${styles.inspectorBar} tabular`} aria-live="polite">
          {activeDeploy ? (
            <>
              <span className={styles.inspectorPrimary}>
                Deploy at {formatExactTime(activeDeploy.deploy.deployedAt)}
              </span>
              <span className={styles.inspectorRight}>
                <span className={styles.inspectorDeploy}>
                  {activeDeploy.deploy.commitSha.slice(0, 7)} · {activeDeploy.deploy.message} (
                  {activeDeploy.deploy.author})
                </span>
                {pinnedItem && (
                  <button
                    type="button"
                    className={styles.clearPin}
                    onClick={() => setPinnedItem(null)}
                  >
                    Clear
                  </button>
                )}
              </span>
            </>
          ) : activePoint ? (
            <>
              <span className={styles.inspectorPrimary}>
                {formatExactTime(activePoint.check.at)}
              </span>
              <span className={styles.inspectorRight}>
                <span className={activePoint.check.ok ? styles.inspectorOk : styles.inspectorFail}>
                  {activePoint.check.ok
                    ? `HTTP ${activePoint.check.statusCode ?? 200} · ${activePoint.check.latencyMs} ms`
                    : `Failed · ${activePoint.check.errorType ?? `HTTP ${activePoint.check.statusCode ?? '?'}`}`}
                </span>
                {pinnedItem && (
                  <button
                    type="button"
                    className={styles.clearPin}
                    onClick={() => setPinnedItem(null)}
                  >
                    Clear
                  </button>
                )}
              </span>
            </>
          ) : (
            <span>
              {checks.length > 0
                ? 'Hover or click chart to inspect individual checks and deploys'
                : 'Waiting for checks in this range'}
            </span>
          )}
        </div>
      )}

      <svg
        ref={svgRef}
        className={styles.svg}
        viewBox={`0 0 ${WIDTH} ${chartHeight}`}
        role="img"
        tabIndex={0}
        aria-label={`Latency chart showing ${checks.length} checks and ${deploys.length} deploys. Press Left or Right arrows to inspect checks.`}
        onMouseMove={handlePointerMove}
        onMouseLeave={() => setHoveredItem(null)}
        onClick={handleChartClick}
        onKeyDown={handleChartKeyDown}
      >
        {gridTicks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={pad.left}
              y1={tick.y}
              x2={pad.left + plotW}
              y2={tick.y}
              stroke="var(--separator)"
              strokeDasharray="3 4"
            />
            <text
              x={flushX ? 4 : pad.left - 8}
              y={flushX ? tick.y - 4 : tick.y + 4}
              textAnchor={flushX ? 'start' : 'end'}
              className={styles.axisLabel}
            >
              {tick.value} ms
            </text>
          </g>
        ))}

        {showXAxisLabels &&
          xTicks.map((tick, idx) => (
            <text
              key={idx}
              x={tick.x}
              y={chartHeight - 6}
              textAnchor={tick.anchor}
              className={styles.axisLabel}
            >
              {tick.label}
            </text>
          ))}

        {deploys.map((deploy, idx) => {
          const x = xForMs(new Date(deploy.deployedAt).getTime());
          const labelY = pad.top - 9;
          const anchor = x > pad.left + plotW - 70 ? 'end' : 'start';
          const textX = anchor === 'end' ? x - 6 : x + 6;
          return (
            <g key={deploy.id ?? `${deploy.commitSha}-${idx}`}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={baselineY}
                stroke="var(--text-secondary)"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <polygon
                points={`${x},${pad.top - 4} ${x + 4},${pad.top} ${x},${pad.top + 4} ${x - 4},${pad.top}`}
                fill="var(--text)"
              />
              <text x={textX} y={labelY} textAnchor={anchor} className={styles.deployLabel}>
                {deploy.commitSha.slice(0, 7)}
              </text>
            </g>
          );
        })}

        {segments.map((seg, idx) => {
          const d = seg.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`).join(' ');
          const areaD = `${d} L${seg[seg.length - 1].x} ${baselineY} L${seg[0].x} ${baselineY} Z`;
          return (
            <g key={idx}>
              <path d={areaD} fill="var(--ok)" fillOpacity="0.06" />
              <path
                d={d}
                fill="none"
                stroke="var(--ok)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {singlePoints.map((pt, idx) => (
          <circle key={idx} cx={pt.x} cy={pt.y} r="3" fill="var(--ok)" />
        ))}

        {failedPoints.map((pt, idx) => (
          <g key={idx}>
            <line
              x1={pt.x}
              y1={pad.top + 6}
              x2={pt.x}
              y2={pt.y}
              stroke="var(--down)"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
            <circle cx={pt.x} cy={pt.y} r="3.5" fill="var(--down)" />
          </g>
        ))}

        {activePoint && (
          <g>
            <line
              x1={activePoint.x}
              y1={pad.top}
              x2={activePoint.x}
              y2={baselineY}
              stroke="var(--separator-strong)"
              strokeWidth="1"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="5"
              fill={activePoint.check.ok ? 'var(--ok)' : 'var(--down)'}
              stroke="var(--surface)"
              strokeWidth="2"
            />
          </g>
        )}

        {activeDeploy && (
          <g>
            <line
              x1={activeDeploy.x}
              y1={pad.top}
              x2={activeDeploy.x}
              y2={baselineY}
              stroke="var(--text)"
              strokeWidth="1.8"
            />
            <polygon
              points={`${activeDeploy.x},${pad.top - 6} ${activeDeploy.x + 6},${pad.top} ${activeDeploy.x},${pad.top + 6} ${activeDeploy.x - 6},${pad.top}`}
              fill="var(--text)"
              stroke="var(--surface)"
              strokeWidth="1.5"
            />
          </g>
        )}

        {highlightTimeMs !== null && (
          <line
            x1={xForMs(highlightTimeMs)}
            y1={pad.top}
            x2={xForMs(highlightTimeMs)}
            y2={baselineY}
            stroke="var(--recorder)"
            strokeWidth="2"
          />
        )}
      </svg>

      {!compact && (
        <>
          <div className={styles.legend}>
            <span className={styles.legendItem}>
              <span className={styles.swatchLine} aria-hidden="true" /> Latency (ms)
            </span>
            <span className={styles.legendItem}>
              <span className={styles.swatchFail} aria-hidden="true" /> Failed check (gap)
            </span>
            <span className={styles.legendItem}>
              <span className={styles.swatchDeploy} aria-hidden="true" /> Deploy
            </span>
          </div>

          <details className={styles.dataDetails}>
            <summary className={styles.dataSummary}>
              Check and deploy data list ({checks.length} checks, {deploys.length} deploys)
            </summary>
            {checks.length === 0 && deploys.length === 0 ? (
              <p>No checks or deploys in this time range.</p>
            ) : (
              <ul className={`${styles.dataList} tabular`}>
                {deploys.map((deploy, idx) => (
                  <li key={`d-${deploy.id ?? idx}`}>
                    {formatExactTime(deploy.deployedAt)} — Deploy {deploy.commitSha.slice(0, 7)} (
                    {deploy.message}, {deploy.author})
                  </li>
                ))}
                {checks.map((check, idx) => (
                  <li key={`c-${check.id ?? idx}`}>
                    {formatExactTime(check.at)} —{' '}
                    {check.ok
                      ? `OK (${check.statusCode ?? 200}, ${check.latencyMs} ms)`
                      : `Failed (${check.errorType ?? `HTTP ${check.statusCode ?? '?'}`})`}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </div>
  );
}
