import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import styles from './AppHeader.module.css';

const THEME_STORAGE_KEY = 'blackbox_theme';

function getInitialTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage unavailability.
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

/**
 * Unified top instrument bar with Blackbox mark, live SSE status, theme switch, and optional CTA.
 * @param {{
 *   connectionState?: 'connecting' | 'connected' | 'reconnecting',
 *   action?: import('react').ReactNode
 * }} props
 */
export function AppHeader({ connectionState = 'connected', action = null }) {
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage unavailability.
    }
  }, [theme]);

  const isReconnecting = connectionState === 'reconnecting';
  const liveLabel = isReconnecting
    ? 'Reconnecting'
    : connectionState === 'connecting'
      ? 'Connecting'
      : 'Live';

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <div className={styles.left}>
          <Link to="/" className={styles.brandLink}>
            <span className={styles.logoBox} aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M1.5 8.5H4.2L5.9 4L8.3 12L10.3 7L11.6 8.5H14.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span>Blackbox</span>
          </Link>

          <span className={styles.liveBadge} title="Server-Sent Events stream status">
            <span
              className={`${styles.dot} ${isReconnecting ? styles.dotWarn : ''}`}
              aria-hidden="true"
            />
            <span>{liveLabel}</span>
          </span>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.themeButton}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.5" />
                <path
                  d="M8 1.5V3M8 13V14.5M1.5 8H3M13 8H14.5M3.4 3.4L4.5 4.5M11.5 11.5L12.6 12.6M12.6 3.4L11.5 4.5M4.5 11.5L3.4 12.6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.6 5.6 0 1 0 7 7Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
          {action}
        </div>
      </div>
    </header>
  );
}
