import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  UtensilsCrossed,
  Tags,
  ClipboardList,
  ChefHat,
  Armchair,
  ReceiptIndianRupee,
  History,
  Settings,
  Users,
  TicketPercent,
  LogOut,
  Menu,
  X,
  ExternalLink,
  Bell,
  RefreshCw,
  AlertTriangle,
  CreditCard,
  Check,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  CHEF_VISIBLE_STATUSES,
  normalizeOrderStatus,
  NOTIFICATION_TYPES,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import { formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';
import BrandLogo from './BrandLogo';
import { resolveAvailabilityBaseUrl, resolveOrderingBaseUrl } from '../api/client';
import { useAdmin } from '../context/AdminContext';
import './AdminLayout.css';

const ADMIN_NAV_ITEMS = [
  { to: '/dashboard', label: 'Home / Dashboard', icon: LayoutDashboard },
  { to: '/products', label: 'Products', icon: UtensilsCrossed },
  { to: '/categories', label: 'Categories', icon: Tags },
  { to: '/orders', label: 'Live Orders', icon: ClipboardList },
  { to: '/kitchen', label: 'Chef Kitchen View', icon: ChefHat },
  { to: '/tables', label: 'Table Management', icon: Armchair },
  { to: '/billing', label: 'Billing', icon: ReceiptIndianRupee },
  { to: '/history', label: 'Order History', icon: History },
  { to: '/customers', label: 'Customer Details', icon: Users },
  { to: '/coupons', label: 'Coupon Codes', icon: TicketPercent },
  { to: '/settings', label: 'Settings & Staff', icon: Settings },
];

const CHEF_NAV_ITEMS = [
  { to: '/kitchen', label: 'Live Orders', icon: ChefHat },
];

const DASHBOARD_TOP_TABS = [
  { to: '/dashboard', label: 'Home Dashboard', icon: LayoutDashboard },
  { to: '/products', label: 'Products', icon: UtensilsCrossed },
  { to: '/categories', label: 'Categories', icon: Tags },
];

export default function AdminLayout() {
  const {
    user,
    isChef,
    authChecking,
    orders,
    activeNotifications = [],
    acknowledgeNotification,
    settings,
    health,
    loadingData,
    apiError,
    refreshAllData,
    logout,
  } = useAdmin();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const isHomeDashboardRoute = !isChef && (location.pathname === '/dashboard' || location.pathname === '/');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => isHomeDashboardRoute);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    setSidebarCollapsed(isHomeDashboardRoute);
  }, [isHomeDashboardRoute]);

  const orderingUrlResolution = resolveOrderingBaseUrl(settings);
  const availabilityUrlResolution = resolveAvailabilityBaseUrl(settings);

  const incomingNewCount = useMemo(
    () =>
      orders.filter((o) => {
        const s = normalizeOrderStatus(o.orderStatus, o.paymentStatus);
        return s === ORDER_STATUS.NEW || s === ORDER_STATUS.PENDING;
      }).length,
    [orders]
  );

  const activeKitchenCount = useMemo(
    () =>
      orders.filter((o) =>
        CHEF_VISIBLE_STATUSES.includes(normalizeOrderStatus(o.orderStatus, o.paymentStatus))
      ).length,
    [orders]
  );

  if (authChecking) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div className="card" style={{ padding: '1.5rem 2rem' }}>
          Verifying Session...
        </div>
      </div>
    );
  }

  if (!user) {
    const loginTarget = location.pathname.startsWith('/kitchen') ? '/chef/login' : '/login';
    return <Navigate to={loginTarget} state={{ from: location.pathname }} replace />;
  }

  const visibleNavItems = isChef ? CHEF_NAV_ITEMS : ADMIN_NAV_ITEMS;
  const activeLiveOrdersCount = incomingNewCount + activeKitchenCount;
  const currentNav = visibleNavItems.find((item) => location.pathname.startsWith(item.to));
  const pageTitle = isChef
    ? 'Chef Live Orders'
    : currentNav
      ? currentNav.label
      : 'Owner Admin Control Center';

  const handleLogout = async () => {
    await logout();
    navigate(isChef ? '/chef/login' : '/login', { replace: true });
  };

  return (
    <div
      className={`admin-shell ${sidebarCollapsed ? 'admin-shell--sidebar-collapsed' : ''} ${
        isHomeDashboardRoute ? 'admin-shell--home-compact' : ''
      }`}
    >
      {sidebarOpen ? (
        <div
          className="admin-sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`admin-sidebar no-print ${sidebarOpen ? 'admin-sidebar--open' : ''} ${
          sidebarCollapsed ? 'admin-sidebar--collapsed' : ''
        }`}
      >
        <div className="admin-sidebar__header">
          <Link
            to={isChef ? '/kitchen' : '/dashboard'}
            onClick={() => setSidebarOpen(false)}
            className="admin-sidebar__brand-link"
          >
            <BrandLogo
              variant="light"
              size="sm"
              subtitle={isChef ? 'Chef Kitchen Portal' : 'Master Control Center'}
            />
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm admin-desktop-collapse-btn"
            style={{ color: '#FFFFFF', padding: '0.32rem' }}
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={sidebarCollapsed ? 'Expand Sidebar Navigation' : 'Minimize Sidebar Navigation'}
            aria-label={sidebarCollapsed ? 'Expand Sidebar Navigation' : 'Minimize Sidebar Navigation'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button
            type="button"
            className="modal-close-btn admin-mobile-toggle"
            style={{ color: '#FFFFFF' }}
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>

        <nav
          className="admin-sidebar__nav"
          aria-label={isChef ? 'Chef Navigation' : 'Admin Navigation'}
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const badge =
              item.to === '/orders'
                ? activeLiveOrdersCount
                : item.to === '/kitchen'
                  ? activeKitchenCount
                  : 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={item.label}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `admin-nav-link ${isActive ? 'admin-nav-link--active' : ''}`
                }
              >
                <span className="admin-nav-link__left">
                  <Icon size={17} />
                  <span className="admin-nav-link__text">{item.label}</span>
                </span>
                {badge > 0 ? <span className="admin-nav-pill">{badge}</span> : null}
              </NavLink>
            );
          })}
        </nav>

        <div className="admin-sidebar__footer">
          {!isChef ? (
            <>
              {orderingUrlResolution.isValid ? (
                <a
                  href={orderingUrlResolution.baseOrderUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Customer Ordering Site"
                  className="btn btn-sm admin-sidebar__footer-btn"
                >
                  <ExternalLink size={14} />
                  <span className="admin-sidebar__footer-text">Customer Ordering Site</span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  title={orderingUrlResolution.errorMessage}
                  className="btn btn-sm admin-sidebar__footer-btn"
                >
                  <ExternalLink size={14} />
                  <span className="admin-sidebar__footer-text">Ordering URL Not Set</span>
                </button>
              )}
              {availabilityUrlResolution.baseAvailabilityUrl ? (
                <a
                  href={availabilityUrlResolution.baseAvailabilityUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Public Availability Site"
                  className="btn btn-sm admin-sidebar__footer-btn"
                >
                  <ExternalLink size={14} />
                  <span className="admin-sidebar__footer-text">Public Availability Site</span>
                </a>
              ) : null}
            </>
          ) : (
            <div className="badge badge-silver" style={{ justifyContent: 'center', marginBottom: '0.25rem' }}>
              <ChefHat size={13} /> <span className="admin-sidebar__footer-text">Chef Role Only</span>
            </div>
          )}

          <button
            type="button"
            title={`Logout (${user.adminId})`}
            className="btn btn-sm admin-sidebar__footer-btn"
            onClick={handleLogout}
          >
            <LogOut size={14} />
            <span className="admin-sidebar__footer-text">Logout ({user.adminId})</span>
          </button>
        </div>
      </aside>

      <div className="admin-workspace">
        <header className="admin-topbar no-print">
          <div className="admin-topbar__left">
            <button
              type="button"
              className="btn btn-outline btn-sm admin-mobile-toggle"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm admin-desktop-collapse-topbar-btn"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={sidebarCollapsed ? 'Expand Sidebar Navigation' : 'Minimize Sidebar Navigation'}
              aria-label={sidebarCollapsed ? 'Expand Sidebar Navigation' : 'Minimize Sidebar Navigation'}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
            <h1 className="admin-topbar__title">{pageTitle}</h1>

            {!isChef ? (
              <nav className="admin-top-tabs" aria-label="Dashboard Primary Tabs">
                {DASHBOARD_TOP_TABS.map((tab) => {
                  const TabIcon = tab.icon;
                  return (
                    <NavLink
                      key={tab.to}
                      to={tab.to}
                      className={({ isActive }) =>
                        `admin-top-tab ${isActive ? 'admin-top-tab--active' : ''}`
                      }
                    >
                      <TabIcon size={15} />
                      <span>{tab.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            ) : null}
          </div>

          <div className="admin-topbar__right" style={{ position: 'relative' }}>
            {!isChef ? (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    activeNotifications.some((n) => n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY)
                      ? 'btn-danger'
                      : activeNotifications.length > 0
                        ? 'btn-primary'
                        : 'btn-outline'
                  }`}
                  onClick={() => setNotifOpen((cur) => !cur)}
                  aria-label="In-App Workflow Notifications"
                >
                  <Bell size={14} />
                  Alerts ({activeNotifications.length})
                </button>

                {notifOpen ? (
                  <div
                    className="card"
                    role="dialog"
                    aria-label="Admin Workflow Notifications"
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 8px)',
                      right: 0,
                      width: 390,
                      maxWidth: '92vw',
                      maxHeight: 440,
                      overflowY: 'auto',
                      zIndex: 90,
                      padding: '0.9rem',
                      boxShadow: '0 18px 42px rgba(15, 29, 53, 0.25)',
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
                      <strong style={{ color: 'var(--brand-navy)', fontSize: '0.92rem' }}>
                        Workflow Alerts ({activeNotifications.length})
                      </strong>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close alerts"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    {activeNotifications.length === 0 ? (
                      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        No active serving delay or unverified payment alerts.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                        {activeNotifications.map((n) => {
                          const isDelay = n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY;
                          return (
                            <div
                              key={n._id}
                              style={{
                                padding: '0.65rem 0.75rem',
                                borderRadius: 'var(--radius-sm)',
                                border: `1px solid ${isDelay ? '#fecaca' : '#fde68a'}`,
                                background: isDelay ? '#fef2f2' : '#fffbeb',
                                fontSize: '0.82rem',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <strong
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    color: isDelay ? '#991b1b' : '#92400e',
                                  }}
                                >
                                  {isDelay ? <AlertTriangle size={13} /> : <CreditCard size={13} />}
                                  {n.title}
                                </strong>
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                  {formatTableLabel(n.tableNumber)} • {n.orderCode}
                                </span>
                              </div>
                              <div style={{ color: 'var(--brand-navy)', fontWeight: 600 }}>
                                {n.message}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                  {isDelay && n.kitchenReadyAt
                                    ? `Ready: ${formatOrderTime(n.kitchenReadyAt)}`
                                    : formatOrderTime(n.createdAt)}
                                </span>
                                <div style={{ display: 'flex', gap: 6 }}>
                                  {!isDelay ? (
                                    <Link
                                      to="/billing"
                                      onClick={() => setNotifOpen(false)}
                                      className="btn btn-primary btn-sm"
                                      style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem' }}
                                    >
                                      Verify Payment
                                    </Link>
                                  ) : null}
                                  {!n.acknowledgedByAdminAt ? (
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-sm"
                                      style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem' }}
                                      onClick={() => acknowledgeNotification(n._id).catch(() => {})}
                                    >
                                      <Check size={12} /> Ack
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {!isChef && incomingNewCount > 0 ? (
              <Link to="/orders" className="badge badge-unavailable" style={{ padding: '0.36rem 0.78rem' }}>
                <Bell size={13} />
                {incomingNewCount} NEW / PENDING
              </Link>
            ) : activeKitchenCount > 0 ? (
              <Link to="/kitchen" className="badge badge-silver" style={{ padding: '0.36rem 0.78rem' }}>
                <Bell size={13} />
                {activeKitchenCount} IN KITCHEN
              </Link>
            ) : null}

            <span className={`badge ${health?.dbConnected ? 'badge-available' : 'badge-unavailable'}`}>
              {health?.dbConnected ? 'MongoDB Connected' : 'DB Disconnected'}
            </span>

            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => refreshAllData({ notify: true })}
              disabled={loadingData}
              title="Refresh from MongoDB Atlas backend API"
            >
              <RefreshCw size={14} className={loadingData ? 'spin' : undefined} />
              {loadingData ? 'Syncing...' : 'Sync'}
            </button>
          </div>
        </header>

        <main className="admin-content">
          {apiError ? (
            <div
              className="card"
              style={{
                padding: '0.9rem 1.1rem',
                marginBottom: '1rem',
                background: 'var(--status-unavailable-bg)',
                borderColor: 'var(--status-unavailable-border)',
                color: 'var(--status-unavailable-text)',
                fontWeight: 600,
              }}
            >
              {apiError}
            </div>
          ) : null}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
