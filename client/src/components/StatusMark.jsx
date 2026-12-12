import styles from './StatusMark.module.css';

const STATE_CONFIG = {
  healthy: { label: 'Healthy', className: styles.healthy },
  failing: { label: 'Failing', className: styles.failing },
  down: { label: 'Down', className: styles.down },
  unknown: { label: 'Waiting for first check', className: styles.unknown },
};

/**
 * Renders status with distinct SVG geometry paired with a semantic text label.
 * Always pairs color with a shape and a word (never color alone).
 *
 * @param {{
 *   state: 'healthy' | 'failing' | 'down' | 'unknown',
 *   compact?: boolean,
 *   showWord?: boolean
 * }} props
 */
export function StatusMark({ state, compact = false, showWord = true }) {
  const cfg = STATE_CONFIG[state] ?? STATE_CONFIG.unknown;
  const label = compact && state === 'unknown' ? 'Waiting' : cfg.label;

  return (
    <span className={`${styles.mark} ${cfg.className}`}>
      <svg
        className={styles.icon}
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        {state === 'healthy' && (
          <>
            <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
            <path
              d="M5.2 8.2L7.1 10.1L11 6.1"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {state === 'failing' && (
          <>
            <path
              d="M8 1.9L14.3 13.2H1.7L8 1.9Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path d="M8 6.1V9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="8" cy="11.6" r="0.9" fill="currentColor" />
          </>
        )}
        {state === 'down' && <circle cx="8" cy="8" r="5.5" fill="currentColor" />}
        {state !== 'healthy' && state !== 'failing' && state !== 'down' && (
          <path d="M3.5 8H12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        )}
      </svg>
      <span className={showWord ? undefined : 'sr-only'}>{label}</span>
    </span>
  );
}
