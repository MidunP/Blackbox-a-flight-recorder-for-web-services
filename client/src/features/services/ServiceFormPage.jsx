import { Link, useNavigate } from 'react-router-dom';
import { createService } from '../../api/services.js';
import { AppHeader } from '../../components/AppHeader.jsx';
import { ServiceForm } from '../../components/ServiceForm.jsx';
import styles from './ServiceFormPage.module.css';

export function ServiceFormPage() {
  const navigate = useNavigate();

  async function handleCreate(payload, adminKey) {
    const created = await createService(payload, adminKey);
    navigate(`/services/${created.id}`);
  }

  return (
    <>
      <AppHeader />
      <main className={styles.page}>
        <Link to="/" className={styles.backLink}>
          ‹ All services
        </Link>
        <header className={styles.header}>
          <h1 className={styles.title}>Add service</h1>
          <p className={styles.lead}>
            Blackbox runs scheduled HTTP GET checks, measures response latency, and correlates
            deploys with outages.
          </p>
        </header>
        <section className={styles.panel}>
          <ServiceForm
            mode="create"
            submitLabel="Start monitoring"
            onSubmit={handleCreate}
            onCancel={() => navigate('/')}
          />
        </section>
      </main>
    </>
  );
}
