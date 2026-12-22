import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Plus,
  QrCode,
  UtensilsCrossed,
} from 'lucide-react';
import {
  deriveOrderItemStatus,
  ITEM_STATUS,
  ITEM_STATUS_LABELS,
  NOTIFICATION_TYPES,
  ORDER_STATUS,
  ORDER_STATUS_LABELS,
} from '../../../../shared/constants/orderStatus.js';
import { formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';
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

function formatDurationCompact(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function itemBadgeStyle(status, isDelayed = false) {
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
  return { background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' };
}

export default function HomePage() {
  const {
    activeTablesWithOrders,
    readyFoodItems = [],
    activeNotifications = [],
    completedOrdersCount,
    servingDelayThresholdMinutes = 8,
    markOrderItemServed,
    acknowledgeNotification,
    cancelOrder,
    closeTableSession,
    showToast,
  } = useWaiter();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [servingItemKey, setServingItemKey] = useState('');
  const [cancelTargetOrder, setCancelTargetOrder] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [closeTargetTable, setCloseTargetTable] = useState(null);
  const [closingTable, setClosingTable] = useState(false);

  const thresholdMs = Math.max(1, Number(servingDelayThresholdMinutes || 8)) * 60 * 1000;

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleServeItem = async (orderId, itemId, qty = null) => {
    const key = `${orderId}-${itemId}-${qty ?? 'all'}`;
    if (servingItemKey) return;
    setServingItemKey(key);
    try {
      await markOrderItemServed(orderId, itemId, qty);
    } catch (err) {
      showToast(err?.message || 'Unable to mark food item as served.', 'error');
    } finally {
      setServingItemKey('');
    }
  };

  const handleConfirmCancelOrder = async (ord, reason) => {
    if (cancellingOrder) return;
    setCancellingOrder(true);
    try {
      await cancelOrder(ord, reason);
      setCancelTargetOrder(null);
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
      setCloseTargetTable(null);
    } catch (err) {
      showToast(err?.message || 'Unable to close table session.', 'error');
    } finally {
      setClosingTable(false);
    }
  };

  return (
    <WaiterShell>
      {/* 1. SCAN QR — First & Primary Option */}
      <section className="card" style={{ padding: '1rem', marginBottom: '0.85rem' }}>
        <Link
          to="/scan"
          className="btn btn-primary btn-touch"
          style={{ width: '100%', minHeight: 54, fontSize: '1.02rem' }}
        >
          <QrCode size={20} /> Scan QR
        </Link>
        <div
          style={{
            marginTop: '0.5rem',
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
            textAlign: 'center',
          }}
        >
          Scan Table 01 – Table 06 QR code once per business day to manage orders
        </div>
      </section>

      {/* 2. COMPLETED ORDERS COUNT (Live MongoDB Atlas Record Count) */}
      <section
        className="card"
        style={{
          padding: '0.9rem 1rem',
          marginBottom: '0.95rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
        aria-label="Completed Orders"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 'var(--radius-sm)',
              background: '#dcfce7',
              color: '#15803d',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={20} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Completed Orders
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              Verified records from MongoDB Atlas
            </div>
          </div>
        </div>
        <strong
          style={{
            fontFamily: 'var(--font-heading)',
            fontSize: '1.65rem',
            color: 'var(--brand-navy)',
            lineHeight: 1,
          }}
        >
          {completedOrdersCount}
        </strong>
      </section>

      {/* IN-APP WORKFLOW ALERTS (ONLY Food Serving Delay > 8 min & One Payment Pending Alert) */}
      {activeNotifications.length > 0 ? (
        <section
          aria-label="In-App Alerts"
          style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginBottom: '0.95rem' }}
        >
          <div className="waiter-section-head" style={{ marginBottom: 0 }}>
            <h2 className="waiter-section-title" style={{ fontSize: '0.98rem' }}>
              <Bell size={16} /> Active Alerts ({activeNotifications.length})
            </h2>
          </div>
          {activeNotifications.map((n) => {
            const isDelay = n.type === NOTIFICATION_TYPES.FOOD_SERVING_DELAY;
            const elapsedMs = isDelay && n.kitchenReadyAt ? Math.max(0, nowMs - Date.parse(n.kitchenReadyAt)) : 0;
            return (
              <div
                key={n._id}
                role="alert"
                className="card"
                style={{
                  padding: '0.78rem 0.9rem',
                  borderLeft: `4px solid ${isDelay ? '#dc2626' : '#d97706'}`,
                  background: isDelay ? '#fef2f2' : '#fffbeb',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <strong
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.82rem',
                      color: isDelay ? '#991b1b' : '#92400e',
                    }}
                  >
                    {isDelay ? <AlertTriangle size={14} /> : <CreditCard size={14} />}
                    {n.title}
                  </strong>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                    {n.orderCode ? `${n.orderCode} • ` : ''}
                    {formatTableLabel(n.tableNumber)}
                  </span>
                </div>
                <div style={{ fontSize: '0.84rem', color: 'var(--brand-navy)', fontWeight: 600 }}>
                  {n.message}
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginTop: 6,
                    fontSize: '0.74rem',
                    color: 'var(--text-secondary)',
                    flexWrap: 'wrap',
                  }}
                >
                  <span>
                    {isDelay && n.kitchenReadyAt
                      ? `Ready: ${formatOrderTime(n.kitchenReadyAt)} • Waiting: ${formatDurationCompact(elapsedMs)}`
                      : `Logged: ${formatOrderTime(n.createdAt)}`}
                  </span>
                  {!n.acknowledgedByWaiterAt ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ minHeight: 28, fontSize: '0.72rem' }}
                      onClick={() => acknowledgeNotification(n._id).catch(() => {})}
                    >
                      Acknowledge
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      {/* READY TO SERVE FOOD ITEMS (No Kitchen Call Needed — Directly Synced From Kitchen Ready) */}
      {readyFoodItems.length > 0 ? (
        <section aria-label="Ready Food Items" style={{ marginBottom: '0.95rem' }}>
          <div className="waiter-section-head" style={{ marginBottom: '0.6rem' }}>
            <h2 className="waiter-section-title" style={{ fontSize: '1.05rem', color: '#15803d' }}>
              <Flame size={17} /> Ready to Serve ({readyFoodItems.length})
            </h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {readyFoodItems.map((rf) => {
              const readyAtMs = Date.parse(rf.kitchenReadyAt || 0);
              const waitMs = Number.isFinite(readyAtMs) ? Math.max(0, nowMs - readyAtMs) : 0;
              const isDelayed = Boolean(rf.delayExceeded) || waitMs >= thresholdMs;
              const busyAll = servingItemKey === `${rf.orderId}-${rf.itemId}-all`;
              const busyOne = servingItemKey === `${rf.orderId}-${rf.itemId}-1`;

              return (
                <article
                  key={rf.key}
                  className="card"
                  style={{
                    padding: '0.85rem 0.95rem',
                    borderLeft: `4px solid ${isDelayed ? '#dc2626' : '#15803d'}`,
                    background: isDelayed ? '#fef2f2' : '#f0fdf4',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ color: 'var(--brand-navy)', fontSize: '0.92rem' }}>
                        {formatTableLabel(rf.tableNumber)}
                      </strong>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                        Order {rf.orderCode}
                      </span>
                    </div>
                    <span
                      style={{
                        ...itemBadgeStyle(ITEM_STATUS.READY, isDelayed),
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        padding: '0.16rem 0.5rem',
                        borderRadius: '999px',
                      }}
                    >
                      {isDelayed ? 'DELAYED > 8m • READY' : 'Ready'}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--brand-navy)', marginBottom: 4 }}>
                    {rf.productName} × {rf.quantity}
                    {rf.servedQuantity > 0 ? (
                      <span style={{ fontSize: '0.78rem', color: '#0369a1', marginLeft: 8 }}>
                        ({rf.servedQuantity}/{rf.quantity} served • {rf.remainingQuantity} left)
                      </span>
                    ) : null}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: '0.76rem',
                      color: isDelayed ? '#b91c1c' : 'var(--text-secondary)',
                      fontWeight: isDelayed ? 700 : 500,
                      marginBottom: '0.55rem',
                    }}
                  >
                    <span>Kitchen Ready: {formatOrderTime(rf.kitchenReadyAt)}</span>
                    <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontWeight: 800 }}>
                      Waiting: {formatLiveHMS(rf.kitchenReadyAt, nowMs)}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-touch"
                      style={{ flex: '1 1 160px' }}
                      disabled={Boolean(servingItemKey)}
                      onClick={() => handleServeItem(rf.orderId, rf.itemId, null)}
                    >
                      <CheckCircle2 size={16} />
                      {busyAll
                        ? 'Serving...'
                        : rf.remainingQuantity < rf.quantity
                          ? `MARK REMAINING (${rf.remainingQuantity}) SERVED`
                          : 'MARK AS SERVED'}
                    </button>
                    {rf.remainingQuantity > 1 ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-touch"
                        style={{ flex: '0 1 115px' }}
                        disabled={Boolean(servingItemKey)}
                        onClick={() => handleServeItem(rf.orderId, rf.itemId, 1)}
                      >
                        {busyOne ? '...' : 'Serve 1'}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 3. ACTIVE TABLES & LIVE INDIVIDUAL ITEM DETAILS */}
      <section aria-label="Active Tables">
        <div className="waiter-section-head" style={{ marginBottom: '0.65rem' }}>
          <h1 className="waiter-section-title" style={{ fontSize: '1.08rem' }}>
            <UtensilsCrossed size={17} /> Active Tables ({activeTablesWithOrders.length})
          </h1>
        </div>

        {activeTablesWithOrders.length === 0 ? (
          <div className="card" style={{ padding: '1.25rem', textAlign: 'center' }}>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              No active tables with orders right now. Tap <strong>Scan QR</strong> above to take an order.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {activeTablesWithOrders.map((tbl) => {
              const tableAwaitingPayment = tbl.activeOrders.every((ord) => ord.awaitingPayment);
              return (
                <article
                  key={tbl.tableNumber}
                  className="card"
                  style={{ padding: '0.95rem 1rem', borderLeft: '4px solid var(--brand-navy)' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.7rem',
                      paddingBottom: '0.55rem',
                      borderBottom: '1px solid var(--border-default)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong
                        style={{
                          fontFamily: 'var(--font-heading)',
                          fontSize: '1.08rem',
                          color: 'var(--brand-navy)',
                        }}
                      >
                        {formatTableLabel(tbl.tableNumber)}
                      </strong>
                      {tbl.engagedAt ? (
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                          Table Timer: {formatLiveHMS(tbl.engagedAt, nowMs)}
                        </span>
                      ) : null}
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <Link
                        to={`/table/${tbl.tableNumber}?mode=add`}
                        className="btn btn-secondary btn-sm"
                        style={{ minHeight: 36 }}
                      >
                        <Plus size={14} /> Add Order
                      </Link>
                      {tableAwaitingPayment ? (
                        <span
                          className="status-pill status-pill--preparing"
                          style={{ fontSize: '0.72rem', fontWeight: 700 }}
                        >
                          Awaiting Payment (Admin)
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Each table's orders displayed separately */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                    {tbl.activeOrders.map((ord) => {
                      const startIso = ord.kitchenSentAt || ord.acceptedAt || ord.createdAt;
                      // Overall order timer continues even after all items are served until payment verification closes table
                      const timerStr = formatLiveHMS(startIso, nowMs);
                      const hasPendingOrCookingItems = (ord.items || []).some((it) => {
                        const st = deriveOrderItemStatus(it, ord.orderStatus);
                        return st === ITEM_STATUS.PENDING || st === ITEM_STATUS.PREPARING;
                      });
                      const canCancelOrder =
                        ord.orderStatus !== ORDER_STATUS.SERVED &&
                        ord.orderStatus !== ORDER_STATUS.COMPLETED &&
                        ord.orderStatus !== ORDER_STATUS.CANCELLED &&
                        ord.orderStatus !== ORDER_STATUS.REJECTED;

                      return (
                        <div
                          key={ord._id}
                          style={{
                            padding: '0.72rem 0.8rem',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-default)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.5rem',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                            }}
                          >
                            <strong style={{ color: 'var(--brand-navy)', fontSize: '0.92rem' }}>
                              {ord.orderCode}
                            </strong>
                            <span
                              className={`status-pill ${
                                ord.awaitingPayment ? 'status-pill--preparing' : 'status-pill--assigned'
                              }`}
                            >
                              {ord.awaitingPayment
                                ? 'All Served • Awaiting Payment'
                                : ORDER_STATUS_LABELS[ord.orderStatus] || ord.orderStatus}
                            </span>
                          </div>

                          {/* Individual Food Item Statuses & Serving Buttons */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                            {(ord.items || []).map((item, idx) => {
                              const itemStatus = deriveOrderItemStatus(item, ord.orderStatus);
                              const itemId = item.itemId || item.productId || `idx-${idx}`;
                              const totalQty = Math.max(1, Number(item.quantity || 1));
                              const servedQty = Math.min(
                                totalQty,
                                Math.max(0, Number(item.servedQuantity || 0))
                              );
                              const remQty = totalQty - servedQty;
                              const isReady = itemStatus === ITEM_STATUS.READY;
                              const readyMs = item.kitchenReadyAt ? Date.parse(item.kitchenReadyAt) : NaN;
                              const waitMs = Number.isFinite(readyMs)
                                ? Math.max(0, (item.servedAt ? Date.parse(item.servedAt) : nowMs) - readyMs)
                                : 0;
                              const isDelayed =
                                Boolean(item.delayExceeded) ||
                                (isReady && Number.isFinite(readyMs) && waitMs >= thresholdMs);
                              const isServingThis = servingItemKey.startsWith(`${ord._id}-${itemId}-`);

                              return (
                                <div
                                  key={`${ord._id}-${itemId}-${idx}`}
                                  style={{
                                    padding: '0.5rem 0.6rem',
                                    borderRadius: 6,
                                    background: '#FFFFFF',
                                    border: `1px solid ${isDelayed && isReady ? '#fca5a5' : 'var(--border-default)'}`,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 4,
                                  }}
                                >
                                  <div
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: 8,
                                    }}
                                  >
                                    <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--brand-navy)' }}>
                                      {item.productName} × {totalQty}
                                      {servedQty > 0 && remQty > 0 ? (
                                        <span style={{ fontSize: '0.74rem', color: '#0369a1', marginLeft: 6 }}>
                                          ({servedQty}/{totalQty} served)
                                        </span>
                                      ) : null}
                                    </span>
                                    <span
                                      style={{
                                        ...itemBadgeStyle(itemStatus, isDelayed),
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                        padding: '0.14rem 0.45rem',
                                        borderRadius: '999px',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {isDelayed && isReady
                                        ? 'Delayed (>8m)'
                                        : ITEM_STATUS_LABELS[itemStatus] || itemStatus}
                                    </span>
                                  </div>

                                  {isReady && item.kitchenReadyAt ? (
                                    <div
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        fontSize: '0.72rem',
                                        color: isDelayed ? '#b91c1c' : 'var(--text-secondary)',
                                        fontWeight: isDelayed ? 700 : 500,
                                      }}
                                    >
                                      <span>Ready: {formatOrderTime(item.kitchenReadyAt)}</span>
                                      <span>Wait: {formatLiveHMS(item.kitchenReadyAt, nowMs)}</span>
                                    </div>
                                  ) : itemStatus === ITEM_STATUS.SERVED && item.servedAt ? (
                                    <div style={{ fontSize: '0.72rem', color: '#0369a1' }}>
                                      Served: {formatOrderTime(item.servedAt)}
                                      {item.kitchenReadyAt
                                        ? ` • Wait ${formatDurationCompact(waitMs)}${item.delayExceeded ? ' (Delayed)' : ''}`
                                        : ''}
                                    </div>
                                  ) : null}

                                  {isReady && remQty > 0 ? (
                                    <div style={{ display: 'flex', gap: '0.4rem', marginTop: 2 }}>
                                      <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        style={{ flex: '1 1 120px', minHeight: 36 }}
                                        disabled={Boolean(servingItemKey)}
                                        onClick={() => handleServeItem(ord._id, itemId, null)}
                                      >
                                        <CheckCircle2 size={14} />
                                        {isServingThis
                                          ? 'Updating...'
                                          : remQty < totalQty
                                            ? `MARK REMAINING (${remQty}) SERVED`
                                            : 'MARK AS SERVED'}
                                      </button>
                                      {remQty > 1 ? (
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          style={{ minHeight: 36 }}
                                          disabled={Boolean(servingItemKey)}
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

                          {/* Order Time & Continuous Server-Timestamp Overall Timer */}
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              paddingTop: '0.35rem',
                              borderTop: '1px dashed var(--border-default)',
                              fontSize: '0.78rem',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <span>Order Time: {formatOrderTime(ord.createdAt)}</span>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                                fontWeight: 800,
                                fontSize: '0.86rem',
                                padding: '0.16rem 0.45rem',
                                borderRadius: 6,
                                background: '#eff6ff',
                                color: '#1d4ed8',
                                border: '1px solid #bfdbfe',
                              }}
                              aria-label={`Live timer for ${ord.orderCode}`}
                            >
                              <Clock size={12} /> {timerStr}
                            </span>
                          </div>

                          {canCancelOrder || hasPendingOrCookingItems ? (
                            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: 2 }}>
                              {canCancelOrder ? (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-touch"
                                  style={{ flex: '1 1 120px', minHeight: 38 }}
                                  onClick={() => setCancelTargetOrder(ord)}
                                >
                                  <Ban size={14} /> Cancel Order
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <CancelOrderModal
        open={Boolean(cancelTargetOrder)}
        order={cancelTargetOrder}
        tableNumber={cancelTargetOrder?.tableNumber}
        busy={cancellingOrder}
        onConfirm={handleConfirmCancelOrder}
        onCancel={() => {
          if (!cancellingOrder) setCancelTargetOrder(null);
        }}
      />

      <CloseTableModal
        open={Boolean(closeTargetTable)}
        tableNumber={closeTargetTable?.tableNumber}
        orders={closeTargetTable?.activeOrders || []}
        busy={closingTable}
        onConfirm={handleConfirmCloseTable}
        onCancel={() => {
          if (!closingTable) setCloseTargetTable(null);
        }}
      />
    </WaiterShell>
  );
}
