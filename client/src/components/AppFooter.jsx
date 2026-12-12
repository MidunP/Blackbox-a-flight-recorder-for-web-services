import { Link } from 'react-router-dom';
import styles from './AppFooter.module.css';

/**
 * Quiet bottom footer anchored to the shared 1120 px container with author attribution
 * and direct support contact.
 */
export function AppFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <span className={styles.credit}>
          Blackbox · Built by <span className={styles.authorName}>MidunP</span>
        </span>
        <div className={styles.links}>
          <Link to="/docs" className={styles.link}>
            Docs
          </Link>
          <span>
            Help &amp; feedback:{' '}
            <a href="mailto:midbxy70@gmail.com" className={styles.link}>
              midbxy70@gmail.com
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
