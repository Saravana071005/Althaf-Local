import React from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';
import WaiterShell from '../components/WaiterShell';
import { useWaiter } from '../context/WaiterContext';

export default function ProfilePage() {
  const {
    user,
    assignedTables,
    activeOrders,
    socketConnected,
    lastSyncedAt,
    tablesLoading,
    refreshTables,
    logout,
  } = useWaiter();

  const initials = String(user?.name || user?.adminId || 'W')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <WaiterShell>
      <div className="card" style={{ padding: '1.15rem', marginBottom: '0.9rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: 'var(--brand-navy)',
              color: '#ffffff',
              display: 'grid',
              placeItems: 'center',
              fontFamily: 'var(--font-heading)',
              fontWeight: 800,
              fontSize: '1.15rem',
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <div>
            <h1
              style={{
                margin: 0,
                fontFamily: 'var(--font-heading)',
                fontSize: '1.2rem',
                color: 'var(--brand-navy)',
              }}
            >
              {user?.name || 'Floor Waiter'}
            </h1>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Waiter ID: <strong style={{ color: 'var(--brand-navy)' }}>{user?.adminId}</strong>
            </div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                marginTop: 6,
                padding: '0.18rem 0.55rem',
                borderRadius: '999px',
                background: 'var(--status-available-bg)',
                color: 'var(--status-available-text)',
                fontSize: '0.72rem',
                fontWeight: 700,
              }}
            >
              <ShieldCheck size={13} /> Authenticated {user?.role}
            </div>
          </div>
        </div>
      </div>

      {/* Real-time Sync & Session Diagnostics */}
      <div className="card" style={{ padding: '1rem', marginBottom: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--brand-navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {socketConnected ? <Wifi size={16} color="#15803D" /> : <WifiOff size={16} color="#64748B" />}
            Live Floor Sync
          </span>
          <span className={`status-pill ${socketConnected ? 'status-pill--available' : 'status-pill--assigned'}`}>
            {socketConnected ? 'Socket Connected' : 'Auto Sync Active'}
          </span>
        </div>

        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          Assigned Tables: <strong style={{ color: 'var(--brand-navy)' }}>{assignedTables.length}</strong> • Active Orders:{' '}
          <strong style={{ color: 'var(--brand-navy)' }}>{activeOrders.length}</strong>
          {lastSyncedAt ? ` • Last sync ${formatOrderTime(lastSyncedAt)}` : ''}
        </div>

        {assignedTables.length > 0 ? (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {assignedTables.map((t) => (
              <Link
                key={t.tableNumber}
                to={`/table/${t.tableNumber}`}
                className="btn btn-secondary btn-sm"
              >
                <CheckCircle2 size={13} /> {formatTableLabel(t.tableNumber)}
              </Link>
            ))}
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 4 }}>
          <button
            type="button"
            className="btn btn-secondary btn-touch"
            style={{ flex: '1 1 150px' }}
            onClick={refreshTables}
            disabled={tablesLoading}
          >
            <RefreshCw size={15} /> {tablesLoading ? 'Syncing...' : 'Sync Floor Data'}
          </button>
          <Link to="/scan" className="btn btn-primary btn-touch" style={{ flex: '1 1 150px' }}>
            <QrCode size={15} /> Open QR Scanner
          </Link>
        </div>
      </div>

      {/* Security Notice & Logout */}
      <div className="card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          <UserCheck size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--brand-navy)' }} />
          <span>
            Waiter accounts and password resets are managed securely by Admin in the Shop Control Center.
          </span>
        </div>
        <button
          type="button"
          className="btn btn-danger btn-touch"
          style={{ width: '100%' }}
          onClick={logout}
        >
          <LogOut size={16} /> Sign Out of Waiter Portal
        </button>
      </div>
    </WaiterShell>
  );
}
