const STROKE_BY_STATE = {
  healthy: 'var(--ok)',
  failing: 'var(--warn)',
  down: 'var(--down)',
  unknown: 'var(--text-secondary)',
};

/**
 * Inline SVG sparkline of recent check latencies.
 * Failed checks break the line (never drawn as zero) and render a down marker.
 * @param {{ checks?: Array<{ ok: boolean, latencyMs: number }>, state?: string }} props
 */
export function Sparkline({ checks = [], state = 'unknown' }) {
  const width = 96;
  const height = 24;
  const padX = 3;
  const padY = 3;
  const stroke = STROKE_BY_STATE[state] ?? 'var(--text-secondary)';

  if (!checks || checks.length === 0) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="var(--separator)"
          strokeWidth="1.2"
          strokeDasharray="2 3"
        />
      </svg>
    );
  }

  const okLatencies = checks.filter((c) => c.ok).map((c) => c.latencyMs);
  const maxLatency = Math.max(10, ...okLatencies);
  const minLatency = okLatencies.length > 0 ? Math.min(...okLatencies) : 0;
  const span = Math.max(10, maxLatency - minLatency);

  const count = checks.length;
  const xAt = (idx) => (count === 1 ? width / 2 : padX + (idx / (count - 1)) * (width - padX * 2));
  const yAt = (ms) => {
    const ratio = (ms - minLatency) / span;
    return height - padY - 3 - ratio * (height - padY * 2 - 4);
  };

  const segments = [];
  let current = [];
  const failures = [];
  const baselineY = height - padY;

  checks.forEach((check, idx) => {
    const x = Number(xAt(idx).toFixed(1));
    if (check.ok) {
      const y = Number(yAt(check.latencyMs).toFixed(1));
      current.push({ x, y });
    } else {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      failures.push({ x, y: baselineY });
    }
  });
  if (current.length > 0) {
    segments.push(current);
  }

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {segments.map((seg, idx) => {
        const lineD = seg.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`).join(' ');
        const areaD =
          seg.length > 1
            ? `${lineD} L${seg[seg.length - 1].x} ${baselineY} L${seg[0].x} ${baselineY} Z`
            : null;
        return (
          <g key={idx}>
            {areaD && <path d={areaD} fill={stroke} fillOpacity="0.12" />}
            <path
              d={lineD}
              fill="none"
              stroke={stroke}
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
      {checks.length === 1 && checks[0].ok && (
        <circle cx={xAt(0)} cy={yAt(checks[0].latencyMs)} r="2.2" fill={stroke} />
      )}
      {failures.map((pt, idx) => (
        <circle key={idx} cx={pt.x} cy={pt.y} r="2.1" fill="var(--down)" />
      ))}
    </svg>
  );
}
