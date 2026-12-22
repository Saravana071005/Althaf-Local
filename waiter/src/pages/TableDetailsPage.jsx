import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChefHat,
  Clock,
  Minus,
  Plus,
  QrCode,
  Search,
  Send,
  ShoppingBag,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { AVAILABILITY_LABELS, isOrderBlockedAvailability } from '../../../../shared/constants/availability.js';
import {
  deriveOrderItemStatus,
  ITEM_STATUS,
  ITEM_STATUS_LABELS,
  ORDER_STATUS,
  ORDER_STATUS_LABELS,
} from '../../../../shared/constants/orderStatus.js';
import { TABLE_ENGAGEMENT_LABELS } from '../../../../shared/constants/tables.js';
import {
  formatCurrency,
  formatOrderTime,
  formatTableLabel,
  resolveImageUrl,
} from '../../../../shared/utils/formatters.js';
import { API_BASE_URL, apiRequest, createWaiterSocket, postIdempotentRequest } from '../api/client';
import { CancelOrderModal, CloseTableModal } from '../components/WaiterOrderActionModals';
import WaiterShell from '../components/WaiterShell';
import { useWaiter } from '../context/WaiterContext';

function formatLiveHMS(startIso, nowMs) {
  const startMs = Date.parse(startIso || 0);
  if (!Number.isFinite(startMs) || startMs <= 0) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function normalizeCustomerMobileInput(raw) {
  let digits = String(raw || '').replace(/[\s\-()]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  return /^[6-9]\d{9}$/.test(digits) ? digits : '';
}

function createClientRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readTableDraft(tableNum) {
  try {
    const raw = sessionStorage.getItem(`altaf_waiter_draft_t${tableNum}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeTableDraft(tableNum, draft) {
  try {
    sessionStorage.setItem(`altaf_waiter_draft_t${tableNum}`, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
}

function clearTableDraft(tableNum) {
  try {
    sessionStorage.removeItem(`altaf_waiter_draft_t${tableNum}`);
  } catch {
    // ignore storage errors
  }
}

export default function TableDetailsPage() {
  const { tableNumber } = useParams();
  const [searchParams] = useSearchParams();
  const {
    user,
    assignedTables,
    servingDelayThresholdMinutes = 8,
    refreshTables,
    optimisticAppendOrder,
    markOrderItemServed,
    cancelOrder,
    closeTableSession,
    showToast,
  } = useWaiter();

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState('');
  const [tableData, setTableData] = useState(null);
  const [activeOrders, setActiveOrders] = useState([]);
  const [recentOrders, setRecentOrders] = useState([]);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);

  const [mobileSection, setMobileSection] = useState('MENU'); // MENU | ORDERS
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showOrderSheet, setShowOrderSheet] = useState(false);

  // Draft order cart with persistent clientRequestId per draft attempt (prevents duplicate submissions on retry)
  const initialDraft = readTableDraft(tableNumber);
  const [cartMap, setCartMap] = useState(() => initialDraft?.cartMap || {});
  const [customerName, setCustomerName] = useState(() => initialDraft?.customerName || '');
  const [customerMobile, setCustomerMobile] = useState(() => initialDraft?.customerMobile || '');
  const [customerError, setCustomerError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [servingId, setServingId] = useState('');
  const [cancelTargetOrder, setCancelTargetOrder] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closingTable, setClosingTable] = useState(false);
  const clientRequestIdRef = useRef(initialDraft?.clientRequestId || createClientRequestId());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadTableDetails = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/waiter/tables/${encodeURIComponent(tableNumber)}`);
      setAccessError('');
      setTableData(data.table);
      setActiveOrders(data.activeOrders || []);
      setRecentOrders(data.recentOrders || []);
      setCategories(data.categories || []);
      setProducts(data.products || []);
    } catch (err) {
      setAccessError(err.message || 'Unable to load table details.');
    } finally {
      setLoading(false);
    }
  }, [tableNumber]);

  useEffect(() => {
    const saved = readTableDraft(tableNumber);
    setLoading(true);
    setCartMap(saved?.cartMap || {});
    setCustomerName(saved?.customerName || '');
    setCustomerMobile(saved?.customerMobile || '');
    clientRequestIdRef.current = saved?.clientRequestId || createClientRequestId();
    setCustomerError('');
    setShowOrderSheet(false);
    if (searchParams.get('mode') === 'add') {
      setMobileSection('MENU');
    }
    loadTableDetails();

    const socket = createWaiterSocket();
    const syncIfRelevant = (payload) => {
      if (!payload?.tableNumber || Number(payload.tableNumber) === Number(tableNumber)) {
        loadTableDetails();
      }
    };
    const syncOnReconnect = () => loadTableDetails();
    const syncOnVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        loadTableDetails();
      }
    };

    socket.on('connect', loadTableDetails);
    socket.io.on('reconnect', syncOnReconnect);
    socket.on('new_order', (p) => syncIfRelevant(p?.order));
    socket.on('order:created', (p) => syncIfRelevant(p?.order));
    socket.on('order_updated', (p) => syncIfRelevant(p?.order));
    socket.on('order:updated', (p) => syncIfRelevant(p?.order));
    socket.on('kitchen:order:updated', (p) => syncIfRelevant(p?.order));
    socket.on('kitchen:order:removed', loadTableDetails);
    socket.on('menu:updated', loadTableDetails);
    socket.on('table:updated', syncIfRelevant);
    socket.on('table:monitoring:updated', syncIfRelevant);
    socket.on('waiter:item:ready', syncIfRelevant);
    socket.on('waiter:order:served', loadTableDetails);
    socket.on('waiter:order:cancelled', loadTableDetails);
    socket.on('waiter:table:closed', syncIfRelevant);
    socket.on('notification:created', syncIfRelevant);
    socket.on('notification:updated', syncIfRelevant);
    socket.on('waiter:assignment:changed', loadTableDetails);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', syncOnReconnect);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncOnVisible);
    }

    const timer = window.setInterval(loadTableDetails, 4000);
    return () => {
      socket.off('connect', loadTableDetails);
      socket.io.off('reconnect', syncOnReconnect);
      socket.off('new_order');
      socket.off('order:created');
      socket.off('order_updated');
      socket.off('order:updated');
      socket.off('kitchen:order:updated');
      socket.off('kitchen:order:removed');
      socket.off('menu:updated');
      socket.off('table:updated');
      socket.off('table:monitoring:updated');
      socket.off('waiter:item:ready');
      socket.off('waiter:order:served');
      socket.off('waiter:order:cancelled');
      socket.off('waiter:table:closed');
      socket.off('notification:created');
      socket.off('notification:updated');
      socket.off('waiter:assignment:changed');
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', syncOnReconnect);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncOnVisible);
      }
      socket.disconnect();
      window.clearInterval(timer);
    };
  }, [tableNumber, loadTableDetails, searchParams]);

  useEffect(() => {
    const hasItems = Object.keys(cartMap).length > 0;
    if (!hasItems && !customerName && !customerMobile) {
      clearTableDraft(tableNumber);
      return;
    }
    writeTableDraft(tableNumber, {
      cartMap,
      customerName,
      customerMobile,
      clientRequestId: clientRequestIdRef.current,
    });
  }, [tableNumber, cartMap, customerName, customerMobile]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'ALL' && p.categoryId?.name !== selectedCategory) return false;
      if (q && !p.productName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, selectedCategory, searchQuery]);

  const cartItems = useMemo(() => {
    return Object.entries(cartMap)
      .map(([pid, qty]) => {
        const prod = products.find((p) => p._id === pid);
        if (!prod || qty <= 0) return null;
        const unitPrice = Number(prod.effectivePrice ?? prod.price);
        const originalUnit = Number(prod.price || unitPrice);
        return {
          ...prod,
          quantity: qty,
          unitPrice,
          originalUnit,
          lineTotal: unitPrice * qty,
          originalLineTotal: originalUnit * qty,
        };
      })
      .filter(Boolean);
  }, [cartMap, products]);

  const totalItemsCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const originalSubtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.originalLineTotal, 0),
    [cartItems]
  );

  const cartTotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.lineTotal, 0),
    [cartItems]
  );

  const offerSavings = Math.max(0, originalSubtotal - cartTotal);

  const adjustQty = (prod, delta) => {
    if (delta > 0 && isOrderBlockedAvailability(prod.availability)) {
      showToast(`${prod.productName} is currently unavailable.`, 'warning');
      return;
    }
    setCartMap((prev) => {
      const nextQty = Math.max(0, Number(prev[prod._id] || 0) + delta);
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[prod._id];
        return copy;
      }
      return { ...prev, [prod._id]: nextQty };
    });
  };

  const handleSubmitOrder = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setCustomerError('');

    if (cartItems.length === 0) {
      showToast('Add at least one food item to send an order.', 'warning');
      return;
    }

    const cleanName = customerName.trim();
    const rawMobile = customerMobile.trim();
    let normalizedMobile = '';

    if (cleanName && cleanName.length > 80) {
      setCustomerError('Customer name cannot exceed 80 characters.');
      return;
    }
    if (rawMobile) {
      normalizedMobile = normalizeCustomerMobileInput(rawMobile);
      if (!normalizedMobile) {
        setCustomerError('Enter a valid 10-digit mobile number (starting with 6–9) or leave it blank.');
        return;
      }
    }

    const reqId = clientRequestIdRef.current || createClientRequestId();
    clientRequestIdRef.current = reqId;
    setSubmitting(true);

    try {
      const res = await postIdempotentRequest(
        `/api/waiter/tables/${encodeURIComponent(tableNumber)}/orders`,
        {
          items: cartItems.map((it) => ({ productId: it._id, quantity: it.quantity })),
          ...(cleanName ? { customerName: cleanName } : {}),
          ...(normalizedMobile ? { customerMobile: normalizedMobile } : {}),
          clientRequestId: reqId,
        },
        { retries: 1, timeoutMs: 15000 }
      );

      // Immediately update UI once MongoDB Atlas persistence is confirmed (never wait on background sync!)
      setActiveOrders((prev) => {
        if (prev.some((o) => String(o._id) === String(res._id))) return prev;
        return [res, ...prev];
      });
      optimisticAppendOrder(tableNumber, res);
      setCartMap({});
      setCustomerName('');
      setCustomerMobile('');
      setCustomerError('');
      setShowOrderSheet(false);
      clearTableDraft(tableNumber);
      clientRequestIdRef.current = createClientRequestId();
      setSubmitting(false);

      showToast(`Order ${res.orderCode} sent to Kitchen!`, 'success');

      // Background sync for full consistency (errors never leave Sending locked)
      Promise.allSettled([loadTableDetails(), refreshTables()]).catch(() => {});
    } catch (err) {
      const msg = err.message || 'Failed to place waiter order.';
      setCustomerError(msg);
      showToast(msg, 'error');
      setSubmitting(false);
    }
  };

  const handleServeItem = async (orderId, itemId, quantity = null) => {
    const key = `${orderId}-${itemId}-${quantity ?? 'all'}`;
    setServingId(key);
    try {
      const res = await markOrderItemServed(orderId, itemId, quantity);
      if (res?.order?._id) {
        setActiveOrders((prev) =>
          prev.map((o) => (String(o._id) === String(res.order._id) ? res.order : o))
        );
      }
      Promise.allSettled([loadTableDetails(), refreshTables()]).catch(() => {});
    } catch (err) {
      showToast(err?.message || 'Could not mark item served.', 'error');
    } finally {
      setServingId('');
    }
  };

  const handleConfirmCancelOrder = async (order, reason) => {
    if (cancellingOrder) return;
    setCancellingOrder(true);
    try {
      await cancelOrder(order, reason);
      setActiveOrders((prev) => prev.filter((o) => String(o._id) !== String(order._id)));
      setCancelTargetOrder(null);
      Promise.allSettled([loadTableDetails(), refreshTables()]).catch(() => {});
    } catch (err) {
      showToast(err?.message || 'Unable to cancel order.', 'error');
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleConfirmCloseTable = async (tblNum) => {
    if (closingTable) return;
    setClosingTable(true);
    try {
      await closeTableSession(tblNum);
      setActiveOrders([]);
      setShowCloseModal(false);
      Promise.allSettled([loadTableDetails(), refreshTables()]).catch(() => {});
    } catch (err) {
      showToast(err?.message || 'Unable to close table session.', 'error');
    } finally {
      setClosingTable(false);
    }
  };

  const orderStatusClass = (status) => {
    if (status === ORDER_STATUS.PREPARING) return 'status-pill status-pill--preparing';
    if (status === ORDER_STATUS.READY) return 'status-pill status-pill--ready';
    if (status === ORDER_STATUS.SERVED) return 'status-pill status-pill--served';
    return 'status-pill status-pill--active';
  };

  const renderOrderComposerForm = () => (
    <form onSubmit={handleSubmitOrder} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {cartItems.map((it) => (
          <div
            key={it._id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.55rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-primary)',
            }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--brand-navy)' }}>
                {it.productName}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                {formatCurrency(it.unitPrice)} × {it.quantity}
              </div>
            </div>
            <div className="waiter-qty-stepper">
              <button
                type="button"
                className="waiter-qty-btn"
                aria-label={`Decrease ${it.productName}`}
                onClick={() => adjustQty(it, -1)}
              >
                <Minus size={14} />
              </button>
              <strong style={{ minWidth: 18, textAlign: 'center', fontSize: '0.86rem' }}>{it.quantity}</strong>
              <button
                type="button"
                className="waiter-qty-btn waiter-qty-btn--plus"
                aria-label={`Increase ${it.productName}`}
                onClick={() => adjustQty(it, 1)}
              >
                <Plus size={14} />
              </button>
            </div>
            <strong style={{ minWidth: 58, textAlign: 'right', fontSize: '0.88rem', color: 'var(--brand-navy)' }}>
              {formatCurrency(it.lineTotal)}
            </strong>
          </div>
        ))}
      </div>

      <div
        style={{
          borderTop: '1px solid var(--border-default)',
          borderBottom: '1px solid var(--border-default)',
          padding: '0.6rem 0',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.3rem',
          fontSize: '0.86rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
          <span>Subtotal ({totalItemsCount} items)</span>
          <span>{formatCurrency(originalSubtotal)}</span>
        </div>
        {offerSavings > 0 ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--status-available-text)', fontWeight: 600 }}>
            <span>Offer Savings</span>
            <span>−{formatCurrency(offerSavings)}</span>
          </div>
        ) : null}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.02rem', color: 'var(--brand-navy)' }}>
          <span>Order Total</span>
          <span>{formatCurrency(cartTotal)}</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        <label htmlFor="waiter-customer-name" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-navy)' }}>
          Customer Name <span style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>(Optional)</span>
        </label>
        <input
          id="waiter-customer-name"
          type="text"
          className="input-field"
          placeholder="Optional customer name"
          maxLength={80}
          value={customerName}
          onChange={(e) => {
            setCustomerName(e.target.value);
            if (customerError) setCustomerError('');
          }}
        />

        <label htmlFor="waiter-customer-mobile" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-navy)', marginTop: 2 }}>
          Customer Mobile Number <span style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>(Optional)</span>
        </label>
        <input
          id="waiter-customer-mobile"
          type="tel"
          inputMode="numeric"
          className="input-field"
          placeholder="Optional 10-digit mobile"
          value={customerMobile}
          onChange={(e) => {
            setCustomerMobile(e.target.value);
            if (customerError) setCustomerError('');
          }}
        />
      </div>

      {customerError ? (
        <div
          role="alert"
          style={{
            padding: '0.55rem 0.7rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.8rem',
            fontWeight: 600,
          }}
        >
          {customerError}
        </div>
      ) : null}

      <button type="submit" className="btn btn-primary btn-touch" disabled={submitting} style={{ width: '100%' }}>
        <Send size={16} /> {submitting ? 'Sending Order...' : `Send to Kitchen (${totalItemsCount} items)`}
      </button>
    </form>
  );

  const renderActiveOrdersList = () => {
    const thresholdMs = Math.max(1, Number(servingDelayThresholdMinutes || 8)) * 60 * 1000;
    const allOrdersAwaitingPayment =
      activeOrders.length > 0 && activeOrders.every((ord) => ord.awaitingPayment);

    return (
    <section className="card" style={{ padding: '0.95rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: '0.75rem', flexWrap: 'wrap' }}>
        <h2 className="waiter-section-title" style={{ margin: 0 }}>
          <ChefHat size={17} /> Table Orders ({activeOrders.length})
        </h2>
        {allOrdersAwaitingPayment ? (
          <span className="status-pill status-pill--preparing" style={{ fontSize: '0.74rem' }}>
            Awaiting Payment Verification (Admin)
          </span>
        ) : null}
      </div>

      {activeOrders.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          No active orders on {formatTableLabel(Number(tableNumber))} yet.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {activeOrders.map((ord) => {
            const canCancelOrder =
              ord.orderStatus !== ORDER_STATUS.SERVED &&
              ord.orderStatus !== ORDER_STATUS.COMPLETED &&
              ord.orderStatus !== ORDER_STATUS.CANCELLED &&
              ord.orderStatus !== ORDER_STATUS.REJECTED;
            return (
              <div
                key={ord._id}
                style={{
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.75rem',
                  background: 'var(--bg-primary)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ color: 'var(--brand-navy)' }}>{ord.orderCode}</strong>
                  <span className={ord.awaitingPayment ? 'status-pill status-pill--preparing' : orderStatusClass(ord.orderStatus)}>
                    {ord.awaitingPayment
                      ? 'All Served • Awaiting Payment'
                      : ORDER_STATUS_LABELS[ord.orderStatus] || ord.orderStatus}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                  {(ord.items || []).map((i, idx) => {
                    const itemStatus = deriveOrderItemStatus(i, ord.orderStatus);
                    const itemId = i.itemId || i.productId || `idx-${idx}`;
                    const totalQty = Math.max(1, Number(i.quantity || 1));
                    const servedQty = Math.min(totalQty, Math.max(0, Number(i.servedQuantity || 0)));
                    const remQty = totalQty - servedQty;
                    const isReady = itemStatus === ITEM_STATUS.READY;
                    const readyMs = i.kitchenReadyAt ? Date.parse(i.kitchenReadyAt) : NaN;
                    const waitMs = Number.isFinite(readyMs)
                      ? Math.max(0, (i.servedAt ? Date.parse(i.servedAt) : nowMs) - readyMs)
                      : 0;
                    const isDelayed =
                      Boolean(i.delayExceeded) ||
                      (isReady && Number.isFinite(readyMs) && waitMs >= thresholdMs);
                    const isBusy = servingId.startsWith(`${ord._id}-${itemId}-`);

                    return (
                      <div
                        key={`${ord._id}-${itemId}-${idx}`}
                        style={{
                          padding: '0.52rem 0.62rem',
                          borderRadius: 6,
                          background: '#FFFFFF',
                          border: `1px solid ${isDelayed && isReady ? '#fca5a5' : 'var(--border-default)'}`,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--brand-navy)' }}>
                            {i.productName} × {totalQty}
                            {servedQty > 0 && remQty > 0 ? ` (${servedQty}/${totalQty} served)` : ''}
                          </span>
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '0.14rem 0.45rem',
                              borderRadius: '999px',
                              background:
                                isDelayed && isReady
                                  ? '#fee2e2'
                                  : isReady
                                    ? '#dcfce7'
                                    : itemStatus === ITEM_STATUS.SERVED
                                      ? '#e0f2fe'
                                      : itemStatus === ITEM_STATUS.PREPARING
                                        ? '#fef3c7'
                                        : '#f1f5f9',
                              color:
                                isDelayed && isReady
                                  ? '#b91c1c'
                                  : isReady
                                    ? '#15803d'
                                    : itemStatus === ITEM_STATUS.SERVED
                                      ? '#0369a1'
                                      : itemStatus === ITEM_STATUS.PREPARING
                                        ? '#92400e'
                                        : '#475569',
                            }}
                          >
                            {isDelayed && isReady ? 'Delayed (>8m)' : ITEM_STATUS_LABELS[itemStatus] || itemStatus}
                          </span>
                        </div>

                        {isReady && i.kitchenReadyAt ? (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: isDelayed ? '#b91c1c' : 'var(--text-secondary)', marginTop: 3 }}>
                            <span>Ready: {formatOrderTime(i.kitchenReadyAt)}</span>
                            <span>Wait: {formatLiveHMS(i.kitchenReadyAt, nowMs)}</span>
                          </div>
                        ) : itemStatus === ITEM_STATUS.SERVED && i.servedAt ? (
                          <div style={{ fontSize: '0.72rem', color: '#0369a1', marginTop: 3 }}>
                            Served: {formatOrderTime(i.servedAt)}
                          </div>
                        ) : null}

                        {isReady && remQty > 0 ? (
                          <div style={{ display: 'flex', gap: '0.4rem', marginTop: 6 }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ flex: '1 1 120px', minHeight: 36 }}
                              disabled={Boolean(servingId)}
                              onClick={() => handleServeItem(ord._id, itemId, null)}
                            >
                              <CheckCircle2 size={14} />
                              {isBusy ? 'Updating...' : remQty < totalQty ? `MARK REMAINING (${remQty}) SERVED` : 'MARK AS SERVED'}
                            </button>
                            {remQty > 1 ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ minHeight: 36 }}
                                disabled={Boolean(servingId)}
                                onClick={() => handleServeItem(ord._id, itemId, 1)}
                              >
                                Serve 1
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {ord.customerNote ? (
                  <div style={{ fontSize: '0.76rem', color: '#92400e', marginBottom: 4 }}>
                    Note: {ord.customerNote}
                  </div>
                ) : null}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  <span>Order Time: {formatOrderTime(ord.createdAt)}</span>
                  <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontWeight: 700, color: '#1d4ed8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Clock size={12} /> {formatLiveHMS(ord.kitchenSentAt || ord.acceptedAt || ord.createdAt, nowMs)}
                  </span>
                </div>

                {canCancelOrder ? (
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-touch"
                      style={{ flex: '1 1 120px', minHeight: 38 }}
                      onClick={() => setCancelTargetOrder(ord)}
                    >
                      <Ban size={14} /> Cancel Order
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
    );
  };

  if (loading) {
    return (
      <WaiterShell>
        <div className="card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading Table 0{tableNumber} details...
        </div>
        <CancelOrderModal
        open={Boolean(cancelTargetOrder)}
        order={cancelTargetOrder}
        tableNumber={Number(tableNumber)}
        busy={cancellingOrder}
        onConfirm={handleConfirmCancelOrder}
        onCancel={() => {
          if (!cancellingOrder) setCancelTargetOrder(null);
        }}
      />

      <CloseTableModal
        open={showCloseModal}
        tableNumber={Number(tableNumber)}
        orders={activeOrders}
        busy={closingTable}
        onConfirm={handleConfirmCloseTable}
        onCancel={() => {
          if (!closingTable) setShowCloseModal(false);
        }}
      />
    </WaiterShell>
    );
  }

  if (accessError) {
    return (
      <WaiterShell>
        <div className="card" style={{ maxWidth: 480, margin: '1rem auto', padding: '1.5rem', textAlign: 'center' }}>
          <AlertCircle size={36} color="#b91c1c" style={{ margin: '0 auto 0.6rem' }} />
          <h2 style={{ margin: '0 0 0.45rem', color: 'var(--brand-navy)' }}>Table Access Restricted</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '1.1rem' }}>
            {accessError}
          </p>
          <div style={{ display: 'flex', gap: '0.55rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/scan" className="btn btn-primary btn-touch">
              <QrCode size={15} /> Scan Table QR
            </Link>
            <Link to="/home" className="btn btn-secondary btn-touch">
              <ArrowLeft size={15} /> Home
            </Link>
          </div>
        </div>
        <CancelOrderModal
        open={Boolean(cancelTargetOrder)}
        order={cancelTargetOrder}
        tableNumber={Number(tableNumber)}
        busy={cancellingOrder}
        onConfirm={handleConfirmCancelOrder}
        onCancel={() => {
          if (!cancellingOrder) setCancelTargetOrder(null);
        }}
      />

      <CloseTableModal
        open={showCloseModal}
        tableNumber={Number(tableNumber)}
        orders={activeOrders}
        busy={closingTable}
        onConfirm={handleConfirmCloseTable}
        onCancel={() => {
          if (!closingTable) setShowCloseModal(false);
        }}
      />
    </WaiterShell>
    );
  }

  return (
    <WaiterShell hasCartBar={cartItems.length > 0 && !showOrderSheet}>
      {/* Quick Table Switcher Strip if multiple tables unlocked */}
      {assignedTables.length > 1 ? (
        <div className="waiter-scroll-chips" style={{ marginBottom: '0.7rem' }}>
          {assignedTables.map((t) => (
            <Link
              key={t.tableNumber}
              to={`/table/${t.tableNumber}`}
              className={`btn btn-sm ${Number(t.tableNumber) === Number(tableNumber) ? 'btn-primary' : 'btn-secondary'}`}
              style={{ whiteSpace: 'nowrap', minHeight: 36 }}
            >
              {formatTableLabel(t.tableNumber)}
            </Link>
          ))}
        </div>
      ) : null}

      {/* Table Status Banner */}
      <section
        className="card"
        style={{
          padding: '0.9rem 1rem',
          marginBottom: '0.85rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.65rem',
        }}
      >
        <div>
          <Link
            to="/home"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: '0.78rem',
              color: 'var(--text-secondary)',
              fontWeight: 600,
              marginBottom: 4,
            }}
          >
            <ArrowLeft size={13} /> Back to Dashboard
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <h1
              style={{
                margin: 0,
                fontFamily: 'var(--font-heading)',
                fontSize: '1.25rem',
                color: 'var(--brand-navy)',
              }}
            >
              {formatTableLabel(tableData?.tableNumber || Number(tableNumber))}
            </h1>
            <span className="status-pill status-pill--assigned">
              {TABLE_ENGAGEMENT_LABELS[tableData?.engagementStatus] || tableData?.engagementStatus}
            </span>
          </div>
          <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', marginTop: 3 }}>
            Waiter:{' '}
            <strong style={{ color: 'var(--brand-navy)' }}>
              {tableData?.assignedWaiter?.name || user?.name} (
              {tableData?.assignedWaiter?.waiterId || user?.adminId})
            </strong>
            {tableData?.waiterScannedAt ? ` • ${formatOrderTime(tableData.waiterScannedAt)}` : ''}
          </div>
        </div>
      </section>

      {/* Mobile Sub-Tabs: Menu vs Active Orders */}
      <div
        className="waiter-mobile-mode-tabs"
        style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem' }}
      >
        <button
          type="button"
          className={`btn btn-touch ${mobileSection === 'MENU' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ flex: 1 }}
          onClick={() => setMobileSection('MENU')}
        >
          <UtensilsCrossed size={15} /> Menu ({filteredProducts.length})
        </button>
        <button
          type="button"
          className={`btn btn-touch ${mobileSection === 'ORDERS' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ flex: 1 }}
          onClick={() => setMobileSection('ORDERS')}
        >
          <ChefHat size={15} /> Orders ({activeOrders.length})
        </button>
      </div>

      <div className="waiter-table-workspace">
        {/* Menu Column (always visible on desktop >=960px; toggled via Menu/Orders tabs on mobile) */}
        <div className={mobileSection === 'ORDERS' ? 'waiter-hide-on-mobile' : ''}>
          <div className="card" style={{ padding: '0.85rem', marginBottom: '0.85rem' }}>
            <div style={{ position: 'relative', marginBottom: '0.65rem' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)',
                }}
              />
              <input
                type="text"
                className="input-field"
                style={{ paddingLeft: 34 }}
                placeholder="Search dishes..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="waiter-scroll-chips">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`btn btn-sm ${selectedCategory === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ minHeight: 36 }}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat._id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.name)}
                  className={`btn btn-sm ${selectedCategory === cat.name ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ minHeight: 36 }}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          <div className="menu-cards-grid">
            {filteredProducts.map((prod) => {
              const qty = Number(cartMap[prod._id] || 0);
              const unavailable = isOrderBlockedAvailability(prod.availability);
              const effectivePrice = Number(prod.effectivePrice ?? prod.price);
              return (
                <article
                  key={prod._id}
                  className={`waiter-product-card ${unavailable ? 'waiter-product-card--unavailable' : ''}`}
                >
                  <img
                    src={resolveImageUrl(prod.imageUrl || '/assets/food/fried-rice.svg', API_BASE_URL)}
                    alt={prod.productName}
                    className="waiter-product-card__img"
                    loading="lazy"
                  />
                  <div className="waiter-product-card__body">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                        <strong style={{ fontSize: '0.9rem', color: 'var(--brand-navy)', lineHeight: 1.25 }}>
                          {prod.productName}
                        </strong>
                        <span
                          style={{
                            fontSize: '0.64rem',
                            fontWeight: 700,
                            padding: '0.14rem 0.42rem',
                            borderRadius: '999px',
                            flexShrink: 0,
                            background: unavailable ? '#fef2f2' : '#ecfdf5',
                            color: unavailable ? '#991b1b' : '#065f46',
                          }}
                        >
                          {AVAILABILITY_LABELS[prod.availability] || prod.availability}
                        </span>
                      </div>
                    </div>

                    <div className="waiter-product-card__actions">
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--brand-navy)', fontSize: '0.96rem' }}>
                          {formatCurrency(effectivePrice)}
                        </strong>
                        {prod.hasActiveOffer ? (
                          <span style={{ textDecoration: 'line-through', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                            {formatCurrency(prod.price)}
                          </span>
                        ) : null}
                      </div>

                      {qty === 0 ? (
                        <button
                          type="button"
                          disabled={unavailable}
                          onClick={() => adjustQty(prod, 1)}
                          className="btn btn-primary btn-sm"
                          style={{ minHeight: 38, padding: '0.42rem 0.8rem' }}
                        >
                          <Plus size={14} /> {unavailable ? 'Out' : 'Add'}
                        </button>
                      ) : (
                        <div className="waiter-qty-stepper">
                          <button
                            type="button"
                            className="waiter-qty-btn"
                            aria-label={`Remove ${prod.productName}`}
                            onClick={() => adjustQty(prod, -1)}
                          >
                            <Minus size={14} />
                          </button>
                          <strong style={{ minWidth: 18, textAlign: 'center', fontSize: '0.88rem' }}>{qty}</strong>
                          <button
                            type="button"
                            className="waiter-qty-btn waiter-qty-btn--plus"
                            aria-label={`Add ${prod.productName}`}
                            onClick={() => adjustQty(prod, 1)}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {mobileSection === 'ORDERS' ? (
          <div className="waiter-mobile-only-orders">{renderActiveOrdersList()}</div>
        ) : null}

        {/* Right Column on Desktop (Hidden on narrow screens where mobile drawer + Orders tab handles it) */}
        <div className="waiter-desktop-cart-col waiter-desktop-cart-panel">
          <section className="card" style={{ padding: '1rem' }}>
            <h2 className="waiter-section-title" style={{ marginBottom: '0.75rem' }}>
              <ShoppingBag size={17} /> New Table Order ({totalItemsCount})
            </h2>
            {cartItems.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                Tap Add on dishes to build an order for {formatTableLabel(Number(tableNumber))}.
              </p>
            ) : (
              renderOrderComposerForm()
            )}
          </section>

          {renderActiveOrdersList()}
        </div>
      </div>

      {/* Sticky Floating Mobile Cart Summary Bar */}
      {cartItems.length > 0 && !showOrderSheet ? (
        <div className="waiter-sticky-cart-bar">
          <div>
            <div style={{ fontSize: '0.76rem', color: 'var(--brand-silver)' }}>
              {formatTableLabel(Number(tableNumber))} • {totalItemsCount}{' '}
              {totalItemsCount === 1 ? 'item' : 'items'}
            </div>
            <strong style={{ fontSize: '1.05rem', color: '#ffffff' }}>
              {formatCurrency(cartTotal)}
            </strong>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 42, padding: '0.5rem 0.9rem' }}
            onClick={() => setShowOrderSheet(true)}
          >
            Review Order <ArrowRight size={15} />
          </button>
        </div>
      ) : null}

      {/* Mobile Order Summary Bottom Sheet */}
      {showOrderSheet ? (
        <div
          className="waiter-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Review and Send Order"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowOrderSheet(false);
          }}
        >
          <div className="waiter-sheet">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
              <h2 className="waiter-section-title">
                <ShoppingBag size={17} /> {formatTableLabel(Number(tableNumber))} Order
              </h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Close order summary"
                onClick={() => setShowOrderSheet(false)}
              >
                <X size={16} />
              </button>
            </div>
            {cartItems.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                Your draft order is empty.
              </p>
            ) : (
              renderOrderComposerForm()
            )}
          </div>
        </div>
      ) : null}
      <CancelOrderModal
        open={Boolean(cancelTargetOrder)}
        order={cancelTargetOrder}
        tableNumber={Number(tableNumber)}
        busy={cancellingOrder}
        onConfirm={handleConfirmCancelOrder}
        onCancel={() => {
          if (!cancellingOrder) setCancelTargetOrder(null);
        }}
      />

      <CloseTableModal
        open={showCloseModal}
        tableNumber={Number(tableNumber)}
        orders={activeOrders}
        busy={closingTable}
        onConfirm={handleConfirmCloseTable}
        onCancel={() => {
          if (!closingTable) setShowCloseModal(false);
        }}
      />
    </WaiterShell>
  );
}
