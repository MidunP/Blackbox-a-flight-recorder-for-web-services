import styles from './Skeleton.module.css';

/**
 * Static layout-matched skeleton shown only after 300 ms of loading.
 * Does not pulse or animate per design specification.
 * @param {{ rows?: number }} props
 */
export function ListSkeleton({ rows = 3 }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className={`${styles.bar} ${styles.title}`} />
      <div className={styles.group}>
        {Array.from({ length: rows }, (_, idx) => (
          <div key={idx} className={styles.row}>
            <div className={styles.bar} style={{ width: '35%' }} />
            <div className={styles.bar} style={{ width: '20%' }} />
            <div className={styles.bar} style={{ width: '18%' }} />
          </div>
        ))}
      </div>
    </div>
  );
}
