import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { IncidentPage } from './features/incidents/IncidentPage.jsx';
import { OverviewPage } from './features/services/OverviewPage.jsx';
import { ServiceFormPage } from './features/services/ServiceFormPage.jsx';
import { ServicePage } from './features/services/ServicePage.jsx';

function NotFoundPage() {
  return (
    <main style={{ maxWidth: '960px', margin: '0 auto', padding: '32px 16px' }}>
      <Link to="/" style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>
        ‹ All services
      </Link>
      <h1>Page not found</h1>
    </main>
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
