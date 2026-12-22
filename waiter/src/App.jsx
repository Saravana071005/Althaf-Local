import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { WaiterProvider, useWaiter } from './context/WaiterContext';
import ActiveOrdersPage from './pages/ActiveOrdersPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import NewOrderRouterPage from './pages/NewOrderRouterPage';
import QrNoticePage from './pages/QrNoticePage';
import ScannerPage from './pages/ScannerPage';
import TableDetailsPage from './pages/TableDetailsPage';

function RequireWaiterAuth({ children }) {
  const { user, authChecking } = useWaiter();
  const location = useLocation();

  if (authChecking) {
    return (
      <div className="waiter-login-screen">
        <div className="card" style={{ padding: '1.5rem 2rem', color: 'var(--brand-navy)', fontWeight: 600 }}>
          Verifying Waiter Session...
        </div>
      </div>
    );
  }

  if (!user) {
    const search = location.search || '';
    // Unauthenticated camera scans of ?t=... see only harmless staff-only notice
    if (location.pathname === '/scan' && search) {
      return <QrNoticePage />;
    }
    return <Navigate to="/login" state={{ from: `${location.pathname}${search}` }} replace />;
  }

  return children;
}

function ToastViewport() {
  const { toasts, dismissToast } = useWaiter();
  if (!toasts.length) return null;
  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map((t) => {
        const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        return (
          <div key={t.id} className={`toast-item toast-item--${t.type || 'info'}`}>
            <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="toast-item__content">{t.message}</div>
            <button type="button" className="toast-item__close" onClick={() => dismissToast(t.id)}>
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function App() {
  return (
    <WaiterProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/qr-notice" element={<QrNoticePage />} />
          <Route
            path="/home"
            element={
              <RequireWaiterAuth>
                <HomePage />
              </RequireWaiterAuth>
            }
          />
          <Route path="/tables" element={<Navigate to="/scan" replace />} />
          <Route
            path="/scan"
            element={
              <RequireWaiterAuth>
                <ScannerPage />
              </RequireWaiterAuth>
            }
          />
          <Route
            path="/order"
            element={
              <RequireWaiterAuth>
                <NewOrderRouterPage />
              </RequireWaiterAuth>
            }
          />
          <Route
            path="/table/:tableNumber"
            element={
              <RequireWaiterAuth>
                <TableDetailsPage />
              </RequireWaiterAuth>
            }
          />
          <Route path="/orders" element={<Navigate to="/home" replace />} />
          <Route path="/profile" element={<Navigate to="/home" replace />} />
          <Route
            path="/"
            element={
              <RequireWaiterAuth>
                <HomePage />
              </RequireWaiterAuth>
            }
          />
          <Route path="*" element={<Navigate to="/home" replace />} />
        </Routes>
        <ToastViewport />
      </BrowserRouter>
    </WaiterProvider>
  );
}
