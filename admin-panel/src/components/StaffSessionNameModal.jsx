import React, { useEffect, useState } from 'react';
import { UserCheck, X } from 'lucide-react';
import { useAdmin } from '../context/AdminContext';

export default function StaffSessionNameModal({
  open,
  onClose,
  allowDismiss = true,
  initialValue = '',
}) {
  const { user, configureBillingDisplayName, showToast } = useAdmin();
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    const seed =
      String(initialValue || '').trim() ||
      (user?.billingDisplayConfigured ? String(user?.billingDisplayName || '').trim() : '');
    setDisplayName(seed);
  }, [open, initialValue, user?.billingDisplayConfigured, user?.billingDisplayName]);

  if (!open || !user) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleaned = displayName.trim();
    if (cleaned.length < 2) {
      setErrorMsg('Please enter your staff name (minimum 2 characters) for Takeaway receipts.');
      return;
    }
    setErrorMsg('');
    setSaving(true);
    try {
      await configureBillingDisplayName(cleaned);
      if (onClose) onClose();
    } catch (err) {
      const msg = err.message || 'Unable to save session Billed By name.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-session-modal-title"
    >
      <div className="modal-card modal-card--sm" style={{ maxWidth: 440 }}>
        <div className="modal-header">
          <h3 id="staff-session-modal-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserCheck size={18} /> Set Billing Staff Name
          </h3>
          {allowDismiss ? (
            <button
              type="button"
              className="modal-close-btn"
              onClick={onClose}
              aria-label="Close staff name dialog"
            >
              <X size={18} />
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Signed in account: <strong>{user.adminId}</strong> ({user.role}).
              <br />
              Enter the staff / cashier name to print as <strong>Billed By</strong> on Takeaway receipts during this login session.
            </div>

            <div>
              <label htmlFor="session-billed-by-input" className="form-label">
                Staff / Cashier Display Name *
              </label>
              <input
                id="session-billed-by-input"
                type="text"
                className="input-field"
                maxLength={60}
                autoFocus
                placeholder={user.name || 'e.g. Saravana / Counter 1'}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
              {user.name ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ marginTop: 6, padding: '0.2rem 0.5rem', fontSize: '0.76rem' }}
                  onClick={() => setDisplayName(user.name)}
                >
                  Use Account Name ({user.name})
                </button>
              ) : null}
            </div>

            {errorMsg ? (
              <div
                style={{
                  fontSize: '0.82rem',
                  color: 'var(--status-unavailable-text)',
                  background: 'var(--status-unavailable-bg)',
                  border: '1px solid var(--status-unavailable-border)',
                  padding: '0.5rem 0.7rem',
                  borderRadius: 'var(--radius-sm)',
                  fontWeight: 600,
                }}
              >
                {errorMsg}
              </div>
            ) : null}
          </div>

          <div className="modal-footer">
            {allowDismiss ? (
              <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
                Set Later
              </button>
            ) : null}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Billed By Name'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
