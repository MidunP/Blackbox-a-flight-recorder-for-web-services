import styles from './LiveBanner.module.css';

/**
 * Displays a concise status banner when live SSE updates are temporarily paused.
 * @param {{ connectionState: 'connecting' | 'connected' | 'reconnecting' }} props
 */
export function LiveBanner({ connectionState }) {
  if (connectionState !== 'reconnecting') {
    return null;
  }
  return (
    <div className={styles.banner} role="status" aria-live="polite">
      Live updates paused. Reconnecting…
    </div>
  );
}
