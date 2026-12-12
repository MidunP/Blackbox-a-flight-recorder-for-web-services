import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AppHeader } from './components/AppHeader.jsx';
import { IncidentPage } from './features/incidents/IncidentPage.jsx';
import { OverviewPage } from './features/services/OverviewPage.jsx';
import { ServiceFormPage } from './features/services/ServiceFormPage.jsx';
import { ServicePage } from './features/services/ServicePage.jsx';
import formPageStyles from './features/services/ServiceFormPage.module.css';

function NotFoundPage() {
  return (
    <>
      <AppHeader />
      <main className={formPageStyles.page}>
        <Link to="/" className={formPageStyles.backLink}>
          ‹ All services
        </Link>
        <h1 className={formPageStyles.title}>Page not found</h1>
      </main>
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/services/new" element={<ServiceFormPage />} />
        <Route path="/services/:id" element={<ServicePage />} />
        <Route path="/incidents/:id" element={<IncidentPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
