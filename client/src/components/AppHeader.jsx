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
export function AppHeader({ connectionState, action = null }) {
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
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 1 21.5 6.25 12 11.5 2.5 6.25Z" />
            <path d="M1.75 7.75 11.2 13v10l-9.45-5.25Z" />
            <path d="M22.25 7.75 12.8 13v10l9.45-5.25Z" />
          </svg>
          <span>Blackbox</span>
        </Link>

        <nav className={styles.nav} aria-label="Main">
          <NavLink to="/" end className={styles.navLink}>
            Overview
          </NavLink>
          <NavLink
            to="/docs"
            className={({ isActive }) =>
              `${styles.navLink} ${isActive ? styles.navLinkActive : ''}`
            }
          >
            Docs
          </NavLink>
        </nav>
        <div className={styles.controls}>
          {connectionState && (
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
          )}

          <button
            type="button"
            className={styles.controlButton}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? (
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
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
          </button>

          {action}
        </div>
      </div>
    </header>
  );
}
