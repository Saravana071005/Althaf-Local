import React, { useMemo, useRef, useState } from 'react';
import { LiveHmsTimer, LiveShortDuration, useSharedNowMs } from '../components/LiveTimers';
import { Link, useNavigate } from 'react-router-dom';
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
  Wifi,
  WifiOff,
  X,
  Ban,
  CreditCard,
  ExternalLink,
  ThumbsUp,
  Utensils,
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
  formatOrderSourceLabel,
  formatOrderTime,
  formatTableLabel,
  ORDER_SOURCE,
  resolveOrderSource,
} from '../../../../shared/utils/formatters.js';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import { AvailabilityBadge } from '../components/StatusBadges';
import TakeawayBillingPanel from '../components/TakeawayBillingPanel';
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

function getCompactStatusBadge(order) {
  const st = order.orderStatus;
  const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
  if (st === ORDER_STATUS.NEW || st === ORDER_STATUS.PENDING) {
    return {
      cls: 'live-status-pill--pending',
      icon: Clock,
      label: 'Awaiting Accept',
      title: 'Awaiting Kitchen Acceptance',
    };
  }
  if (st === ORDER_STATUS.READY) {
    return {
      cls: 'live-status-pill--accepted',
      icon: Flame,
      label: 'Kitchen Ready',
      title: 'Order Accepted – Kitchen Ready to Serve',
    };
  }
  if (st === ORDER_STATUS.PREPARING) {
    return {
      cls: 'live-status-pill--accepted',
      icon: Flame,
      label: 'Preparing',
      title: 'Order Accepted – Kitchen Preparing',
    };
  }
  if (st === ORDER_STATUS.ACCEPTED) {
    return {
      cls: 'live-status-pill--accepted',
      icon: Flame,
      label: 'Accepted • Queued',
      title: 'Order Accepted – Sent to Kitchen',
    };
  }
  if (st === ORDER_STATUS.SERVED || st === ORDER_STATUS.COMPLETED) {
    return {
      cls: 'live-status-pill--served',
      icon: CheckCheck,
      label: isPaid ? 'Served & Closed' : 'Served • Unpaid',
      title: isPaid ? 'Served & Closed' : 'All Served – Awaiting Payment',
    };
  }
  return {
    cls: 'live-status-pill--rejected',
    icon: Ban,
    label: st,
    title: order.cancelledReason || st,
  };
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

function FoodSnapshotTooltip({ order, onClose, thresholdMinutes = 8, listMaxHeight = 230 }) {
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

      <div className="food-tooltip-card__list" style={{ maxHeight: listMaxHeight }}>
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
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    padding: '0.08rem 0.4rem',
                    borderRadius: 999,
                    flexShrink: 0,
                  }}
                >
                  {isDelayed && itemSt === ITEM_STATUS.READY ? 'DELAYED' : ITEM_STATUS_LABELS[itemSt] || itemSt}
                </span>
              </div>
              <div className="food-tooltip-card__meta">
                <span>Price: <strong>{formatCurrency(unitPrice)}</strong></span>
                <span>Total: <strong>{formatCurrency(itemTotal)}</strong></span>
                {item.kitchenReadyAt ? (
                  <span style={{ color: isDelayed ? '#b91c1c' : 'var(--text-secondary)' }}>
                    Ready {formatOrderTime(item.kitchenReadyAt)}
                    {Number.isFinite(readyMs) ? ` (${formatWaitDurationShort(waitMs)})` : ''}
                  </span>
                ) : null}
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

function FoodCellTrigger({ order, thresholdMinutes, onPin, children }) {
  const triggerRef = useRef(null);
  const [popoverPos, setPopoverPos] = useState(null);

  const openPopover = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 1380;
    const vh = window.innerHeight || 860;
    const width = Math.min(340, Math.max(240, vw - 16));
    const itemCount = Math.max(1, (order?.items || []).length);
    const estimatedTooltipH = Math.min(vh - 24, 108 + itemCount * 56 + (order?.customerNote ? 36 : 0));
    const canPlaceLeftOfRail = rect.left >= width + 24;

    if (canPlaceLeftOfRail) {
      const left = Math.max(8, rect.left - width - 12);
      const top = Math.max(8, Math.min(rect.top - 10, vh - estimatedTooltipH - 12));
      setPopoverPos({
        left,
        top,
        bottom: undefined,
        width,
        listMaxHeight: Math.max(180, vh - 110),
      });
      return;
    }

    const left = Math.max(8, Math.min(rect.right - width, vw - width - 8));
    const spaceBelow = vh - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const placeAbove = spaceBelow < 240 && spaceAbove > spaceBelow;
    const maxH = Math.max(160, Math.min(420, placeAbove ? spaceAbove : spaceBelow));
    setPopoverPos({
      left,
      top: placeAbove ? undefined : rect.bottom + 4,
      bottom: placeAbove ? vh - rect.top + 4 : undefined,
      width,
      listMaxHeight: Math.max(120, maxH - 80),
    });
  };

  return (
    <div
      ref={triggerRef}
      className="food-cell-trigger"
      onMouseEnter={openPopover}
      onMouseLeave={() => setPopoverPos(null)}
    >
      <button
        type="button"
        className="food-cell-button"
        onClick={onPin}
        aria-label={`View food snapshot details for ${order.orderCode}`}
      >
        {children}
      </button>
      {popoverPos ? (
        <div
          className="food-tooltip-floating"
          style={{
            position: 'fixed',
            left: popoverPos.left,
            top: popoverPos.top,
            bottom: popoverPos.bottom,
            width: popoverPos.width,
            zIndex: 1100,
            pointerEvents: 'none',
          }}
        >
          <FoodSnapshotTooltip
            order={order}
            thresholdMinutes={thresholdMinutes}
            listMaxHeight={popoverPos.listMaxHeight}
          />
        </div>
      ) : null}
    </div>
  );
}

