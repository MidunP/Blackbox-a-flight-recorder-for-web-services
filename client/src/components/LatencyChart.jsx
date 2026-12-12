import { formatExactTime } from '../api/format.js';
import styles from './LatencyChart.module.css';

const WIDTH = 800;
const HEIGHT = 220;
const PAD = { top: 24, right: 16, bottom: 28, left: 56 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;

/**
 * Hand-written SVG latency chart with gridlines, unit-labelled axes,
 * gap markers on failed checks, deploy markers, and a screen-reader data list.
 *
 * @param {{
 *   checks: Array<{ id?: string, at: string | Date, ok: boolean, latencyMs: number, statusCode?: number | null, errorType?: string | null }>,
 *   deploys?: Array<{ id?: string, commitSha: string, message: string, author: string, deployedAt: string | Date }>,
 *   range?: { from: Date, to: Date },
 *   highlightTimeMs?: number | null
 * }} props
 */
export function LatencyChart({ checks, deploys = [], range, highlightTimeMs = null }) {
  const times = checks.map((c) => new Date(c.at).getTime());
  const deployTimes = deploys.map((d) => new Date(d.deployedAt).getTime());
  const allTimes = [...times, ...deployTimes];

  const minMs = range
    ? range.from.getTime()
    : allTimes.length > 0
      ? Math.min(...allTimes)
      : Date.now() - 3600_000;
  const maxMs = range
    ? range.to.getTime()
    : allTimes.length > 0
      ? Math.max(...allTimes)
      : Date.now();
  const timeSpan = Math.max(1000, maxMs - minMs);

  const okLatencies = checks.filter((c) => c.ok).map((c) => c.latencyMs);
  const rawMaxLatency = okLatencies.length > 0 ? Math.max(...okLatencies) : 100;
  const maxY = Math.max(50, Math.ceil(rawMaxLatency / 50) * 50);
  const midY = Math.round(maxY / 2);

  const xForMs = (ms) => {
    const ratio = Math.min(1, Math.max(0, (ms - minMs) / timeSpan));
    return PAD.left + ratio * PLOT_W;
  };
  const yForLatency = (ms) => {
    const ratio = Math.min(1, Math.max(0, ms / maxY));
    return PAD.top + PLOT_H - ratio * PLOT_H;
  };

  const segments = [];
  let activeSegment = [];
  const failedPoints = [];
  const singlePoints = [];

  for (let i = 0; i < checks.length; i += 1) {
    const check = checks[i];
    const x = Number(xForMs(new Date(check.at).getTime()).toFixed(1));
    if (check.ok) {
      const y = Number(yForLatency(check.latencyMs).toFixed(1));
      activeSegment.push({ x, y });
    } else {
      if (activeSegment.length === 1) {
        singlePoints.push(activeSegment[0]);
      } else if (activeSegment.length > 1) {
        segments.push(activeSegment);
      }
      activeSegment = [];
      failedPoints.push({
        x,
        y: PAD.top + PLOT_H,
        label: check.errorType ?? `HTTP ${check.statusCode ?? '?'}`,
      });
    }
  }
  if (activeSegment.length === 1) {
    singlePoints.push(activeSegment[0]);
  } else if (activeSegment.length > 1) {
    segments.push(activeSegment);
  }

  const gridTicks = [
    { value: 0, y: yForLatency(0) },
    { value: midY, y: yForLatency(midY) },
    { value: maxY, y: yForLatency(maxY) },
  ];

  const xTicks = [
    { label: formatExactTime(new Date(minMs)), x: PAD.left, anchor: 'start' },
    {
      label: formatExactTime(new Date(minMs + timeSpan / 2)),
      x: PAD.left + PLOT_W / 2,
      anchor: 'middle',
    },
    { label: formatExactTime(new Date(maxMs)), x: PAD.left + PLOT_W, anchor: 'end' },
  ];

  return (
    <div className={styles.wrapper}>
      <svg
        className={styles.svg}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Latency chart showing ${checks.length} checks and ${deploys.length} deploys`}
      >
        {gridTicks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={PAD.left}
              y1={tick.y}
              x2={PAD.left + PLOT_W}
              y2={tick.y}
              stroke="var(--separator)"
              strokeDasharray="3 4"
            />
            <text x={PAD.left - 8} y={tick.y + 4} textAnchor="end" className={styles.axisLabel}>
              {tick.value} ms
            </text>
          </g>
        ))}

        {xTicks.map((tick, idx) => (
          <text
            key={idx}
            x={tick.x}
            y={HEIGHT - 6}
            textAnchor={tick.anchor}
            className={styles.axisLabel}
          >
            {tick.label}
          </text>
        ))}

        {deploys.map((deploy, idx) => {
          const x = xForMs(new Date(deploy.deployedAt).getTime());
          const labelY = idx % 2 === 0 ? PAD.top - 10 : PAD.top + 10;
          const anchor = x > PAD.left + PLOT_W - 70 ? 'end' : 'start';
          const textX = anchor === 'end' ? x - 6 : x + 6;
          return (
            <g key={deploy.id ?? `${deploy.commitSha}-${idx}`}>
              <line
                x1={x}
                y1={PAD.top}
                x2={x}
                y2={PAD.top + PLOT_H}
                stroke="var(--accent)"
                strokeWidth="1.4"
                strokeDasharray="4 3"
              />
              <polygon
                points={`${x},${PAD.top - 4} ${x + 4},${PAD.top} ${x},${PAD.top + 4} ${x - 4},${PAD.top}`}
                fill="var(--accent)"
              />
              <text x={textX} y={labelY} textAnchor={anchor} className={styles.deployLabel}>
                {deploy.commitSha.slice(0, 7)}
              </text>
            </g>
          );
        })}

        {segments.map((seg, idx) => {
          const d = seg.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`).join(' ');
          return (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke="var(--text)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {singlePoints.map((pt, idx) => (
          <circle key={idx} cx={pt.x} cy={pt.y} r="3" fill="var(--text)" />
        ))}

        {failedPoints.map((pt, idx) => (
          <g key={idx}>
            <line
              x1={pt.x}
              y1={PAD.top + 6}
              x2={pt.x}
              y2={pt.y}
              stroke="var(--down)"
              strokeOpacity="0.25"
              strokeWidth="1"
            />
            <circle cx={pt.x} cy={pt.y} r="3.5" fill="var(--down)" />
          </g>
        ))}

        {highlightTimeMs !== null && (
          <line
            x1={xForMs(highlightTimeMs)}
            y1={PAD.top}
            x2={xForMs(highlightTimeMs)}
            y2={PAD.top + PLOT_H}
            stroke="var(--text)"
            strokeWidth="1.5"
          />
        )}
      </svg>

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
    </div>
  );
}
