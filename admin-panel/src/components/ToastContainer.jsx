import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map((toast) => {
        const Icon =
          toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : Info;
        return (
          <div key={toast.id} className={`toast-item toast-item--${toast.type || 'info'}`}>
            <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="toast-item__content">{toast.message}</div>
            <button
              type="button"
              className="toast-item__close"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss"
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
