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
        <h1 className={`${styles.title} displayHeading`}>Add service</h1>
        <ServiceForm
          mode="create"
          submitLabel="Start monitoring"
          onSubmit={handleCreate}
          onCancel={() => navigate('/')}
        />
      </main>
    </>
  );
}
