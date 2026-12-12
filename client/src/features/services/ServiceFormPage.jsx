import { Link, useNavigate } from 'react-router-dom';
import { createService } from '../../api/services.js';
import { ServiceForm } from '../../components/ServiceForm.jsx';
import styles from './ServicePage.module.css';

export function ServiceFormPage() {
  const navigate = useNavigate();

  async function handleCreate(payload, adminKey) {
    const created = await createService(payload, adminKey);
    navigate(`/services/${created.id}`);
  }

  return (
    <main className={styles.page}>
      <Link to="/" className={styles.backLink}>
        ‹ All services
      </Link>
      <h1 className={styles.title}>Add service</h1>
      <section className={styles.panel}>
        <ServiceForm
          submitLabel="Add service"
          onSubmit={handleCreate}
          onCancel={() => navigate('/')}
        />
      </section>
    </main>
  );
}
