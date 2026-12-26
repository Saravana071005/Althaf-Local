import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { OrderingProvider, useOrdering } from './context/OrderingContext';
import OrderPage from './pages/OrderPage';
import CartPage from './pages/CartPage';
import OrderSuccessPage from './pages/OrderSuccessPage';

function ToastViewport() {
  const { toasts, dismissToast } = useOrdering();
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
    <OrderingProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<OrderPage />} />
          <Route path="/order" element={<OrderPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<Navigate to="/cart" replace />} />
          <Route path="/order-success" element={<OrderSuccessPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastViewport />
      </BrowserRouter>
    </OrderingProvider>
  );
}
