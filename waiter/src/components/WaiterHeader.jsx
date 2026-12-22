import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { AlertTriangle, Bell, Check, CreditCard, Home, LogOut, QrCode, UserCheck, UtensilsCrossed, X } from 'lucide-react';
import BrandLogo from '../../../../shared/components/BrandLogo.jsx';
import { NOTIFICATION_TYPES } from '../../../../shared/constants/orderStatus.js';
import { formatOrderTime } from '../../../../shared/utils/formatters.js';
import { useWaiter } from '../context/WaiterContext';

const DESKTOP_NAV = [
  { to: '/home', label: 'Home', icon: Home },
  { to: '/scan', label: 'Scan QR', icon: QrCode },
  { to: '/order', label: 'New Order', icon: UtensilsCrossed },
];

export default function WaiterHeader() {
  const { user, logout, activeNotifications = [], acknowledgeNotification } = useWaiter();
  const [showNotifMenu, setShowNotifMenu] = useState(false);

  return (
    <header className="waiter-topbar">
      <div className="waiter-topbar__inner">
        <Link to="/home" className="waiter-brand-link">
          <BrandLogo variant="light" size="sm" showWordmark={false} />
          <div>
            <div className="waiter-brand-title">ALTHAF FOOD COURT</div>
            <div className="waiter-brand-sub">Waiter Portal</div>
          </div>
        </Link>

        {user ? (
          <>
            <nav className="waiter-desktop-nav" aria-label="Waiter Navigation">
              {DESKTOP_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `waiter-desktop-nav__link ${isActive ? 'is-active' : ''}`
                    }
                  >
                    <Icon size={15} />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>

            <div className="waiter-topbar__actions" style={{ position: 'relative' }}>
              <button
                type="button"
                className="waiter-topbar__icon-btn"
                onClick={() => setShowNotifMenu((cur) => !cur)}
                aria-label="In-App Notifications"
                title="Notifications (Serving Delay & Payment Pending)"
                style={{
                  position: 'relative',
                  background: activeNotifications.some(
                    (n) => n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY
                  )
                    ? '#dc2626'
                    : undefined,
                }}
              >
                <Bell size={15} />
                {activeNotifications.length > 0 ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: -5,
                      right: -5,
                      minWidth: 17,
                      height: 17,
                      borderRadius: '999px',
                      background: '#f59e0b',
                      color: '#111827',
                      fontSize: '0.66rem',
                      fontWeight: 800,
                      display: 'grid',
                      placeItems: 'center',
                      padding: '0 4px',
                      border: '1.5px solid #172947',
                    }}
                  >
                    {activeNotifications.length}
                  </span>
                ) : null}
              </button>

              {showNotifMenu ? (
                <div
                  className="card"
                  role="dialog"
                  aria-label="Waiter Alerts"
                  style={{
                    position: 'fixed',
                    top: 62,
                    right: 12,
                    width: 'min(360px, calc(100vw - 24px))',
                    maxHeight: '70vh',
                    overflowY: 'auto',
                    zIndex: 80,
                    padding: '0.85rem',
                    boxShadow: '0 14px 36px rgba(15, 29, 53, 0.25)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingBottom: '0.5rem',
                      marginBottom: '0.6rem',
                      borderBottom: '1px solid var(--border-default)',
                    }}
                  >
                    <strong style={{ color: 'var(--brand-navy)', fontSize: '0.9rem' }}>
                      Workflow Alerts ({activeNotifications.length})
                    </strong>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setShowNotifMenu(false)}
                      style={{ minHeight: 28, padding: '0.2rem 0.45rem' }}
                      aria-label="Close notifications"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {activeNotifications.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      No active serving delays or pending payment alerts.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      {activeNotifications.map((n) => {
                        const isDelay = n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY;
                        return (
                          <div
                            key={n._id}
                            style={{
                              padding: '0.6rem 0.7rem',
                              borderRadius: 'var(--radius-sm)',
                              border: `1px solid ${isDelay ? '#fecaca' : '#fde68a'}`,
                              background: isDelay ? '#fef2f2' : '#fffbeb',
                              fontSize: '0.8rem',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 6,
                                marginBottom: 3,
                              }}
                            >
                              <strong
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  color: isDelay ? '#991b1b' : '#92400e',
                                  fontSize: '0.75rem',
                                }}
                              >
                                {isDelay ? <AlertTriangle size={13} /> : <CreditCard size={13} />}
                                {n.title}
                              </strong>
                              <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                {formatOrderTime(n.createdAt)}
                              </span>
                            </div>
                            <div style={{ color: 'var(--brand-navy)', fontWeight: 600 }}>
                              {n.message}
                            </div>
                            {!n.acknowledgedByWaiterAt ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ marginTop: 6, minHeight: 28, fontSize: '0.74rem' }}
                                onClick={() => acknowledgeNotification(n._id).catch(() => {})}
                              >
                                <Check size={12} /> Acknowledge
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              <span className="waiter-user-chip" title={`${user.name} (${user.adminId})`}>
                <UserCheck size={14} style={{ flexShrink: 0 }} />
                <span className="waiter-user-chip__text">{user.adminId}</span>
              </span>

              <button
                type="button"
                onClick={logout}
                className="waiter-topbar__icon-btn"
                title="Logout"
                aria-label="Logout"
              >
                <LogOut size={15} />
              </button>
            </div>
          </>
        ) : null}
      </div>
    </header>
  );
}
