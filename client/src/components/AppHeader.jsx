import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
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
 * Flight-recorder top header bar shared across all screens on the 1120 px grid.
 * Uses `--recorder` solely on the recorder mark, avoids pill framing, and links to Docs.
 *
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
  const isConnecting = connectionState === 'connecting';
  const liveLabel = isReconnecting ? 'Reconnecting' : isConnecting ? 'Connecting' : 'Live';

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link to="/" className={styles.brandLink}>
          <svg
            className={styles.logoMark}
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="1.75"
              y="3.25"
              width="16.5"
              height="13.5"
              rx="2.5"
              stroke="currentColor"
              strokeWidth="1.75"
            />
            <line
              x1="5.5"
              y1="7"
              x2="5.5"
              y2="13"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <line
              x1="10"
              y1="5.75"
              x2="10"
              y2="14.25"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="14.5"
              y1="8"
              x2="14.5"
              y2="12"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
          <span>Blackbox</span>
        </Link>

        <div className={styles.controls}>
          <span
            className={`${styles.liveStatus} ${
              isReconnecting
                ? styles.statusWarn
                : isConnecting
                  ? styles.statusMuted
                  : styles.statusOk
            }`}
            title="Server-Sent Events stream status"
          >
            <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
              {isReconnecting ? (
                <path d="M4 1L7.5 7H0.5L4 1Z" fill="currentColor" />
              ) : (
                <circle cx="4" cy="4" r="3.25" fill="currentColor" />
              )}
            </svg>
            <span className={styles.liveWord}>{liveLabel}</span>
          </span>

          <NavLink
            to="/docs"
            className={({ isActive }) =>
              `${styles.navLink} ${isActive ? styles.navLinkActive : ''}`
            }
          >
            Docs
          </NavLink>

          <button
            type="button"
            className={styles.controlButton}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.5" />
                <path
                  d="M8 1.5V3M8 13V14.5M1.5 8H3M13 8H14.5M3.4 3.4L4.5 4.5M11.5 11.5L12.6 12.6M12.6 3.4L11.5 4.5M4.5 11.5L3.4 12.6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.6 5.6 0 1 0 7 7Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <span className={styles.controlWord}>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {action}
        </div>
      </div>
    </header>
  );
}
