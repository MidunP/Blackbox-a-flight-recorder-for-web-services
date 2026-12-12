import { useCallback, useEffect, useState } from 'react';
import { fetchHealth } from './api/health.js';
import styles from './App.module.css';

export function App() {
  const [state, setState] = useState({ status: 'loading', health: null, error: null });

  const loadHealth = useCallback(async (signal) => {
    setState((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      const health = await fetchHealth(signal);
      setState({ status: 'ready', health, error: null });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setState({
        status: 'error',
        health: null,
        error: err instanceof Error ? err.message : 'Unable to reach server',
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHealth(controller.signal);
    return () => controller.abort();
  }, [loadHealth]);

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <h1 className={styles.brand}>Blackbox</h1>
      </header>
      <section className={styles.panel} aria-live="polite">
        <h2 className={styles.heading}>Server readiness</h2>
        {state.status === 'loading' && <p className={styles.meta}>Checking API and database…</p>}
        {state.status === 'ready' && (
          <>
            <p className={styles.ok}>API and database connected</p>
            <p className={`${styles.meta} tabular`}>
              Database: {state.health.database} · Uptime: {state.health.uptimeSec} s
            </p>
          </>
        )}
        {state.status === 'error' && (
          <>
            <p className={styles.down}>Couldn&apos;t load health status. {state.error}</p>
            <button type="button" className={styles.button} onClick={() => void loadHealth()}>
              Try again
            </button>
          </>
        )}
      </section>
    </main>
  );
}
