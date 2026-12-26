import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AdminLayout from './components/AdminLayout';
import ToastContainer from './components/ToastContainer';
import { AdminProvider, useAdmin } from './context/AdminContext';

import LoginPage from './pages/LoginPage';
import ChefLoginPage from './pages/ChefLoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ProductManagementPage = lazy(() => import('./pages/ProductManagementPage'));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage'));
const LiveOrdersPage = lazy(() => import('./pages/LiveOrdersPage'));
const KitchenDashboardPage = lazy(() => import('./pages/KitchenDashboardPage'));
const TableManagementPage = lazy(() => import('./pages/TableManagementPage'));
const CustomerQrCodePage = lazy(() => import('./pages/CustomerQrCodePage'));
const BillingPage = lazy(() => import('./pages/BillingPage'));
const OrderHistoryPage = lazy(() => import('./pages/OrderHistoryPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const CouponsPage = lazy(() => import('./pages/CouponsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function RequireRole({ allowedRoles, children }) {
  const { user, authChecking } = useAdmin();

  if (authChecking) return null;
  if (!user) {
    const loginPath = allowedRoles.includes('CHEF') && !allowedRoles.includes('ADMIN')
      ? '/chef/login'
      : '/login';
    return <Navigate to={loginPath} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    const fallback = user.role === 'CHEF' ? '/kitchen' : '/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return children;
}

function RoleDefaultRedirect() {
  const { user } = useAdmin();
  if (user?.role === 'CHEF') {
    return <Navigate to="/kitchen" replace />;
  }
  return <Navigate to="/dashboard" replace />;
}

function AdminRoutesShell() {
  const { toasts, dismissToast } = useAdmin();

  return (
    <Suspense fallback={<div style={{ padding: '2rem', color: 'var(--color-muted)' }}>Loading...</div>}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/chef/login" element={<ChefLoginPage />} />

        <Route path="/" element={<AdminLayout />}>
          <Route index element={<RoleDefaultRedirect />} />

          <Route
            path="dashboard"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <DashboardPage />
              </RequireRole>
            }
          />
          <Route
            path="products"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <ProductManagementPage />
              </RequireRole>
            }
          />
          <Route path="menu" element={<Navigate to="/products" replace />} />
          <Route
            path="categories"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <CategoriesPage />
              </RequireRole>
            }
          />
          <Route path="food-availability" element={<Navigate to="/products" replace />} />
          <Route path="prices" element={<Navigate to="/products" replace />} />
          <Route path="images" element={<Navigate to="/products" replace />} />
          <Route
            path="orders"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <LiveOrdersPage />
              </RequireRole>
            }
          />
          <Route
            path="kitchen"
            element={
              <RequireRole allowedRoles={['ADMIN', 'CHEF']}>
                <KitchenDashboardPage />
              </RequireRole>
            }
          />
          <Route
            path="tables"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <TableManagementPage />
              </RequireRole>
            }
          />
          <Route
            path="customer-qr"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <CustomerQrCodePage />
              </RequireRole>
            }
          />
          <Route
            path="billing"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <BillingPage />
              </RequireRole>
            }
          />
          <Route
            path="history"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <OrderHistoryPage />
              </RequireRole>
            }
          />
          <Route
            path="customers"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <CustomersPage />
              </RequireRole>
            }
          />
          <Route
            path="coupons"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <CouponsPage />
              </RequireRole>
            }
          />
          <Route
            path="settings"
            element={
              <RequireRole allowedRoles={['ADMIN']}>
                <SettingsPage />
              </RequireRole>
            }
          />

          <Route path="*" element={<RoleDefaultRedirect />} />
        </Route>
      </Routes>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </Suspense>
  );
}

export default function App() {
  return (
    <AdminProvider>
      <BrowserRouter>
        <AdminRoutesShell />
      </BrowserRouter>
    </AdminProvider>
  );
}
