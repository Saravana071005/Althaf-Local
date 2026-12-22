import React, { useEffect, useMemo, useState } from 'react';
import { LiveHmsTimer, LiveShortDuration, useSharedNowMs } from '../components/LiveTimers';
import { Link } from 'react-router-dom';
import {
  UtensilsCrossed,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ClipboardList,
  Clock,
  CheckCheck,
  IndianRupee,
  Flame,
  Search,
  RefreshCw,
  Wifi,
  WifiOff,
  Check,
  Info,
  X,
  Ban,
  CreditCard,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import { AVAILABILITY, isOrderBlockedAvailability } from '../../../../shared/constants/availability.js';
import {
  CHEF_VISIBLE_STATUSES,
  deriveOrderItemStatus,
  ITEM_STATUS,
  ITEM_STATUS_LABELS,
  normalizeOrderStatus,
  NOTIFICATION_TYPES,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import { PAYMENT_STATUS } from '../../../../shared/constants/payment.js';
import {
  formatCurrency,
  formatOrderDate,
  formatOrderDateTime,
  formatOrderTime,
  formatTableLabel,
  resolveImageUrl,
} from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import { AvailabilityBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

function formatDurationHMS(ms) {
  const safeSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getLocalDateKey(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatWaitDurationShort(ms) {
  const safeSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function getItemPillStyle(status, isDelayed = false) {
  if (isDelayed && status === ITEM_STATUS.READY) {
    return { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' };
  }
  if (status === ITEM_STATUS.READY) {
    return { background: '#dcfce7', color: '#15803d', border: '1px solid #86efac' };
  }
  if (status === ITEM_STATUS.PREPARING) {
    return { background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' };
  }
  if (status === ITEM_STATUS.SERVED) {
    return { background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd' };
  }
  if (status === ITEM_STATUS.CONFIRMED) {
    return { background: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe' };
  }
  return { background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' };
}

function getKitchenSubLabel(orderStatus) {
  if (orderStatus === ORDER_STATUS.READY) return 'Kitchen: Ready to Serve';
  if (orderStatus === ORDER_STATUS.PREPARING) return 'Kitchen: Preparing';
  if (orderStatus === ORDER_STATUS.ACCEPTED) return 'Kitchen: Queued';
  return '';
}

function computeOrderTiming(order, nowMs) {
  const status = order.orderStatus;
  const startIso =
    order.createdAt || order.kitchenSentAt || order.acceptedAt || order.updatedAt;
  const startMs = Date.parse(startIso);

  const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
  const isCancelledOrRejected =
    status === ORDER_STATUS.CANCELLED || status === ORDER_STATUS.REJECTED;
  const isServed = status === ORDER_STATUS.SERVED || status === ORDER_STATUS.COMPLETED;

  // Overall order timer keeps running until payment is verified or session is closed
  const isTerminal = isCancelledOrRejected || Boolean(order.sessionClosedAt) || (isServed && isPaid);

  const endIso = isCancelledOrRejected
    ? order.cancelledAt || order.rejectedAt || null
    : order.sessionClosedAt || (isServed && isPaid ? order.paidAt || order.servedAt : null);

  const endMs = endIso ? Date.parse(endIso) : null;
  const effectiveNow = isTerminal && Number.isFinite(endMs) ? endMs : nowMs;
  const elapsedMs = Number.isFinite(startMs) ? Math.max(0, effectiveNow - startMs) : 0;

  return {
    startIso,
    elapsedFormatted: formatDurationHMS(elapsedMs),
    isAwaitingAcceptance: [ORDER_STATUS.NEW, ORDER_STATUS.PENDING].includes(status),
    isAwaitingPayment: isServed && !isPaid && !order.sessionClosedAt,
    isTerminal,
    endIso,
  };
}

function FoodSnapshotTooltip({ order, onClose, thresholdMinutes = 8 }) {
  const nowMs = useSharedNowMs(Boolean(order));
  if (!order) return null;
  const thresholdMs = Math.max(1, Number(thresholdMinutes || 8)) * 60 * 1000;
  return (
    <div className="food-tooltip-card" role="dialog" aria-label={`Order ${order.orderCode} food details`}>
      <div className="food-tooltip-card__head">
        <strong>
          {order.orderCode} • {formatTableLabel(order.tableNumber, order.orderType)}
        </strong>
        {onClose ? (
          <button
            type="button"
            className="modal-close-btn"
            style={{ width: 24, height: 24 }}
            onClick={onClose}
            aria-label="Close food details"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      <div className="food-tooltip-card__list">
        {(order.items || []).map((item, idx) => {
          const qty = Number(item.quantity || 1);
          const unitPrice = Number(item.unitPrice || 0);
          const itemTotal = Number(item.finalLineTotal ?? item.lineTotal ?? unitPrice * qty);
          const itemSt = deriveOrderItemStatus(item, order.orderStatus);
          const readyMs = item.kitchenReadyAt ? Date.parse(item.kitchenReadyAt) : NaN;
          const servedMs = item.servedAt ? Date.parse(item.servedAt) : NaN;
          const waitMs = Number.isFinite(readyMs)
            ? Math.max(0, (Number.isFinite(servedMs) ? servedMs : nowMs) - readyMs)
            : 0;
          const isDelayed =
            Boolean(item.delayExceeded) ||
            (itemSt === ITEM_STATUS.READY && Number.isFinite(readyMs) && waitMs >= thresholdMs);
          return (
            <div key={`${item.itemId || item.productId || idx}-${idx}`} className="food-tooltip-card__item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 700, color: 'var(--brand-navy)' }}>
                  {item.productName} × {qty}
                </span>
                <span
                  style={{
                    ...getItemPillStyle(itemSt, isDelayed),
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '0.1rem 0.42rem',
                    borderRadius: 999,
                  }}
                >
                  {isDelayed && itemSt === ITEM_STATUS.READY ? 'DELAYED' : ITEM_STATUS_LABELS[itemSt] || itemSt}
                </span>
              </div>
              <div className="food-tooltip-card__meta">
                <span>Price: <strong>{formatCurrency(unitPrice)}</strong></span>
                <span>Total: <strong>{formatCurrency(itemTotal)}</strong></span>
              </div>
              <div style={{ fontSize: '0.69rem', color: isDelayed ? '#b91c1c' : 'var(--text-secondary)', marginTop: 2 }}>
                {item.kitchenReadyAt ? `Ready: ${formatOrderTime(item.kitchenReadyAt)}` : 'Not Ready yet'}
                {item.servedAt ? ` • Served: ${formatOrderTime(item.servedAt)}` : ''}
                {Number.isFinite(readyMs) ? ` • Wait: ${formatWaitDurationShort(waitMs)}` : ''}
              </div>
            </div>
          );
        })}
      </div>

      {order.customerNote ? (
        <div className="food-tooltip-card__note">
          Note: {order.customerNote}
        </div>
      ) : null}

      <div className="food-tooltip-card__foot">
        <span>Total ({(order.items || []).reduce((s, i) => s + Number(i.quantity || 1), 0)} items)</span>
        <strong>{formatCurrency(order.totalAmount)}</strong>
      </div>
    </div>
  );
}

const LIVE_STATUS_FILTERS = [
  { key: 'ALL', label: 'All Orders' },
  { key: 'PENDING', label: 'Pending Acceptance' },
  { key: 'ACCEPTED', label: 'Order Accepted – Sent to Kitchen' },
  { key: 'SERVED', label: 'Served' },
  { key: 'PAID', label: 'Paid' },
  { key: 'ACTIVE_ONLY', label: 'Active Workflow Only' },
];

export default function DashboardPage() {
  const {
    products,
    categories,
    orders,
    settings,
    activeNotifications = [],
    acknowledgeNotification,
    loadingData,
    realtimeStatus,
    lastSyncedAt,
    refreshAllData,
    updateOrderStatus,
    markOrderPaid,
    showToast,
  } = useAdmin();

  const servingThresholdMinutes = Number(settings?.servingDelayThresholdMinutes || 8);

  // Integrated drilldown panel: null | 'REVENUE' | 'PRODUCTS_ALL' | 'PRODUCTS_AVAILABLE' | 'PRODUCTS_LIMITED' | 'PRODUCTS_UNAVAILABLE'
  const [activeDrilldown, setActiveDrilldown] = useState(null);

  // Live Orders table controls
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [orderSearch, setOrderSearch] = useState('');
  const [dateFilterMode, setDateFilterMode] = useState('ALL'); // 'ALL' | 'TODAY' | 'YESTERDAY' | 'CUSTOM'
  const [customDate, setCustomDate] = useState(() => getLocalDateKey(new Date().toISOString()));
  const [orderSortMode, setOrderSortMode] = useState('ACTIVE_FIRST'); // 'ACTIVE_FIRST' | 'NEWEST'
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersPageSize, setOrdersPageSize] = useState(20);

  // Hover & tap product snapshot popovers
  const [hoveredOrderId, setHoveredOrderId] = useState(null);
  const [pinnedFoodOrder, setPinnedFoodOrder] = useState(null);

  // Action busy guard & reject confirm modal
  const [busyOrderId, setBusyOrderId] = useState('');
  const [rejectConfirmOrder, setRejectConfirmOrder] = useState(null);

  const normalizedOrders = useMemo(
    () =>
      orders.map((o) => ({
        ...o,
        orderType: o.orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINING',
        orderStatus: normalizeOrderStatus(o.orderStatus, o.paymentStatus),
      })),
    [orders]
  );

  const stats = useMemo(() => {
    const totalProducts = products.length;
    const availableProducts = products.filter(
      (p) => p.availability === AVAILABILITY.AVAILABLE
    ).length;
    const limitedProducts = products.filter(
      (p) => p.availability === AVAILABILITY.LIMITED
    ).length;
    const unavailableProducts = products.filter((p) =>
      isOrderBlockedAvailability(p.availability)
    ).length;

    const awaitingAcceptanceOrders = normalizedOrders.filter((o) =>
      [ORDER_STATUS.NEW, ORDER_STATUS.PENDING].includes(o.orderStatus)
    ).length;
    const activeKitchenOrders = normalizedOrders.filter((o) =>
      CHEF_VISIBLE_STATUSES.includes(o.orderStatus)
    ).length;
    const pendingOrders = awaitingAcceptanceOrders + activeKitchenOrders;

    const completedOrders = normalizedOrders.filter(
      (o) => o.orderStatus === ORDER_STATUS.SERVED || o.orderStatus === ORDER_STATUS.COMPLETED
    ).length;

    const nonCancelled = normalizedOrders.filter(
      (o) => o.orderStatus !== ORDER_STATUS.CANCELLED && o.orderStatus !== ORDER_STATUS.REJECTED
    );

    const paidOrders = nonCancelled.filter((o) => o.paymentStatus === PAYMENT_STATUS.PAID);
    const unpaidOrders = nonCancelled.filter((o) => o.paymentStatus !== PAYMENT_STATUS.PAID);

    const todayKey = getLocalDateKey(new Date().toISOString());
    const paidRevenue = paidOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const todayPaidRevenue = paidOrders
      .filter((o) => getLocalDateKey(o.paidAt || o.createdAt) === todayKey)
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const pendingRevenue = unpaidOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    return {
      totalProducts,
      availableProducts,
      limitedProducts,
      unavailableProducts,
      totalOrders: normalizedOrders.length,
      pendingOrders,
      awaitingAcceptanceOrders,
      activeOrders: activeKitchenOrders,
      completedOrders,
      paidOrdersCount: paidOrders.length,
      unpaidOrdersCount: unpaidOrders.length,
      paidRevenue,
      todayPaidRevenue,
      pendingRevenue,
      totalRevenue: paidRevenue,
    };
  }, [products, normalizedOrders]);

  const drilldownProducts = useMemo(() => {
    if (!activeDrilldown || activeDrilldown === 'REVENUE') return [];
    if (activeDrilldown === 'PRODUCTS_AVAILABLE') {
      return products.filter((p) => p.availability === AVAILABILITY.AVAILABLE);
    }
    if (activeDrilldown === 'PRODUCTS_LIMITED') {
      return products.filter((p) => p.availability === AVAILABILITY.LIMITED);
    }
    if (activeDrilldown === 'PRODUCTS_UNAVAILABLE') {
      return products.filter((p) => isOrderBlockedAvailability(p.availability));
    }
    return products;
  }, [products, activeDrilldown]);

  const paidOrdersBreakdown = useMemo(
    () =>
      normalizedOrders.filter(
        (o) =>
          o.orderStatus !== ORDER_STATUS.CANCELLED &&
          o.orderStatus !== ORDER_STATUS.REJECTED &&
          o.paymentStatus === PAYMENT_STATUS.PAID
      ),
    [normalizedOrders]
  );

  const filteredLiveOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    const todayDate = new Date();
    const todayKey = getLocalDateKey(todayDate.toISOString());
    const yestDate = new Date(todayDate);
    yestDate.setDate(yestDate.getDate() - 1);
    const yesterdayKey = getLocalDateKey(yestDate.toISOString());

    const list = normalizedOrders.filter((order) => {
      if (orderStatusFilter === 'PENDING') {
        if (![ORDER_STATUS.NEW, ORDER_STATUS.PENDING].includes(order.orderStatus)) {
          return false;
        }
      } else if (orderStatusFilter === 'ACCEPTED') {
        if (!CHEF_VISIBLE_STATUSES.includes(order.orderStatus)) {
          return false;
        }
      } else if (orderStatusFilter === 'SERVED') {
        if (
          order.orderStatus !== ORDER_STATUS.SERVED &&
          order.orderStatus !== ORDER_STATUS.COMPLETED
        ) {
          return false;
        }
      } else if (orderStatusFilter === 'PAID') {
        if (order.paymentStatus !== PAYMENT_STATUS.PAID) {
          return false;
        }
      } else if (orderStatusFilter === 'ACTIVE_ONLY') {
        if (
          ![ORDER_STATUS.NEW, ORDER_STATUS.PENDING, ...CHEF_VISIBLE_STATUSES].includes(
            order.orderStatus
          ) &&
          order.paymentStatus === PAYMENT_STATUS.PAID
        ) {
          return false;
        }
        if (
          [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(order.orderStatus)
        ) {
          return false;
        }
      }

      if (dateFilterMode !== 'ALL') {
        const orderKey = getLocalDateKey(order.createdAt);
        if (dateFilterMode === 'TODAY' && orderKey !== todayKey) return false;
        if (dateFilterMode === 'YESTERDAY' && orderKey !== yesterdayKey) return false;
        if (dateFilterMode === 'CUSTOM' && customDate && orderKey !== customDate) return false;
      }

      if (q) {
        const tableStr = formatTableLabel(order.tableNumber, order.orderType).toLowerCase();
        const hit =
          String(order.orderCode || '').toLowerCase().includes(q) ||
          tableStr.includes(q) ||
          String(order.tableNumber || '').includes(q) ||
          String(order.assignedWaiterId || '').toLowerCase().includes(q) ||
          String(order.assignedWaiterName || '').toLowerCase().includes(q) ||
          String(order.customerName || '').toLowerCase().includes(q) ||
          (order.items || []).some((it) => String(it.productName || '').toLowerCase().includes(q));
        if (!hit) return false;
      }

      return true;
    });

    const isOrderStillLive = (ord) =>
      [ORDER_STATUS.NEW, ORDER_STATUS.PENDING, ...CHEF_VISIBLE_STATUSES].includes(
        ord.orderStatus
      ) ||
      (ord.paymentStatus !== PAYMENT_STATUS.PAID &&
        ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(ord.orderStatus));

    return [...list].sort((a, b) => {
      if (orderSortMode === 'ACTIVE_FIRST') {
        const liveDiff = (isOrderStillLive(b) ? 1 : 0) - (isOrderStillLive(a) ? 1 : 0);
        if (liveDiff !== 0) return liveDiff;
      }
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }, [normalizedOrders, orderStatusFilter, dateFilterMode, customDate, orderSearch, orderSortMode]);

  useEffect(() => {
    setOrdersPage(1);
  }, [orderStatusFilter, orderSearch, dateFilterMode, customDate, orderSortMode, ordersPageSize]);

  const totalOrderPages =
    ordersPageSize === 'ALL'
      ? 1
      : Math.max(1, Math.ceil(filteredLiveOrders.length / Number(ordersPageSize)));
  const safeOrderPage = Math.min(ordersPage, totalOrderPages);

  const visibleLiveOrders = useMemo(() => {
    if (ordersPageSize === 'ALL') return filteredLiveOrders;
    const size = Number(ordersPageSize);
    const start = (safeOrderPage - 1) * size;
    return filteredLiveOrders.slice(start, start + size);
  }, [filteredLiveOrders, safeOrderPage, ordersPageSize]);

  const focusLiveOrdersFilter = (filterKey) => {
    setOrderStatusFilter(filterKey);
    setActiveDrilldown(null);
    const el = document.getElementById('home-live-orders-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleAcceptOrder = async (order) => {
    if (busyOrderId === order._id) return;
    setBusyOrderId(order._id);
    try {
      await updateOrderStatus(order._id, ORDER_STATUS.ACCEPTED);
    } catch (err) {
      showToast(err.message || 'Unable to accept order.', 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleMarkServed = async (order) => {
    if (busyOrderId === order._id) return;
    setBusyOrderId(order._id);
    try {
      await updateOrderStatus(order._id, ORDER_STATUS.SERVED);
    } catch (err) {
      showToast(err.message || 'Unable to mark order served.', 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleVerifyPaid = async (order) => {
    if (busyOrderId === order._id) return;
    setBusyOrderId(order._id);
    try {
      await markOrderPaid(order._id);
    } catch (err) {
      showToast(err.message || 'Unable to confirm verified payment.', 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectConfirmOrder || busyOrderId) return;
    setBusyOrderId(rejectConfirmOrder._id);
    try {
      await updateOrderStatus(rejectConfirmOrder._id, ORDER_STATUS.REJECTED);
      setRejectConfirmOrder(null);
    } catch (err) {
      showToast(err.message || 'Unable to reject order.', 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  const renderOrderStatusColumn = (order) => {
    const st = order.orderStatus;
    const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
    const isKitchenStage = CHEF_VISIBLE_STATUSES.includes(st);
    const isServed = st === ORDER_STATUS.SERVED || st === ORDER_STATUS.COMPLETED;
    const isCancelledOrRejected =
      st === ORDER_STATUS.CANCELLED || st === ORDER_STATUS.REJECTED;
    const isAwaitingAccept = st === ORDER_STATUS.NEW || st === ORDER_STATUS.PENDING;

    return (
      <div className="live-status-stack">
        {isAwaitingAccept ? (
          <span className="live-status-pill live-status-pill--pending">
            <Clock size={12} /> AWAITING KITCHEN ACCEPTANCE
          </span>
        ) : null}

        {isKitchenStage ? (
          <>
            <span className="live-status-pill live-status-pill--accepted">
              <Flame size={12} /> ORDER ACCEPTED – SENT TO KITCHEN
            </span>
            <span className="live-status-subpill">{getKitchenSubLabel(st)}</span>
          </>
        ) : null}

        {isServed ? (
          <span className="live-status-pill live-status-pill--served">
            <CheckCheck size={12} /> {isPaid ? 'SERVED & CLOSED' : 'ALL SERVED • AWAITING PAYMENT'}
          </span>
        ) : null}

        {isCancelledOrRejected ? (
          <>
            <span className="live-status-pill live-status-pill--rejected">
              <Ban size={12} /> {st}
            </span>
            {order.cancelledReason ? (
              <span className="live-status-subpill" title={order.cancelledReason}>
                {order.cancelledReason}
              </span>
            ) : null}
          </>
        ) : null}

        {!isCancelledOrRejected ? (
          isPaid ? (
            <span className="live-status-pill live-status-pill--paid">
              <CheckCircle2 size={12} /> PAID ({order.paymentMethod || 'VERIFIED'})
            </span>
          ) : (
            <span className="live-status-subpill live-status-subpill--unpaid">
              Payment Pending ({order.paymentMethod || 'CASH'})
            </span>
          )
        ) : null}
      </div>
    );
  };

  return (
    <div className="home-dashboard-wrap">
      {/* TOP ROW — TWO MAIN CARDS: TOP LEFT Pending Orders, TOP RIGHT Total Orders */}
      <div className="home-top-pair-grid">
        <button
          type="button"
          className={`card kpi-card kpi-card--hero-left kpi-card--interactive ${
            orderStatusFilter === 'ACTIVE_ONLY' || orderStatusFilter === 'PENDING'
              ? 'kpi-card--selected'
              : ''
          }`}
          onClick={() => focusLiveOrdersFilter(stats.awaitingAcceptanceOrders > 0 ? 'PENDING' : 'ACTIVE_ONLY')}
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Pending Orders</span>
            <span className="kpi-card__icon" style={{ background: '#ffedd5', color: '#c2410c' }}>
              <Clock size={19} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.pendingOrders}</div>
          <div className="kpi-card__sub">
            {stats.awaitingAcceptanceOrders} awaiting accept • {stats.activeOrders} active in kitchen
          </div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--hero-right kpi-card--interactive ${
            orderStatusFilter === 'ALL' ? 'kpi-card--selected' : ''
          }`}
          onClick={() => focusLiveOrdersFilter('ALL')}
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Total Orders</span>
            <span className="kpi-card__icon">
              <ClipboardList size={19} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.totalOrders}</div>
          <div className="kpi-card__sub">
            {stats.completedOrders} served/completed • {stats.paidOrdersCount} paid
          </div>
        </button>
      </div>

      {/* SECONDARY SUMMARY: Order Performance + Revenue + Product Performance */}
      <div className="home-summary-grid">
        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${orderStatusFilter === 'SERVED' ? 'kpi-card--selected' : ''}`}
          onClick={() => focusLiveOrdersFilter('SERVED')}
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Completed Orders</span>
            <span className="kpi-card__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <CheckCheck size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.completedOrders}</div>
          <div className="kpi-card__sub">Served to dining tables</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${orderStatusFilter === 'ACCEPTED' ? 'kpi-card--selected' : ''}`}
          onClick={() => focusLiveOrdersFilter('ACCEPTED')}
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Active Orders</span>
            <span className="kpi-card__icon" style={{ background: '#dbeafe', color: '#1d4ed8' }}>
              <Flame size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.activeOrders}</div>
          <div className="kpi-card__sub">Accepted &amp; in kitchen workflow</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${activeDrilldown === 'REVENUE' ? 'kpi-card--selected' : ''}`}
          onClick={() => setActiveDrilldown((cur) => (cur === 'REVENUE' ? null : 'REVENUE'))}
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Revenue Summary (Paid)</span>
            <span className="kpi-card__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <IndianRupee size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{formatCurrency(stats.paidRevenue)}</div>
          <div className="kpi-card__sub">
            Today: {formatCurrency(stats.todayPaidRevenue)} • Pending: {formatCurrency(stats.pendingRevenue)}
          </div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${activeDrilldown === 'PRODUCTS_ALL' ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setActiveDrilldown((cur) => (cur === 'PRODUCTS_ALL' ? null : 'PRODUCTS_ALL'))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Total Products</span>
            <span className="kpi-card__icon">
              <UtensilsCrossed size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.totalProducts}</div>
          <div className="kpi-card__sub">Across {categories.length} categories</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${activeDrilldown === 'PRODUCTS_AVAILABLE' ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setActiveDrilldown((cur) =>
              cur === 'PRODUCTS_AVAILABLE' ? null : 'PRODUCTS_AVAILABLE'
            )
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Available Products</span>
            <span className="kpi-card__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <CheckCircle2 size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.availableProducts}</div>
          <div className="kpi-card__sub">Ready for dine-in ordering</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${activeDrilldown === 'PRODUCTS_LIMITED' ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setActiveDrilldown((cur) => (cur === 'PRODUCTS_LIMITED' ? null : 'PRODUCTS_LIMITED'))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Limited Stock</span>
            <span className="kpi-card__icon" style={{ background: '#ffedd5', color: '#c2410c' }}>
              <AlertTriangle size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.limitedProducts}</div>
          <div className="kpi-card__sub">Low inventory warning</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${activeDrilldown === 'PRODUCTS_UNAVAILABLE' ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setActiveDrilldown((cur) =>
              cur === 'PRODUCTS_UNAVAILABLE' ? null : 'PRODUCTS_UNAVAILABLE'
            )
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Unavailable Products</span>
            <span className="kpi-card__icon" style={{ background: '#fee2e2', color: '#b91c1c' }}>
              <XCircle size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{stats.unavailableProducts}</div>
          <div className="kpi-card__sub">Unavailable / Out of Stock</div>
        </button>
      </div>

      {/* INTEGRATED DRILLDOWN PANEL (Product Snapshot OR Verified Revenue Breakdown) */}
      {activeDrilldown ? (
        <section className="card home-drilldown-panel" aria-label="Dashboard Summary Details">
          <div className="home-drilldown-panel__head">
            <div>
              <strong style={{ color: 'var(--brand-navy)', fontSize: '1rem' }}>
                {activeDrilldown === 'REVENUE'
                  ? 'Verified Revenue & Payment Report'
                  : activeDrilldown === 'PRODUCTS_AVAILABLE'
                    ? `Available Products (${drilldownProducts.length})`
                    : activeDrilldown === 'PRODUCTS_LIMITED'
                      ? `Limited Stock Products (${drilldownProducts.length})`
                      : activeDrilldown === 'PRODUCTS_UNAVAILABLE'
                        ? `Unavailable / Out of Stock Products (${drilldownProducts.length})`
                        : `All Catalog Products (${drilldownProducts.length})`}
              </strong>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {activeDrilldown === 'REVENUE'
                  ? 'Counts only verified PAID records in MongoDB Atlas. Unpaid orders are separated as pending receivable.'
                  : 'Click Edit in Product Management to modify any dish.'}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              {activeDrilldown === 'REVENUE' ? (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => focusLiveOrdersFilter('PAID')}
                >
                  Filter Live Table: Paid Orders
                </button>
              ) : (
                <Link to="/products" className="btn btn-primary btn-sm">
                  <ExternalLink size={13} /> Open Product Management
                </Link>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveDrilldown(null)}
              >
                <X size={15} /> Close
              </button>
            </div>
          </div>

          {activeDrilldown === 'REVENUE' ? (
            <div className="home-revenue-breakdown">
              <div className="home-rev-stat">
                <span>Total Verified Paid Revenue</span>
                <strong>{formatCurrency(stats.paidRevenue)}</strong>
              </div>
              <div className="home-rev-stat">
                <span>Today&apos;s Paid Revenue</span>
                <strong>{formatCurrency(stats.todayPaidRevenue)}</strong>
              </div>
              <div className="home-rev-stat">
                <span>Completed Paid Orders</span>
                <strong>{stats.paidOrdersCount} orders</strong>
              </div>
              <div className="home-rev-stat">
                <span>Pending Payment Receivable</span>
                <strong style={{ color: '#c2410c' }}>
                  {formatCurrency(stats.pendingRevenue)} ({stats.unpaidOrdersCount} unpaid)
                </strong>
              </div>
              <div style={{ gridColumn: '1 / -1', marginTop: '0.25rem' }}>
                <div className="data-table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Table</th>
                        <th>Method</th>
                        <th>Paid At</th>
                        <th style={{ textAlign: 'right' }}>Verified Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paidOrdersBreakdown.slice(0, 15).map((ord) => (
                        <tr key={ord._id}>
                          <td><strong>{ord.orderCode}</strong></td>
                          <td>{formatTableLabel(ord.tableNumber, ord.orderType)}</td>
                          <td><span className="badge badge-navy">{ord.paymentMethod}</span></td>
                          <td style={{ fontSize: '0.8rem' }}>{formatOrderDateTime(ord.paidAt || ord.createdAt)}</td>
                          <td style={{ textAlign: 'right' }}><strong>{formatCurrency(ord.totalAmount)}</strong></td>
                        </tr>
                      ))}
                      {paidOrdersBreakdown.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                            No verified paid orders recorded yet.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="data-table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {drilldownProducts.map((p) => (
                    <tr key={p._id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                          {p.imageUrl ? (
                            <img
                              src={resolveImageUrl(p.imageUrl, API_BASE_URL)}
                              alt={p.productName}
                              style={{ width: 38, height: 30, borderRadius: 6, objectFit: 'cover' }}
                            />
                          ) : null}
                          <div>
                            <strong style={{ color: 'var(--brand-navy)' }}>{p.productName}</strong>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                              {p.productId}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>{p.categoryId?.name || '—'}</td>
                      <td><strong>{formatCurrency(p.price)}</strong></td>
                      <td><AvailabilityBadge availability={p.availability} /></td>
                    </tr>
                  ))}
                  {drilldownProducts.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                        No products in this status category.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* MAIN HOME SECTION: LIVE ORDERS CONTROL TABLE */}
      <section id="home-live-orders-section" className="card live-orders-panel">
        <div className="live-orders-panel__header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h2 className="live-orders-panel__title">LIVE ORDERS</h2>
              <span
                className={`badge ${
                  realtimeStatus === 'connected' ? 'badge-available' : 'badge-limited'
                }`}
              >
                {realtimeStatus === 'connected' ? <Wifi size={12} /> : <WifiOff size={12} />}
                {realtimeStatus === 'connected'
                  ? 'Live Sync Active'
                  : 'Reconnecting • Auto-Polling'}
              </span>
              {lastSyncedAt ? (
                <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  Synced {formatOrderTime(lastSyncedAt)}
                </span>
              ) : null}
            </div>
            <p className="live-orders-panel__sub">
              Real-time monitoring across Waiter submissions, Kitchen workflow, Serving &amp; Verified Payments. Hover or tap food items for snapshot prices.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => refreshAllData({ notify: true })}
              disabled={loadingData}
            >
              <RefreshCw size={14} /> {loadingData ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
        </div>

        {/* Search, Date & Status Filter Bar */}
        {activeNotifications.length > 0 ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
              padding: '0.75rem 0.9rem',
              marginBottom: '0.75rem',
              borderRadius: 'var(--radius-sm)',
              background: '#fffbeb',
              border: '1px solid #fde68a',
            }}
            aria-label="Active Delay and Payment Alerts"
          >
            {activeNotifications.map((n) => {
              const isDelay = n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY;
              return (
                <div
                  key={n._id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.6rem',
                    flexWrap: 'wrap',
                    padding: '0.45rem 0.65rem',
                    borderRadius: 6,
                    background: isDelay ? '#fef2f2' : '#FFFFFF',
                    border: `1px solid ${isDelay ? '#fecaca' : '#fde68a'}`,
                    fontSize: '0.82rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      className={`badge ${isDelay ? 'badge-unavailable' : 'badge-limited'}`}
                      style={{ fontSize: '0.68rem' }}
                    >
                      {n.title}
                    </span>
                    <strong style={{ color: 'var(--brand-navy)' }}>{n.message}</strong>
                    {isDelay && n.kitchenReadyAt ? (
                      <span style={{ color: '#b91c1c', fontWeight: 700, fontSize: '0.76rem' }}>
                        (Ready {formatOrderTime(n.kitchenReadyAt)} • <LiveShortDuration startIso={n.kitchenReadyAt} />)
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    {!n.acknowledgedByAdminAt ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => acknowledgeNotification(n._id).catch(() => {})}
                      >
                        Acknowledge
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="live-orders-filters">
          <div className="live-orders-filters__row">
            <div className="search-input-wrap" style={{ flex: '1 1 230px', maxWidth: 340 }}>
              <Search size={15} className="search-input-wrap__icon" />
              <input
                type="search"
                className="input-field search-input-wrap__input"
                placeholder="Search Order #, Table #, Dish, Waiter..."
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
              />
            </div>

            <select
              className="select-field"
              style={{ width: 'auto', minWidth: 140 }}
              value={dateFilterMode}
              onChange={(e) => setDateFilterMode(e.target.value)}
              aria-label="Filter orders by date"
            >
              <option value="ALL">All Dates</option>
              <option value="TODAY">Today</option>
              <option value="YESTERDAY">Yesterday</option>
              <option value="CUSTOM">Specific Date</option>
            </select>

            {dateFilterMode === 'CUSTOM' ? (
              <input
                type="date"
                className="input-field"
                style={{ width: 'auto' }}
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Custom order date"
              />
            ) : null}

            <select
              className="select-field"
              style={{ width: 'auto', minWidth: 165 }}
              value={orderSortMode}
              onChange={(e) => setOrderSortMode(e.target.value)}
              aria-label="Order sort priority"
            >
              <option value="ACTIVE_FIRST">Priority: Active First</option>
              <option value="NEWEST">Sort: Newest Created</option>
            </select>
          </div>

          <div className="live-orders-status-pills">
            {LIVE_STATUS_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`filter-pill ${orderStatusFilter === f.key ? 'filter-pill--active' : ''}`}
                onClick={() => setOrderStatusFilter(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Live Orders Table */}
        {filteredLiveOrders.length === 0 ? (
          <div style={{ padding: '1.5rem' }}>
            <EmptyState
              icon={ClipboardList}
              title="No matching orders"
              description="Try changing status or date filters to view live or historical orders."
              action={
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setOrderStatusFilter('ALL');
                    setOrderSearch('');
                    setDateFilterMode('ALL');
                  }}
                >
                  Show All Orders
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div className="live-orders-table-scroll">
              <table className="data-table live-orders-table">
                <thead>
                  <tr>
                    <th>Order Number</th>
                    <th>Table Number</th>
                    <th>Order Time</th>
                    <th>Food / Product Details</th>
                    <th>Order Status</th>
                    <th>Live Timer</th>
                    <th>End Time</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLiveOrders.map((order) => {
                    const renderNowMs = Date.now();
                    const timing = computeOrderTiming(order, renderNowMs);
                    const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
                    const isCancelledOrRejected =
                      order.orderStatus === ORDER_STATUS.CANCELLED ||
                      order.orderStatus === ORDER_STATUS.REJECTED;
                    const isAwaitingAccept =
                      order.orderStatus === ORDER_STATUS.NEW ||
                      order.orderStatus === ORDER_STATUS.PENDING;
                    const canMarkServed = CHEF_VISIBLE_STATUSES.includes(order.orderStatus);
                    const isHovered = hoveredOrderId === order._id;
                    const totalQty = (order.items || []).reduce(
                      (s, i) => s + Number(i.quantity || 1),
                      0
                    );
                    const thresholdMs = Math.max(1, Number(servingThresholdMinutes || 8)) * 60 * 1000;
                    const hasDelayedItem = (order.items || []).some((it) => {
                      const st = deriveOrderItemStatus(it, order.orderStatus);
                      if (it.delayExceeded) return true;
                      if (st === ITEM_STATUS.READY && it.kitchenReadyAt) {
                        return renderNowMs - Date.parse(it.kitchenReadyAt) >= thresholdMs;
                      }
                      return false;
                    });

                    return (
                      <tr
                        key={order._id}
                        className={
                          isAwaitingAccept
                            ? 'live-row--pending'
                            : CHEF_VISIBLE_STATUSES.includes(order.orderStatus) || timing.isAwaitingPayment
                              ? 'live-row--active'
                              : ''
                        }
                      >
                        {/* 1. Order Number */}
                        <td>
                          <strong style={{ color: 'var(--brand-navy)', fontSize: '0.94rem' }}>
                            {order.orderCode}
                          </strong>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            {order.submittedByRole === 'WAITER' || order.assignedWaiterName || order.assignedWaiterId
                              ? `Waiter: ${order.assignedWaiterName || order.assignedWaiterId || 'Staff'}${order.customerName ? ` • ${order.customerName}` : order.customerMobile ? ` • ${order.customerMobile}` : ''}`
                              : order.customerName || order.customerMobile || 'Guest QR Order'}
                          </div>
                          {hasDelayedItem ? (
                            <div style={{ marginTop: 3 }}>
                              <span className="badge badge-unavailable" style={{ fontSize: '0.66rem' }}>
                                DELAY ALERT
                              </span>
                            </div>
                          ) : null}
                        </td>

                        {/* 2. Table Number */}
                        <td>
                          <span className="badge badge-navy" style={{ fontWeight: 700 }}>
                            {formatTableLabel(order.tableNumber, order.orderType)}
                          </span>
                          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--brand-navy)', marginTop: 3 }}>
                            {formatCurrency(order.totalAmount)}
                          </div>
                        </td>

                        {/* 3. Order Time (Registration Time) */}
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--brand-navy)', fontSize: '0.84rem' }}>
                            {formatOrderTime(order.createdAt)}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                            {formatOrderDate(order.createdAt)}
                          </div>
                        </td>

                        {/* 4. Individual Food Preparation & Serving Status Details */}
                        <td>
                          <div
                            className="food-cell-trigger"
                            onMouseEnter={() => setHoveredOrderId(order._id)}
                            onMouseLeave={() => setHoveredOrderId((cur) => (cur === order._id ? null : cur))}
                          >
                            <button
                              type="button"
                              className="food-cell-button"
                              onClick={() =>
                                setPinnedFoodOrder((cur) => (cur?._id === order._id ? null : order))
                              }
                              aria-label={`View food snapshot details for ${order.orderCode}`}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
                                {(order.items || []).map((item, idx) => {
                                  const itemSt = deriveOrderItemStatus(item, order.orderStatus);
                                  const readyMs = item.kitchenReadyAt ? Date.parse(item.kitchenReadyAt) : NaN;
                                  const servedMs = item.servedAt ? Date.parse(item.servedAt) : NaN;
                                  const waitMs = Number.isFinite(readyMs)
                                    ? Math.max(0, (Number.isFinite(servedMs) ? servedMs : renderNowMs) - readyMs)
                                    : 0;
                                  const isItemDelayed =
                                    Boolean(item.delayExceeded) ||
                                    (itemSt === ITEM_STATUS.READY && Number.isFinite(readyMs) && waitMs >= thresholdMs);
                                  return (
                                    <div
                                      key={idx}
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        gap: 6,
                                        fontSize: '0.76rem',
                                        flexWrap: 'wrap',
                                      }}
                                    >
                                      <span style={{ fontWeight: 700, color: 'var(--brand-navy)' }}>
                                        {item.productName} ×{item.quantity}
                                      </span>
                                      <span
                                        style={{
                                          ...getItemPillStyle(itemSt, isItemDelayed),
                                          fontSize: '0.67rem',
                                          fontWeight: 700,
                                          padding: '0.08rem 0.38rem',
                                          borderRadius: 999,
                                        }}
                                      >
                                        {ITEM_STATUS_LABELS[itemSt] || itemSt}
                                        {isItemDelayed ? ' • DELAY' : ''}
                                      </span>
                                      {item.kitchenReadyAt ? (
                                        <span style={{ fontSize: '0.68rem', color: isItemDelayed ? '#b91c1c' : 'var(--text-secondary)' }}>
                                          Ready {formatOrderTime(item.kitchenReadyAt)}
                                          {item.servedAt ? (
                                            ` • Served ${formatOrderTime(item.servedAt)} (${formatWaitDurationShort(waitMs)})`
                                          ) : (
                                            <LiveShortDuration startIso={item.kitchenReadyAt} prefix=" (" suffix=")" />
                                          )}
                                        </span>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                              <span className="food-cell-hint">
                                <Info size={12} /> {totalQty} item{totalQty === 1 ? '' : 's'} • Snapshot &amp; Prices
                              </span>
                            </button>

                            {isHovered ? (
                              <FoodSnapshotTooltip
                                order={order}
                                thresholdMinutes={servingThresholdMinutes}
                              />
                            ) : null}
                          </div>
                        </td>

                        {/* 5. Order Status */}
                        <td>{renderOrderStatusColumn(order)}</td>

                        {/* 6. Live Timer (HH:MM:SS isolated per-row timer) */}
                        <td>
                          <LiveHmsTimer
                            startIso={timing.startIso}
                            endIso={timing.endIso}
                            isTerminal={timing.isTerminal}
                            className={`live-timer-readout ${
                              timing.isTerminal
                                ? 'live-timer-readout--done'
                                : timing.isAwaitingAcceptance
                                  ? 'live-timer-readout--waiting'
                                  : 'live-timer-readout--running'
                            }`}
                          />
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            {timing.isTerminal
                              ? 'Finalized'
                              : timing.isAwaitingPayment
                                ? 'Awaiting payment'
                                : timing.isAwaitingAcceptance
                                  ? 'Wait time'
                                  : 'Active timer'}
                          </div>
                        </td>

                        {/* 7. End Time */}
                        <td>
                          {order.sessionClosedAt || timing.endIso ? (
                            <>
                              <div style={{ fontWeight: 700, color: 'var(--brand-navy)', fontSize: '0.82rem' }}>
                                {formatOrderTime(order.sessionClosedAt || timing.endIso)}
                              </div>
                              <div style={{ fontSize: '0.69rem', color: 'var(--text-secondary)' }}>
                                {isPaid && order.paidAt
                                  ? `Paid ${formatOrderTime(order.paidAt)}`
                                  : order.sessionClosedAt
                                    ? `Closed (${order.closedByRole === 'WAITER' ? 'Waiter' : 'Session'})`
                                    : formatOrderDate(timing.endIso)}
                              </div>
                            </>
                          ) : (
                            <div>
                              <span className="badge badge-silver" style={{ fontSize: '0.7rem' }}>
                                {isCancelledOrRejected ? 'Ended' : 'Pending Service'}
                              </span>
                              {isPaid && order.paidAt ? (
                                <div style={{ fontSize: '0.69rem', color: '#15803d', marginTop: 3, fontWeight: 600 }}>
                                  Paid {formatOrderTime(order.paidAt)}
                                </div>
                              ) : null}
                            </div>
                          )}
                        </td>

                        {/* 8. Actions */}
                        <td style={{ textAlign: 'right' }}>
                          <div className="live-actions-stack">
                            {isAwaitingAccept ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busyOrderId === order._id}
                                onClick={() => handleAcceptOrder(order)}
                              >
                                <Check size={13} />
                                {busyOrderId === order._id ? 'Accepting...' : 'ACCEPT ORDER'}
                              </button>
                            ) : null}

                            {canMarkServed ? (
                              <button
                                type="button"
                                className="btn btn-success btn-sm"
                                disabled={busyOrderId === order._id}
                                onClick={() => handleMarkServed(order)}
                              >
                                <CheckCheck size={13} /> Mark Served
                              </button>
                            ) : null}

                            {!isCancelledOrRejected && !isPaid ? (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                disabled={busyOrderId === order._id}
                                onClick={() => handleVerifyPaid(order)}
                              >
                                <CreditCard size={13} /> Verify Paid
                              </button>
                            ) : null}

                            {!isCancelledOrRejected && !timing.isTerminal ? (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={busyOrderId === order._id}
                                onClick={() => setRejectConfirmOrder(order)}
                              >
                                Reject
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer for Live & Historical Orders */}
            <div className="live-orders-pagination">
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Showing{' '}
                <strong>
                  {ordersPageSize === 'ALL'
                    ? `1–${filteredLiveOrders.length}`
                    : `${(safeOrderPage - 1) * Number(ordersPageSize) + 1}–${Math.min(
                        safeOrderPage * Number(ordersPageSize),
                        filteredLiveOrders.length
                      )}`}
                </strong>{' '}
                of <strong>{filteredLiveOrders.length}</strong> orders
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select
                  className="select-field"
                  style={{ width: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.8rem' }}
                  value={ordersPageSize}
                  onChange={(e) =>
                    setOrdersPageSize(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                  }
                  aria-label="Orders per page"
                >
                  <option value={20}>20 / page</option>
                  <option value={50}>50 / page</option>
                  <option value="ALL">Show All</option>
                </select>

                {ordersPageSize !== 'ALL' ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={safeOrderPage <= 1}
                      onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={14} /> Prev
                    </button>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--brand-navy)' }}>
                      Page {safeOrderPage} / {totalOrderPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={safeOrderPage >= totalOrderPages}
                      onClick={() => setOrdersPage((p) => Math.min(totalOrderPages, p + 1))}
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Tap-to-view Modal/Popover for Mobile & Click Details */}
      {pinnedFoodOrder ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPinnedFoodOrder(null);
          }}
        >
          <div style={{ width: '100%', maxWidth: 430 }}>
            <FoodSnapshotTooltip
              order={pinnedFoodOrder}
              thresholdMinutes={servingThresholdMinutes}
              onClose={() => setPinnedFoodOrder(null)}
            />
          </div>
        </div>
      ) : null}

      {/* Reject Order Confirmation */}
      <ConfirmDialog
        open={Boolean(rejectConfirmOrder)}
        title="Reject Active Order?"
        message={
          rejectConfirmOrder
            ? `Reject ${rejectConfirmOrder.orderCode} for ${formatTableLabel(
                rejectConfirmOrder.tableNumber,
                rejectConfirmOrder.orderType
              )}? Financial & order audit history will be preserved.`
            : ''
        }
        confirmLabel="Confirm Reject"
        variant="danger"
        onConfirm={handleConfirmReject}
        onCancel={() => {
          if (!busyOrderId) setRejectConfirmOrder(null);
        }}
      />
    </div>
  );
}
