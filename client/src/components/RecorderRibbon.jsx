/** Decorative recorder motif, kept separate from measured service data. */
export function RecorderRibbon({ className }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 440 132"
      className={className}
      fill="none"
      preserveAspectRatio="xMidYMid slice"
    >
      {Array.from({ length: 78 }, (_, i) => {
        const x = i * 6 - 10;
        const wave = Math.sin(i * 0.106);
        return (
          <ellipse
            key={i}
            cx={x}
            cy={66 + wave * 19}
            rx={13 + 8 * Math.cos(i * 0.095)}
            ry={33 - wave * 12}
            transform={`rotate(${wave * 36} ${x} ${66 + wave * 19})`}
            stroke="currentColor"
            strokeWidth="1.2"
            opacity={0.72 + 0.24 * Math.sin(i * 0.18)}
          />
        );
      })}
    </svg>
  );
}