const LIVE_STATUS_FILTERS = [
  { key: 'ACTIVE', label: 'Active Orders' },
  { key: 'PENDING', label: 'Pending Orders' },
];

function isOrderActiveWorkflow(order) {
  const st = order.orderStatus;
  if (st === ORDER_STATUS.CANCELLED || st === ORDER_STATUS.REJECTED) {
    return false;
  }
  const isServed = st === ORDER_STATUS.SERVED || st === ORDER_STATUS.COMPLETED;
  if (isServed && order.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE) {
    return false;
  }
  const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
  if (isPaid && (isServed || Boolean(order.sessionClosedAt))) {
    return false;
  }
  return true;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const {
    products,
    categories,
    orders,
    settings,
    activeNotifications = [],
    acknowledgeNotification,
    realtimeStatus,
    updateOrderStatus,
    markOrderPaid,
    showToast,
  } = useAdmin();

  const servingThresholdMinutes = Number(settings?.servingDelayThresholdMinutes || 8);

  // Integrated drilldown panel: null | 'REVENUE' | 'PRODUCTS_ALL' | 'PRODUCTS_AVAILABLE' | 'PRODUCTS_LIMITED' | 'PRODUCTS_UNAVAILABLE'
  const [activeDrilldown, setActiveDrilldown] = useState(null);

  // Live Orders controls: only Active Orders, Pending Orders & Search
  const [orderStatusFilter, setOrderStatusFilter] = useState('ACTIVE');
  const [orderSearch, setOrderSearch] = useState('');

  // Tap product snapshot popover (hover is isolated per-row inside FoodCellTrigger)
  const [pinnedFoodOrder, setPinnedFoodOrder] = useState(null);

  // Action busy guard & reject/cancel confirm modal
  const [busyOrderId, setBusyOrderId] = useState('');
  const actionInFlightRef = useRef(new Set());
  const [confirmAction, setConfirmAction] = useState(null); // { order, targetStatus: 'REJECTED' | 'CANCELLED' }

  const normalizedOrders = useMemo(
    () =>
      orders.map((o) => ({
        ...o,
        orderType: o.orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINING',
        orderSource: resolveOrderSource(o),
        orderStatus: normalizeOrderStatus(o.orderStatus, o.paymentStatus),
      })),
    [orders]
  );

  const stats = useMemo(() => {
    let availableProducts = 0;
    let limitedProducts = 0;
    let unavailableProducts = 0;
    let activatedProducts = 0;
    let hiddenProducts = 0;
    let pendingProducts = 0;
    for (const p of products) {
      const isHidden = p.isVisible === false;
      const isBlocked = isOrderBlockedAvailability(p.availability);
      if (p.availability === AVAILABILITY.AVAILABLE) availableProducts += 1;
      else if (p.availability === AVAILABILITY.LIMITED) limitedProducts += 1;
      if (isBlocked) unavailableProducts += 1;
      if (!isHidden) activatedProducts += 1;
      else hiddenProducts += 1;
      if (isHidden || isBlocked) pendingProducts += 1;
    }

    let awaitingAcceptanceOrders = 0;
    let activeKitchenOrders = 0;
    let completedOrders = 0;
    let onlineOrdersCount = 0;
    let paidOrdersCount = 0;
    let unpaidOrdersCount = 0;
    let paidRevenue = 0;
    let todayPaidRevenue = 0;
    let pendingRevenue = 0;
    const todayKey = getLocalDateKey(new Date().toISOString());

    for (const o of normalizedOrders) {
      if (o.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE) {
        onlineOrdersCount += 1;
      }
      if (o.orderStatus === ORDER_STATUS.NEW || o.orderStatus === ORDER_STATUS.PENDING) {
        awaitingAcceptanceOrders += 1;
      } else if (CHEF_VISIBLE_STATUSES.includes(o.orderStatus)) {
        activeKitchenOrders += 1;
      }
      if (o.orderStatus === ORDER_STATUS.SERVED || o.orderStatus === ORDER_STATUS.COMPLETED) {
        completedOrders += 1;
      }
      if (o.orderStatus === ORDER_STATUS.CANCELLED || o.orderStatus === ORDER_STATUS.REJECTED) {
        continue;
      }
      const amt = Number(o.totalAmount || 0);
      if (o.paymentStatus === PAYMENT_STATUS.PAID) {
        paidOrdersCount += 1;
        paidRevenue += amt;
        if (getLocalDateKey(o.paidAt || o.createdAt) === todayKey) {
          todayPaidRevenue += amt;
        }
      } else {
        unpaidOrdersCount += 1;
        pendingRevenue += amt;
      }
    }

    return {
      totalProducts: products.length,
      availableProducts,
      limitedProducts,
      unavailableProducts,
      activatedProducts,
      hiddenProducts,
      pendingProducts,
      totalOrders: normalizedOrders.length,
      pendingOrders: awaitingAcceptanceOrders + activeKitchenOrders,
      awaitingAcceptanceOrders,
      activeOrders: activeKitchenOrders,
      completedOrders,
      onlineOrdersCount,
      paidOrdersCount,
      unpaidOrdersCount,
      paidRevenue,
      todayPaidRevenue,
      pendingRevenue,
      totalRevenue: paidRevenue,
    };
  }, [products, normalizedOrders]);

  const drilldownProducts = useMemo(() => {
    if (!activeDrilldown || activeDrilldown === 'REVENUE') return [];
    if (activeDrilldown === 'PRODUCTS_ACTIVATED') {
      return products.filter((p) => p.isVisible !== false);
    }
    if (activeDrilldown === 'PRODUCTS_PENDING') {
      return products.filter((p) => p.isVisible === false || isOrderBlockedAvailability(p.availability));
    }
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

  const liveFilterCounts = useMemo(() => {
    let active = 0;
    let pending = 0;
    for (const ord of normalizedOrders) {
      if (!isOrderActiveWorkflow(ord)) continue;
      active += 1;
      if (ord.orderStatus === ORDER_STATUS.NEW || ord.orderStatus === ORDER_STATUS.PENDING) {
        pending += 1;
      }
    }
    return { active, pending };
  }, [normalizedOrders]);

  const filteredLiveOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();

    const list = normalizedOrders.filter((order) => {
      if (!isOrderActiveWorkflow(order)) {
        return false;
      }

      if (orderStatusFilter === 'PENDING') {
        if (order.orderStatus !== ORDER_STATUS.NEW && order.orderStatus !== ORDER_STATUS.PENDING) {
          return false;
        }
      }

      if (q) {
        const tableStr = formatTableLabel(order.tableNumber, order.orderType, order.orderSource).toLowerCase();
        const sourceStr = formatOrderSourceLabel(order).toLowerCase();
        const hit =
          String(order.orderCode || '').toLowerCase().includes(q) ||
          sourceStr.includes(q) ||
          tableStr.includes(q) ||
          String(order.tableNumber || '').includes(q) ||
          String(order.assignedWaiterId || '').toLowerCase().includes(q) ||
          String(order.assignedWaiterName || '').toLowerCase().includes(q) ||
          String(order.customerName || '').toLowerCase().includes(q) ||
          String(order.customerMobile || '').toLowerCase().includes(q) ||
          String(order.paymentReference || '').toLowerCase().includes(q) ||
          String(order.billGroupName || '').toLowerCase().includes(q) ||
          (order.items || []).some((it) => String(it.productName || '').toLowerCase().includes(q));
        if (!hit) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [normalizedOrders, orderStatusFilter, orderSearch]);

  const focusLiveOrdersFilter = (filterKey) => {
    setOrderStatusFilter(filterKey === 'PENDING' ? 'PENDING' : 'ACTIVE');
    setActiveDrilldown(null);
    const el = document.getElementById('home-live-orders-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleAcceptOrder = async (order) => {
    const oid = String(order?._id || '');
    if (!oid || busyOrderId === oid || actionInFlightRef.current.has(oid)) return;
    actionInFlightRef.current.add(oid);
    setBusyOrderId(oid);
    try {
      await updateOrderStatus(oid, ORDER_STATUS.ACCEPTED);
    } catch (err) {
      showToast(err.message || 'Unable to accept order.', 'error');
    } finally {
      actionInFlightRef.current.delete(oid);
      setBusyOrderId('');
    }
  };

  const handleMarkServed = async (order) => {
    const oid = String(order?._id || '');
    if (!oid || busyOrderId === oid || actionInFlightRef.current.has(oid)) return;
    actionInFlightRef.current.add(oid);
    setBusyOrderId(oid);
    try {
      await updateOrderStatus(oid, ORDER_STATUS.SERVED);
    } catch (err) {
      showToast(err.message || 'Unable to mark order completed.', 'error');
    } finally {
      actionInFlightRef.current.delete(oid);
      setBusyOrderId('');
    }
  };

  const handleVerifyPaid = async (order) => {
    const oid = String(order?._id || '');
    if (!oid || busyOrderId === oid || actionInFlightRef.current.has(oid)) return;
    actionInFlightRef.current.add(oid);
    setBusyOrderId(oid);
    try {
      await markOrderPaid(oid);
    } catch (err) {
      showToast(err.message || 'Unable to confirm payment.', 'error');
    } finally {
      actionInFlightRef.current.delete(oid);
      setBusyOrderId('');
    }
  };

  const handleConfirmRejectOrCancel = async () => {
    if (!confirmAction?.order?._id || busyOrderId) return;
    const oid = String(confirmAction.order._id);
    if (actionInFlightRef.current.has(oid)) return;
    actionInFlightRef.current.add(oid);
    setBusyOrderId(oid);
    try {
      await updateOrderStatus(oid, confirmAction.targetStatus);
      setConfirmAction(null);
    } catch (err) {
      showToast(err.message || 'Unable to update order.', 'error');
    } finally {
      actionInFlightRef.current.delete(oid);
      setBusyOrderId('');
    }
  };

  const renderCompactStatusRow = (order, timing) => {
    const badgeInfo = getCompactStatusBadge(order);
    const StatusIcon = badgeInfo.icon;
    const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
    const isCancelledOrRejected =
      order.orderStatus === ORDER_STATUS.CANCELLED ||
      order.orderStatus === ORDER_STATUS.REJECTED;

    return (
      <div className="home-live-card__status-row">
        <div className="home-live-card__status-left">
          <span
            className={`live-status-pill ${badgeInfo.cls}`}
            title={badgeInfo.title}
          >
            <StatusIcon size={10} /> {badgeInfo.label}
          </span>
          {!isCancelledOrRejected && (order.paymentMethod || isPaid || order.orderSource !== ORDER_SOURCE.CUSTOMER_ONLINE) ? (
            <span
              className={`home-live-card__pay ${
                isPaid ? 'home-live-card__pay--paid' : 'home-live-card__pay--unpaid'
              }`}
              title={
                order.paymentReference
                  ? `${isPaid ? 'Paid' : 'Pending'}${order.paymentMethod ? ` (${order.paymentMethod})` : ''} • Ref: ${order.paymentReference}`
                  : undefined
              }
            >
              {isPaid
                ? order.paymentMethod
                  ? `Paid (${order.paymentMethod})`
                  : 'Paid'
                : order.paymentMethod
                  ? `Pending (${order.paymentMethod})`
                  : 'Pending'}
            </span>
          ) : null}
          {!isCancelledOrRejected && order.paymentReference ? (
            <span className="home-live-card__txn" title={`Transaction Ref: ${order.paymentReference}`}>
              Ref: {order.paymentReference}
            </span>
          ) : null}
        </div>
        <LiveHmsTimer
          startIso={timing.startIso}
          endIso={timing.endIso}
          isTerminal={timing.isTerminal}
          className={`live-timer-readout home-live-card__timer ${
            timing.isTerminal
              ? 'live-timer-readout--done'
              : timing.isAwaitingAcceptance
                ? 'live-timer-readout--waiting'
                : 'live-timer-readout--running'
          }`}
        />
      </div>
    );
  };

  return (
    <div className="home-dashboard-wrap">
      <div className="home-split-grid">
        {/* LEFT SECTION — 75% WIDTH: FUNCTIONAL TAKEAWAY BILLING COUNTER */}
        <section className="card home-takeaway-panel" aria-label="Takeaway Workspace">
          <TakeawayBillingPanel
            onOpenStaffNameModal={() =>
              window.dispatchEvent(new CustomEvent('altaf:open-staff-name-modal'))
            }
          />
        </section>

        {/* RIGHT SECTION — 25% WIDTH: LIVE ORDERS (TOP) + DASHBOARD SUMMARY (BELOW) */}
        <div className="home-right-rail">
          {/* TOP SECTION: LIVE ORDERS MANAGEMENT */}
          <section id="home-live-orders-section" className="card live-orders-panel">
            <div className="live-orders-panel__header live-orders-panel__header--compact">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <h2 className="live-orders-panel__title" style={{ fontSize: '0.96rem' }}>LIVE ORDERS</h2>
                <span
                  className={`badge ${
                    realtimeStatus === 'connected' ? 'badge-available' : 'badge-limited'
                  }`}
                  style={{ fontSize: '0.64rem', padding: '0.12rem 0.42rem' }}
                >
                  {realtimeStatus === 'connected' ? <Wifi size={10} /> : <WifiOff size={10} />}
                  {realtimeStatus === 'connected' ? 'Live' : 'Polling'}
                </span>
              </div>
              <span style={{ fontSize: '0.69rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                {filteredLiveOrders.length} showing
              </span>
            </div>

            {activeNotifications.length > 0 ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.3rem',
                  padding: '0.45rem 0.65rem',
                  borderBottom: '1px solid #fde68a',
                  background: '#fffbeb',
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
                        gap: '0.35rem',
                        flexWrap: 'wrap',
                        padding: '0.28rem 0.45rem',
                        borderRadius: 6,
                        background: isDelay ? '#fef2f2' : '#FFFFFF',
                        border: `1px solid ${isDelay ? '#fecaca' : '#fde68a'}`,
                        fontSize: '0.7rem',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span
                          className={`badge ${isDelay ? 'badge-unavailable' : 'badge-limited'}`}
                          style={{ fontSize: '0.58rem', alignSelf: 'flex-start', padding: '0.08rem 0.35rem' }}
                        >
                          {n.title}
                        </span>
                        <strong style={{ color: 'var(--brand-navy)' }}>{n.message}</strong>
                        {isDelay && n.kitchenReadyAt ? (
                          <span style={{ color: '#b91c1c', fontWeight: 700, fontSize: '0.64rem' }}>
                            Ready {formatOrderTime(n.kitchenReadyAt)} • <LiveShortDuration startIso={n.kitchenReadyAt} />
                          </span>
                        ) : null}
                      </div>
                      {!n.acknowledgedByAdminAt ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ fontSize: '0.64rem', padding: '0.16rem 0.4rem' }}
                          onClick={() => acknowledgeNotification(n._id).catch(() => {})}
                        >
                          Acknowledge
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="live-orders-filters live-orders-filters--compact">
              <div className="search-input-wrap" style={{ width: '100%', minWidth: 0 }}>
                <Search size={13} className="search-input-wrap__icon" style={{ left: '0.6rem' }} />
                <input
                  type="search"
                  className="input-field search-input-wrap__input"
                  style={{ fontSize: '0.74rem', padding: '0.26rem 0.55rem 0.26rem 1.85rem' }}
                  placeholder="Search Order #, Online, Table #, Dish..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                />
              </div>

              <div className="live-orders-status-pills">
                {LIVE_STATUS_FILTERS.map((f) => {
                  const count = f.key === 'PENDING' ? liveFilterCounts.pending : liveFilterCounts.active;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      style={{ fontSize: '0.68rem', padding: '0.18rem 0.52rem' }}
                      className={`filter-pill ${orderStatusFilter === f.key ? 'filter-pill--active' : ''}`}
                      onClick={() => setOrderStatusFilter(f.key)}
                    >
                      {f.label} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredLiveOrders.length === 0 ? (
              <div style={{ padding: '0.85rem' }}>
                <EmptyState
                  icon={ClipboardList}
                  title="No active orders"
                  description={
                    orderStatusFilter === 'PENDING'
                      ? 'No orders are currently awaiting kitchen acceptance.'
                      : 'No orders match the current active workflow filter.'
                  }
                  action={
                    orderStatusFilter !== 'ACTIVE' || orderSearch ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          setOrderStatusFilter('ACTIVE');
                          setOrderSearch('');
                        }}
                      >
                        Show Active Orders
                      </button>
                    ) : null
                  }
                />
              </div>
            ) : (
              <div className="home-live-cards-wrap">
                <div className="home-live-cards-list">
                  {filteredLiveOrders.map((order) => {
                    const renderNowMs = Date.now();
                    const timing = computeOrderTiming(order, renderNowMs);
                    const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
                    const isCancelledOrRejected =
                      order.orderStatus === ORDER_STATUS.CANCELLED ||
                      order.orderStatus === ORDER_STATUS.REJECTED;
                    const isAwaitingAccept =
                      order.orderStatus === ORDER_STATUS.NEW ||
                      order.orderStatus === ORDER_STATUS.PENDING;
                    const isInKitchen = CHEF_VISIBLE_STATUSES.includes(order.orderStatus);
                    const isBusy = busyOrderId === order._id;
                    const orderItems = order.items || [];
                    const previewItems = orderItems.slice(0, 2);
                    const extraItemCount = Math.max(0, orderItems.length - 2);
                    const thresholdMs = Math.max(1, Number(servingThresholdMinutes || 8)) * 60 * 1000;
                    const hasDelayedItem = orderItems.some((it) => {
                      const st = deriveOrderItemStatus(it, order.orderStatus);
                      if (it.delayExceeded) return true;
                      if (st === ITEM_STATUS.READY && it.kitchenReadyAt) {
                        return renderNowMs - Date.parse(it.kitchenReadyAt) >= thresholdMs;
                      }
                      return false;
                    });
                    const hasTable =
                      order.orderType !== 'TAKEAWAY' && Number(order.tableNumber) >= 1;
                    const waiterName = order.assignedWaiterName || order.assignedWaiterId || '';
                    const waiterTitle =
                      order.assignedWaiterName && order.assignedWaiterId
                        ? `${order.assignedWaiterName} (${order.assignedWaiterId})`
                        : waiterName;
                    const customerLabel =
                      order.customerName && order.customerMobile
                        ? `${order.customerName} (${order.customerMobile})`
                        : order.customerName || order.customerMobile || '';
                    const sourceLabel = formatOrderSourceLabel(order);
                    const isOnlineSource = order.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE;
                    const metaParts = [];
                    if (isOnlineSource && customerLabel) {
                      metaParts.push(customerLabel);
                    } else if (waiterName) {
                      metaParts.push(waiterName);
                    } else if (customerLabel) {
                      metaParts.push(customerLabel);
                    }
                    if (isOnlineSource && waiterName) {
                      metaParts.push(`Waiter: ${waiterName}`);
                    }
                    metaParts.push(formatOrderTime(order.createdAt));
                    if (order.billGroupName) metaParts.push(order.billGroupName);
                    const metaText = metaParts.join(' • ');

                    const showAcceptAction = isAwaitingAccept;
                    const showMarkServedAction = isInKitchen;
                    const showMarkPaidAction = !isOnlineSource && !isCancelledOrRejected && !isPaid;
                    const showRejectOrCancelAction = !isOnlineSource && (isAwaitingAccept || isInKitchen);
                    const hasAnyActions =
                      showAcceptAction ||
                      showMarkServedAction ||
                      showMarkPaidAction ||
                      showRejectOrCancelAction;

                    return (
                      <article
                        key={order._id}
                        className={`home-live-card ${
                          isAwaitingAccept
                            ? 'live-row--pending'
                            : isInKitchen || timing.isAwaitingPayment
                              ? 'live-row--active'
                              : ''
                        }`}
                      >
                        <div className="home-live-card__top">
                          <div className="home-live-card__id-group">
                            <strong className="home-live-card__code">{order.orderCode}</strong>
                            <span
                              className={`home-card-badge ${
                                isOnlineSource ? 'home-card-badge--online' : 'home-card-badge--type'
                              }`}
                            >
                              {sourceLabel}
                            </span>
                            {hasTable ? (
                              <span className="home-card-badge home-card-badge--table">
                                {formatTableLabel(order.tableNumber, order.orderType)}
                                {order.seatIds?.length ? ` (${order.seatIds.join('+')})` : ''}
                              </span>
                            ) : null}
                            {hasDelayedItem ? (
                              <span className="home-card-badge home-card-badge--delay">DELAY</span>
                            ) : null}
                          </div>
                          <strong className="home-live-card__amount">
                            {formatCurrency(order.totalAmount)}
                          </strong>
                        </div>

                        <div className="home-live-card__body">
                          <div className="home-live-card__main">
                            <div className="home-live-card__meta" title={waiterTitle ? `Waiter: ${waiterTitle}` : undefined}>
                              {metaText}
                            </div>

                            <FoodCellTrigger
                              order={order}
                              thresholdMinutes={servingThresholdMinutes}
                              onPin={() =>
                                setPinnedFoodOrder((cur) => (cur?._id === order._id ? null : order))
                              }
                            >
                              <div className="home-live-card__items">
                                {previewItems.map((item, idx) => {
                                  const itemSt = deriveOrderItemStatus(item, order.orderStatus);
                                  const readyMs = item.kitchenReadyAt ? Date.parse(item.kitchenReadyAt) : NaN;
                                  const servedMs = item.servedAt ? Date.parse(item.servedAt) : NaN;
                                  const waitMs = Number.isFinite(readyMs)
                                    ? Math.max(0, (Number.isFinite(servedMs) ? servedMs : renderNowMs) - readyMs)
                                    : 0;
                                  const isItemDelayed =
                                    Boolean(item.delayExceeded) ||
                                    (itemSt === ITEM_STATUS.READY && Number.isFinite(readyMs) && waitMs >= thresholdMs);
                                  const isSecondWithMore = idx === 1 && extraItemCount > 0;
                                  return (
                                    <div
                                      key={`${item.itemId || item.productId || idx}-${idx}`}
                                      className="home-live-card__item-row"
                                    >
                                      <span className="home-live-card__item-name">
                                        {item.productName} ×{item.quantity}
                                      </span>
                                      <span className="home-live-card__item-tags">
                                        <span
                                          className="home-card-item-pill"
                                          style={getItemPillStyle(itemSt, isItemDelayed)}
                                        >
                                          {isItemDelayed ? 'DELAY' : ITEM_STATUS_LABELS[itemSt] || itemSt}
                                        </span>
                                        {isSecondWithMore ? (
                                          <span className="home-card-more-pill">+{extraItemCount} more</span>
                                        ) : null}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </FoodCellTrigger>
                          </div>

                          {hasAnyActions ? (
                            <div className="home-live-card__actions">
                              {showAcceptAction ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-xs"
                                  disabled={isBusy}
                                  onClick={() => handleAcceptOrder(order)}
                                >
                                  <ThumbsUp size={11} />
                                  {isBusy ? 'Saving...' : 'Accept Order'}
                                </button>
                              ) : null}

                              {showMarkServedAction ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-xs"
                                  disabled={isBusy}
                                  onClick={() => handleMarkServed(order)}
                                >
                                  <Utensils size={11} />
                                  {isBusy ? 'Saving...' : isOnlineSource ? 'Mark as Completed' : 'Mark Completed'}
                                </button>
                              ) : null}

                              {showMarkPaidAction ? (
                                <button
                                  type="button"
                                  className="btn btn-success btn-xs"
                                  disabled={isBusy}
                                  onClick={() => handleVerifyPaid(order)}
                                >
                                  <CreditCard size={11} /> Mark as Paid
                                </button>
                              ) : null}

                              {showRejectOrCancelAction ? (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-xs"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      order,
                                      targetStatus: isAwaitingAccept
                                        ? ORDER_STATUS.REJECTED
                                        : ORDER_STATUS.CANCELLED,
                                    })
                                  }
                                >
                                  <Ban size={11} /> {isAwaitingAccept ? 'Reject' : 'Cancel'}
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>

                        {renderCompactStatusRow(order, timing)}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* BELOW LIVE ORDERS: DASHBOARD SUMMARY SECTIONS */}
          <section className="home-summary-section" aria-label="Dashboard Summary">
            <h3 className="home-summary-section__title">Dashboard Summary</h3>
            <div className="home-rail-kpi-grid">
              <button
                type="button"
                className={`card home-kpi-mini home-kpi-mini--wide kpi-card--interactive ${activeDrilldown === 'REVENUE' ? 'kpi-card--selected' : ''}`}
                onClick={() => setActiveDrilldown((cur) => (cur === 'REVENUE' ? null : 'REVENUE'))}
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Revenue Summary (Paid)</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
                    <IndianRupee size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{formatCurrency(stats.paidRevenue)}</div>
                <div className="home-kpi-mini__sub">
                  Today: {formatCurrency(stats.todayPaidRevenue)} • Pending: {formatCurrency(stats.pendingRevenue)}
                </div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--hero-left kpi-card--interactive ${
                  orderStatusFilter === 'PENDING' ? 'kpi-card--selected' : ''
                }`}
                onClick={() => focusLiveOrdersFilter('PENDING')}
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Pending Orders</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#ffedd5', color: '#c2410c' }}>
                    <Clock size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.pendingOrders}</div>
                <div className="home-kpi-mini__sub">
                  {stats.awaitingAcceptanceOrders} wait • {stats.activeOrders} kitchen
                </div>
              </button>

              <button
                type="button"
                className="card home-kpi-mini kpi-card--hero-right kpi-card--interactive"
                onClick={() => navigate('/orders')}
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Total Orders</span>
                  <span className="kpi-card__icon home-kpi-mini__icon">
                    <ClipboardList size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.totalOrders}</div>
                <div className="home-kpi-mini__sub">
                  {stats.completedOrders} done • {stats.paidOrdersCount} paid
                  {stats.onlineOrdersCount > 0 ? ` • ${stats.onlineOrdersCount} online` : ''}
                </div>
              </button>

              <button
                type="button"
                className="card home-kpi-mini kpi-card--interactive"
                onClick={() => navigate('/history')}
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Completed Orders</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
                    <CheckCheck size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.completedOrders}</div>
                <div className="home-kpi-mini__sub">Served to tables</div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${orderStatusFilter === 'ACTIVE' ? 'kpi-card--selected' : ''}`}
                onClick={() => focusLiveOrdersFilter('ACTIVE')}
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Active Orders</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#dbeafe', color: '#1d4ed8' }}>
                    <Flame size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.activeOrders}</div>
                <div className="home-kpi-mini__sub">In kitchen workflow</div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${activeDrilldown === 'PRODUCTS_ACTIVATED' ? 'kpi-card--selected' : ''}`}
                onClick={() =>
                  setActiveDrilldown((cur) => (cur === 'PRODUCTS_ACTIVATED' ? null : 'PRODUCTS_ACTIVATED'))
                }
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Activated Products</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
                    <CheckCircle2 size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.activatedProducts}</div>
                <div className="home-kpi-mini__sub">Visible in catalog</div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${activeDrilldown === 'PRODUCTS_PENDING' ? 'kpi-card--selected' : ''}`}
                onClick={() =>
                  setActiveDrilldown((cur) => (cur === 'PRODUCTS_PENDING' ? null : 'PRODUCTS_PENDING'))
                }
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Pending Products</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <AlertTriangle size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.pendingProducts}</div>
                <div className="home-kpi-mini__sub">
                  {stats.hiddenProducts} hidden • {stats.unavailableProducts} unavail
                </div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${activeDrilldown === 'PRODUCTS_ALL' ? 'kpi-card--selected' : ''}`}
                onClick={() =>
                  setActiveDrilldown((cur) => (cur === 'PRODUCTS_ALL' ? null : 'PRODUCTS_ALL'))
                }
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Total Products</span>
                  <span className="kpi-card__icon home-kpi-mini__icon">
                    <UtensilsCrossed size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.totalProducts}</div>
                <div className="home-kpi-mini__sub">Across {categories.length} categories</div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${activeDrilldown === 'PRODUCTS_AVAILABLE' ? 'kpi-card--selected' : ''}`}
                onClick={() =>
                  setActiveDrilldown((cur) =>
                    cur === 'PRODUCTS_AVAILABLE' ? null : 'PRODUCTS_AVAILABLE'
                  )
                }
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Available Products</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
                    <CheckCircle2 size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.availableProducts}</div>
                <div className="home-kpi-mini__sub">Ready for ordering</div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${activeDrilldown === 'PRODUCTS_LIMITED' ? 'kpi-card--selected' : ''}`}
                onClick={() =>
                  setActiveDrilldown((cur) => (cur === 'PRODUCTS_LIMITED' ? null : 'PRODUCTS_LIMITED'))
                }
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Limited Stock</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#ffedd5', color: '#c2410c' }}>
                    <AlertTriangle size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.limitedProducts}</div>
                <div className="home-kpi-mini__sub">Low inventory warning</div>
              </button>

              <button
                type="button"
                className={`card home-kpi-mini kpi-card--interactive ${activeDrilldown === 'PRODUCTS_UNAVAILABLE' ? 'kpi-card--selected' : ''}`}
                onClick={() =>
                  setActiveDrilldown((cur) =>
                    cur === 'PRODUCTS_UNAVAILABLE' ? null : 'PRODUCTS_UNAVAILABLE'
                  )
                }
              >
                <div className="kpi-card__top">
                  <span className="kpi-card__label">Unavailable Products</span>
                  <span className="kpi-card__icon home-kpi-mini__icon" style={{ background: '#fee2e2', color: '#b91c1c' }}>
                    <XCircle size={14} />
                  </span>
                </div>
                <div className="home-kpi-mini__value">{stats.unavailableProducts}</div>
                <div className="home-kpi-mini__sub">Out of stock / blocked</div>
              </button>
            </div>

            {/* INTEGRATED DRILLDOWN PANEL (Product Snapshot OR Verified Revenue Breakdown) */}
            {activeDrilldown ? (
              <section className="card home-drilldown-panel" style={{ marginTop: '0.65rem' }} aria-label="Dashboard Summary Details">
                <div className="home-drilldown-panel__head">
                  <div>
                    <strong style={{ color: 'var(--brand-navy)', fontSize: '0.92rem' }}>
                      {activeDrilldown === 'REVENUE'
                        ? 'Verified Revenue & Payment Report'
                        : activeDrilldown === 'PRODUCTS_ACTIVATED'
                          ? `Activated Products (${drilldownProducts.length})`
                          : activeDrilldown === 'PRODUCTS_PENDING'
                            ? `Pending / Hidden Products (${drilldownProducts.length})`
                            : activeDrilldown === 'PRODUCTS_AVAILABLE'
                              ? `Available Products (${drilldownProducts.length})`
                              : activeDrilldown === 'PRODUCTS_LIMITED'
                                ? `Limited Stock Products (${drilldownProducts.length})`
                                : activeDrilldown === 'PRODUCTS_UNAVAILABLE'
                                  ? `Unavailable / Out of Stock Products (${drilldownProducts.length})`
                                  : `All Catalog Products (${drilldownProducts.length})`}
                    </strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      {activeDrilldown === 'REVENUE'
                        ? 'Counts only verified PAID records in MongoDB Atlas.'
                        : 'Open Products tab to modify items.'}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {activeDrilldown === 'REVENUE' ? (
                      <Link
                        to="/orders"
                        className="btn btn-outline btn-sm"
                      >
                        All Orders
                      </Link>
                    ) : (
                      <Link to="/products" className="btn btn-primary btn-sm">
                        <ExternalLink size={12} /> Products
                      </Link>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setActiveDrilldown(null)}
                      aria-label="Close summary details"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                {activeDrilldown === 'REVENUE' ? (
                  <div className="home-revenue-breakdown">
                    <div className="home-rev-stat">
                      <span>Paid Revenue</span>
                      <strong>{formatCurrency(stats.paidRevenue)}</strong>
                    </div>
                    <div className="home-rev-stat">
                      <span>Today&apos;s Paid</span>
                      <strong>{formatCurrency(stats.todayPaidRevenue)}</strong>
                    </div>
                    <div className="home-rev-stat">
                      <span>Paid Orders</span>
                      <strong>{stats.paidOrdersCount}</strong>
                    </div>
                    <div className="home-rev-stat">
                      <span>Pending Receivable</span>
                      <strong style={{ color: '#c2410c' }}>
                        {formatCurrency(stats.pendingRevenue)} ({stats.unpaidOrdersCount})
                      </strong>
                    </div>
                    <div style={{ gridColumn: '1 / -1', marginTop: '0.2rem' }}>
                      <div className="data-table-wrap" style={{ maxHeight: 180, overflowY: 'auto' }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Order</th>
                              <th>Table</th>
                              <th style={{ textAlign: 'right' }}>Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paidOrdersBreakdown.slice(0, 15).map((ord) => (
                              <tr key={ord._id}>
                                <td><strong>{ord.orderCode}</strong></td>
                                <td>{formatTableLabel(ord.tableNumber, ord.orderType)}</td>
                                <td style={{ textAlign: 'right' }}><strong>{formatCurrency(ord.totalAmount)}</strong></td>
                              </tr>
                            ))}
                            {paidOrdersBreakdown.length === 0 ? (
                              <tr>
                                <td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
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
                  <div className="data-table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>Price</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drilldownProducts.map((p) => (
                          <tr key={p._id}>
                            <td>
                              <strong style={{ color: 'var(--brand-navy)', fontSize: '0.78rem' }}>{p.productName}</strong>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                                {p.categoryId?.name || '—'}
                              </div>
                            </td>
                            <td><strong>{formatCurrency(p.price)}</strong></td>
                            <td><AvailabilityBadge availability={p.availability} /></td>
                          </tr>
                        ))}
                        {drilldownProducts.length === 0 ? (
                          <tr>
                            <td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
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
          </section>
        </div>
      </div>

      {/* Tap-to-view Modal/Popover for Details */}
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

      {/* Reject / Cancel Order Confirmation */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.targetStatus === ORDER_STATUS.REJECTED
            ? 'Reject Pending Order?'
            : 'Cancel In-Progress Order?'
        }
        message={
          confirmAction?.order
            ? `${
                confirmAction.targetStatus === ORDER_STATUS.REJECTED ? 'Reject' : 'Cancel'
              } ${confirmAction.order.orderCode} for ${formatTableLabel(
                confirmAction.order.tableNumber,
                confirmAction.order.orderType
              )}? Financial & order audit history will be preserved.`
            : ''
        }
        confirmLabel={
          confirmAction?.targetStatus === ORDER_STATUS.REJECTED ? 'Confirm Reject' : 'Confirm Cancel'
        }
        variant="danger"
        onConfirm={handleConfirmRejectOrCancel}
        onCancel={() => {
          if (!busyOrderId) setConfirmAction(null);
        }}
      />
    </div>
  );
}
