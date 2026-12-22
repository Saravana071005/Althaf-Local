import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, X } from 'lucide-react';
import { ORDER_STATUS_LABELS } from '../../../../shared/constants/orderStatus.js';
import { formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';

const QUICK_CANCEL_REASONS = [
  'Customer requested cancellation',
  'Wrong item entered by mistake',
  'Customer left table',
];

export function CancelOrderModal({
  open,
  order,
  tableNumber,
  busy = false,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setValidationError('');
    }
  }, [open, order?._id]);

  if (!open || !order) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    const clean = reason.trim();
    if (clean.length < 3) {
      setValidationError('Enter a cancellation reason (at least 3 characters).');
      return;
    }
    onConfirm(order, clean);
  };

  return (
    <div
      className="waiter-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Cancel Order ${order.orderCode}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="waiter-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h2 className="waiter-section-title" style={{ color: '#991b1b' }}>
            <Ban size={18} /> Cancel Order {order.orderCode}
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close cancel modal"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: '0.75rem',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-default)',
            marginBottom: '0.85rem',
            fontSize: '0.85rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <strong style={{ color: 'var(--brand-navy)' }}>
              {formatTableLabel(Number(tableNumber || order.tableNumber))} • {order.orderCode}
            </strong>
            <span className="status-pill status-pill--assigned">
              {ORDER_STATUS_LABELS[order.orderStatus] || order.orderStatus}
            </span>
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: 6 }}>
            Order Time: {formatOrderTime(order.createdAt)}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {(order.items || []).map((item, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--brand-navy)' }}>
                <span>{item.productName}</span>
                <span>× {item.quantity}</span>
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-navy)' }}>
            Reason for Cancellation *
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {QUICK_CANCEL_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`btn btn-sm ${reason === preset ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setReason(preset);
                  setValidationError('');
                }}
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="input-field"
            placeholder="Enter cancellation reason..."
            maxLength={200}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (validationError) setValidationError('');
            }}
          />
          {validationError ? (
            <div role="alert" style={{ color: '#991b1b', fontSize: '0.8rem', fontWeight: 600 }}>
              {validationError}
            </div>
          ) : null}

          <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            Only this selected order ({order.orderCode}) will be cancelled; other orders on the table stay active and cancelled records remain in Admin history.
          </p>

          <div style={{ display: 'flex', gap: '0.55rem', marginTop: '0.25rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-touch"
              style={{ flex: 1 }}
              disabled={busy}
              onClick={onCancel}
            >
              Keep Order
            </button>
            <button
              type="submit"
              className="btn btn-danger btn-touch"
              style={{ flex: 1 }}
              disabled={busy}
            >
              <Ban size={15} /> {busy ? 'Cancelling...' : 'Confirm Cancel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CloseTableModal({
  open,
  tableNumber,
  orders = [],
  busy = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  return (
    <div
      className="waiter-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Close ${formatTableLabel(tableNumber)} Session`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="waiter-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h2 className="waiter-section-title">
            <CheckCircle2 size={18} /> Close {formatTableLabel(Number(tableNumber))} Orders?
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close modal"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '42dvh', overflowY: 'auto', marginBottom: '0.85rem' }}>
          {orders.map((ord) => (
            <div
              key={ord._id}
              style={{
                padding: '0.68rem 0.78rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-default)',
                fontSize: '0.84rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <strong style={{ color: 'var(--brand-navy)' }}>{ord.orderCode}</strong>
                <span className="status-pill status-pill--assigned">
                  {ORDER_STATUS_LABELS[ord.orderStatus] || ord.orderStatus}
                </span>
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                Order Time: {formatOrderTime(ord.createdAt)}
              </div>
              {(ord.items || []).map((item, idx) => (
                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--brand-navy)' }}>
                  <span>{item.productName}</span>
                  <span>× {item.quantity}</span>
                </div>
              ))}
            </div>
          ))}
        </div>

        <div
          style={{
            padding: '0.68rem 0.78rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '0.79rem',
            display: 'flex',
            gap: '0.45rem',
            marginBottom: '0.9rem',
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Closing removes this table session from Active Tables and records the closing timestamp in Admin Live Orders without altering payment status (unpaid orders stay Payment Pending until verified by Admin).
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.55rem' }}>
          <button
            type="button"
            className="btn btn-secondary btn-touch"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={onCancel}
          >
            Back
          </button>
          <button
            type="button"
            className="btn btn-primary btn-touch"
            style={{ flex: 1 }}
            disabled={busy}
            onClick={() => onConfirm(Number(tableNumber))}
          >
            <CheckCircle2 size={15} /> {busy ? 'Closing...' : 'Confirm Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
