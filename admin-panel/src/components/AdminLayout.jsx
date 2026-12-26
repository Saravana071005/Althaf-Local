import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ExternalLink,
  Bell,
  RefreshCw,
  AlertTriangle,
  CreditCard,
  Check,
  Maximize2,
  Minimize2,
  LayoutGrid,
  ChevronDown,
  UserCheck,
  QrCode,
  X,
} from 'lucide-react';
import {
  CHEF_VISIBLE_STATUSES,
  normalizeOrderStatus,
  NOTIFICATION_TYPES,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import { formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';
import BrandLogo from './BrandLogo';
import StaffSessionNameModal from './StaffSessionNameModal';
import { resolveAvailabilityBaseUrl, resolveOrderingBaseUrl } from '../api/client';
import { useAdmin } from '../context/AdminContext';
import './AdminLayout.css';

const PRIMARY_TOP_TABS = [
  { to: '/dashboard', label: 'Home Dashboard', title: 'Home / Dashboard', icon: LayoutDashboard },
  { to: '/products', label: 'Products', title: 'Products', icon: UtensilsCrossed },
  { to: '/categories', label: 'Categories', title: 'Categories', icon: Tags },
  { to: '/orders', label: 'Orders', title: 'Live Orders', icon: ClipboardList },
  { to: '/customer-qr', label: 'Customer QR Code', title: 'Customer QR Code', icon: QrCode },
];

const SECONDARY_NAV_ITEMS = [
  { to: '/kitchen', label: 'Chef Kitchen View', icon: ChefHat },
  { to: '/tables', label: 'Table Management', icon: Armchair },
  { to: '/billing', label: 'Billing', icon: ReceiptIndianRupee },
  { to: '/history', label: 'Order History', icon: History },
  { to: '/customers', label: 'Customer Details', icon: Users },
  { to: '/coupons', label: 'Coupon Codes', icon: TicketPercent },
  { to: '/settings', label: 'Settings & Staff', icon: Settings },
];

const ALL_ADMIN_ROUTES = [
  ...PRIMARY_TOP_TABS.map((t) => ({ to: t.to, label: t.title || t.label, icon: t.icon })),
  ...SECONDARY_NAV_ITEMS,
];

const CHEF_NAV_ITEMS = [
  { to: '/kitchen', label: 'Chef Live Orders', icon: ChefHat },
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
  const location = useLocation();
  const navigate = useNavigate();
  const isHomeDashboardRoute =
    !isChef && (location.pathname === '/dashboard' || location.pathname === '/');

  const [notifOpen, setNotifOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [staffNameModalOpen, setStaffNameModalOpen] = useState(false);

  const notifWrapRef = useRef(null);
  const moreMenuWrapRef = useRef(null);
  const promptedSessionKeyRef = useRef('');

  useEffect(() => {
    if (!user || isChef) {
      setStaffNameModalOpen(false);
      promptedSessionKeyRef.current = '';
      return;
    }
    const sessionKey = String(user.sessionId || user.id || user.adminId || '');
    if (!user.billingDisplayConfigured && sessionKey && promptedSessionKeyRef.current !== sessionKey) {
      promptedSessionKeyRef.current = sessionKey;
      setStaffNameModalOpen(true);
    }
  }, [user, isChef]);

  useEffect(() => {
    const handleOpenStaffModal = () => {
      if (!isChef && user) setStaffNameModalOpen(true);
    };
    window.addEventListener('altaf:open-staff-name-modal', handleOpenStaffModal);
    return () => window.removeEventListener('altaf:open-staff-name-modal', handleOpenStaffModal);
  }, [isChef, user]);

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

  const exitFullScreen = useCallback(async () => {
    const desktopBridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
    if (desktopBridge?.setFullScreen) {
      try {
        const next = await desktopBridge.setFullScreen(false);
        setIsFullScreen(Boolean(next));
        return;
      } catch {
        // fallback cleanly below
      }
    }
    if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
      try {
        await document.exitFullscreen();
        setIsFullScreen(false);
      } catch {
        // ignore exit error
      }
    }
  }, []);

  const handleToggleFullScreen = useCallback(async () => {
    const desktopBridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
    if (desktopBridge?.toggleFullScreen) {
      try {
        const next = await desktopBridge.toggleFullScreen();
        setIsFullScreen(Boolean(next));
        return;
      } catch {
        // fall back to browser Fullscreen API if Electron IPC unavailable
      }
    }
    if (typeof document !== 'undefined') {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen?.();
          setIsFullScreen(Boolean(document.fullscreenElement));
        } else {
          await document.exitFullscreen?.();
          setIsFullScreen(Boolean(document.fullscreenElement));
        }
      } catch {
        // browser blocked programmatic fullscreen or unsupported
      }
    }
  }, []);

  useEffect(() => {
    const desktopBridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
    let unsubDesktop = null;

    if (desktopBridge?.isFullScreen) {
      desktopBridge
        .isFullScreen()
        .then((val) => setIsFullScreen(Boolean(val)))
        .catch(() => {});
    }
    if (desktopBridge?.onFullScreenChange) {
      unsubDesktop = desktopBridge.onFullScreenChange((val) => {
        setIsFullScreen(Boolean(val));
      });
    }

    const onBrowserFullScreenChange = () => {
      if (!desktopBridge?.isFullScreen) {
        setIsFullScreen(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener('fullscreenchange', onBrowserFullScreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', onBrowserFullScreenChange);
      if (typeof unsubDesktop === 'function') unsubDesktop();
    };
  }, []);

  useEffect(() => {
    setNotifOpen(false);
    setMoreMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (notifOpen && notifWrapRef.current && !notifWrapRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
      if (
        moreMenuOpen &&
        moreMenuWrapRef.current &&
        !moreMenuWrapRef.current.contains(event.target)
      ) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [notifOpen, moreMenuOpen]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (moreMenuOpen) {
        event.preventDefault();
        setMoreMenuOpen(false);
        return;
      }
      if (notifOpen) {
        event.preventDefault();
        setNotifOpen(false);
        return;
      }
      if (isFullScreen && !event.defaultPrevented && !document.querySelector('.modal-backdrop')) {
        exitFullScreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullScreen, moreMenuOpen, notifOpen, exitFullScreen]);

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

  const visibleRoutes = isChef ? CHEF_NAV_ITEMS : ALL_ADMIN_ROUTES;
  const activeLiveOrdersCount = incomingNewCount + activeKitchenCount;
  const currentNav = visibleRoutes.find((item) => location.pathname.startsWith(item.to));
  const pageTitle = isChef
    ? 'Chef Live Orders'
    : currentNav
      ? currentNav.label
      : 'Owner Admin Control Center';

  const isSecondaryRouteActive =
    !isChef && SECONDARY_NAV_ITEMS.some((item) => location.pathname.startsWith(item.to));

  const handleLogout = async () => {
    await logout();
    navigate(isChef ? '/chef/login' : '/login', { replace: true });
  };

  return (
    <div
      className={`admin-shell ${isHomeDashboardRoute ? 'admin-shell--home-compact' : ''} ${
        isFullScreen ? 'admin-shell--fullscreen' : ''
      }`}
    >
      <div className="admin-workspace">
        <header className="admin-topbar no-print">
          <div className="admin-topbar__left">
            <Link
              to={isChef ? '/kitchen' : '/dashboard'}
              className="admin-topbar__brand"
              title="ALTHAF FOOD COURT"
              aria-label="ALTHAF FOOD COURT Home"
            >
              <BrandLogo size="xs" showWordmark={false} />
            </Link>

            <h1 className="admin-topbar__title">{pageTitle}</h1>

            {!isChef ? (
              <nav className="admin-top-tabs" aria-label="Primary Admin Navigation">
                {PRIMARY_TOP_TABS.map((tab) => {
                  const TabIcon = tab.icon;
                  const badge = tab.to === '/orders' ? activeLiveOrdersCount : 0;
                  return (
                    <NavLink
                      key={tab.to}
                      to={tab.to}
                      title={tab.title || tab.label}
                      className={({ isActive }) =>
                        `admin-top-tab ${isActive ? 'admin-top-tab--active' : ''}`
                      }
                    >
                      <TabIcon size={15} />
                      <span>{tab.label}</span>
                      {badge > 0 ? <span className="admin-top-tab__badge">{badge}</span> : null}
                    </NavLink>
                  );
                })}
              </nav>
            ) : (
              <nav className="admin-top-tabs" aria-label="Chef Navigation">
                {CHEF_NAV_ITEMS.map((tab) => {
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
                      {activeKitchenCount > 0 ? (
                        <span className="admin-top-tab__badge">{activeKitchenCount}</span>
                      ) : null}
                    </NavLink>
                  );
                })}
              </nav>
            )}
          </div>

          <div className="admin-topbar__right">
            {!isChef ? (
              <div className="admin-topbar__popover-anchor" ref={notifWrapRef}>
                <button
                  type="button"
                  className={`btn btn-sm admin-util-btn ${
                    activeNotifications.some((n) => n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY)
                      ? 'btn-danger'
                      : activeNotifications.length > 0
                        ? 'btn-primary'
                        : 'btn-outline'
                  }`}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setNotifOpen((cur) => !cur);
                  }}
                  title={`Workflow Alerts (${activeNotifications.length})`}
                  aria-label="In-App Workflow Notifications"
                  aria-expanded={notifOpen}
                >
                  <Bell size={14} />
                  <span className="admin-util-hide-compact">Alerts</span>
                  <span>({activeNotifications.length})</span>
                </button>

                {notifOpen ? (
                  <div
                    className="card admin-topbar-popover admin-topbar-popover--alerts"
                    role="dialog"
                    aria-label="Admin Workflow Notifications"
                  >
                    <div className="admin-topbar-popover__head">
                      <strong>Workflow Alerts ({activeNotifications.length})</strong>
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
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 6,
                                  marginBottom: 4,
                                }}
                              >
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
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  marginTop: 6,
                                  gap: 6,
                                  flexWrap: 'wrap',
                                }}
                              >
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

            {isChef && activeKitchenCount > 0 ? (
              <Link
                to="/kitchen"
                className="badge badge-silver admin-status-chip"
                title={`${activeKitchenCount} orders in kitchen`}
              >
                <Bell size={12} />
                <span>{activeKitchenCount} KITCHEN</span>
              </Link>
            ) : null}

            <span
              className={`badge admin-db-badge ${
                health?.dbConnected ? 'badge-available' : 'badge-unavailable'
              }`}
              title={health?.dbConnected ? 'MongoDB Atlas Connected' : 'MongoDB Disconnected'}
            >
              <span
                className={`admin-db-dot ${
                  health?.dbConnected ? 'admin-db-dot--ok' : 'admin-db-dot--err'
                }`}
                aria-hidden="true"
              />
              <span className="admin-db-text-long">MongoDB </span>
              <span>{health?.dbConnected ? 'Live' : 'Offline'}</span>
            </span>

            <button
              type="button"
              className="btn btn-outline btn-sm admin-util-btn"
              onClick={() => refreshAllData({ notify: true })}
              disabled={loadingData}
              title="Refresh from MongoDB Atlas backend API"
            >
              <RefreshCw size={13} className={loadingData ? 'spin' : undefined} />
              <span>{loadingData ? 'Sync...' : 'Sync'}</span>
            </button>

            {!isChef ? (
              <button
                type="button"
                className={`btn btn-sm admin-util-btn ${
                  user.billingDisplayConfigured ? 'btn-outline' : 'btn-primary'
                }`}
                onClick={() => setStaffNameModalOpen(true)}
                title="Set your session Billed By name for Takeaway bills"
              >
                <UserCheck size={13} />
                <span>
                  {user.billingDisplayConfigured ? user.billingDisplayName : 'Set Billed By'}
                </span>
              </button>
            ) : null}

            {!isChef ? (
              <div className="admin-topbar__popover-anchor" ref={moreMenuWrapRef}>
                <button
                  type="button"
                  className={`btn btn-sm admin-util-btn ${
                    isSecondaryRouteActive || moreMenuOpen ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => {
                    setNotifOpen(false);
                    setMoreMenuOpen((cur) => !cur);
                  }}
                  title="Operations Pages & Customer Sites"
                  aria-label="More Operations & Customer Sites"
                  aria-expanded={moreMenuOpen}
                >
                  <LayoutGrid size={13} />
                  <span>More</span>
                  <ChevronDown size={12} />
                </button>

                {moreMenuOpen ? (
                  <div
                    className="card admin-topbar-popover admin-topbar-popover--utility"
                    role="dialog"
                    aria-label="Operations & External Sites"
                  >
                    <div className="admin-topbar-popover__head">
                      <div>
                        <strong>Operations & Tools</strong>
                        <div className="admin-utility-user">Signed in: {user.adminId}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setMoreMenuOpen(false)}
                        aria-label="Close menu"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="admin-utility-section">
                      <div className="admin-utility-section__label">Pages & Management</div>
                      <nav className="admin-utility-list" aria-label="Additional Admin Pages">
                        {SECONDARY_NAV_ITEMS.map((item) => {
                          const Icon = item.icon;
                          const badge = item.to === '/kitchen' ? activeKitchenCount : 0;
                          return (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              onClick={() => setMoreMenuOpen(false)}
                              className={({ isActive }) =>
                                `admin-utility-link ${isActive ? 'admin-utility-link--active' : ''}`
                              }
                            >
                              <span className="admin-utility-link__left">
                                <Icon size={15} />
                                <span>{item.label}</span>
                              </span>
                              {badge > 0 ? <span className="admin-utility-pill">{badge}</span> : null}
                            </NavLink>
                          );
                        })}
                      </nav>
                    </div>

                    <div className="admin-utility-section">
                      <div className="admin-utility-section__label">Customer & Public Sites</div>
                      <div className="admin-utility-list">
                        {orderingUrlResolution.isValid ? (
                          <a
                            href={orderingUrlResolution.baseOrderUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setMoreMenuOpen(false)}
                            className="admin-utility-link"
                          >
                            <span className="admin-utility-link__left">
                              <ExternalLink size={15} />
                              <span>Customer Ordering Site</span>
                            </span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            title={orderingUrlResolution.errorMessage}
                            className="admin-utility-link admin-utility-link--disabled"
                          >
                            <span className="admin-utility-link__left">
                              <ExternalLink size={15} />
                              <span>Ordering URL Not Set</span>
                            </span>
                          </button>
                        )}

                        {availabilityUrlResolution.baseAvailabilityUrl ? (
                          <a
                            href={availabilityUrlResolution.baseAvailabilityUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setMoreMenuOpen(false)}
                            className="admin-utility-link"
                          >
                            <span className="admin-utility-link__left">
                              <ExternalLink size={15} />
                              <span>Public Availability Site</span>
                            </span>
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              className={`btn btn-sm admin-util-btn ${
                isFullScreen ? 'btn-primary' : 'btn-outline'
              } admin-fullscreen-btn`}
              onClick={handleToggleFullScreen}
              title={isFullScreen ? 'Exit Full Screen (Esc)' : 'Full Desktop Screen (F11)'}
              aria-label={isFullScreen ? 'Exit Full Screen' : 'Full Desktop Screen'}
              aria-pressed={isFullScreen}
            >
              {isFullScreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              <span className="admin-fullscreen-btn__label">
                {isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-outline btn-sm admin-util-btn admin-logout-btn"
              onClick={handleLogout}
              title={`Logout (${user.adminId})`}
              aria-label={`Logout (${user.adminId})`}
            >
              <LogOut size={13} />
              <span>Logout</span>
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
      {!isChef ? (
        <StaffSessionNameModal
          open={staffNameModalOpen}
          onClose={() => setStaffNameModalOpen(false)}
          allowDismiss
        />
      ) : null}
    </div>
  );
}
