import React, { useMemo, useState } from 'react';
import { CheckCheck, ChefHat, Clock, Flame, CheckCircle2 } from 'lucide-react';
import { LiveShortDuration } from '../components/LiveTimers';
import {
  CHEF_VISIBLE_STATUSES,
  deriveOrderItemStatus,
  ITEM_STATUS,
  ITEM_STATUS_LABELS,
  normalizeOrderStatus,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import {
  formatOrderTime,
  formatRelativeTime,
  formatTableNoBadge,
} from '../../../../shared/utils/formatters.js';
import EmptyState from '../components/EmptyState';
import { OrderStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

export default function KitchenDashboardPage() {
  const {
    orders,
    updateKitchenOrderStatus,
    updateKitchenOrderItemStatus,
    showToast,
  } = useAdmin();
  const [queueView, setQueueView] = useState('all');
  const [busyKeys, setBusyKeys] = useState(() => new Set());
  const setKeyBusy = (key, active) => {
    setBusyKeys((prev) => {
      const next = new Set(prev);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
  };
  const isBusy = (key) => busyKeys.has(key);
  const isOrderBusy = (orderId) => Array.from(busyKeys).some((k) => k.startsWith(`${orderId}:`));

  // Chef sees ONLY accepted/active kitchen orders (ACCEPTED, PREPARING, READY)
  const kitchenOrders = useMemo(
    () => orders.filter((o) => CHEF_VISIBLE_STATUSES.includes(o.orderStatus)),
    [orders]
  );

  const { acceptedCount, preparingCount, readyCount } = useMemo(() => {
    let accepted = 0;
    let preparing = 0;
    let ready = 0;
    for (const o of kitchenOrders) {
      if (o.orderStatus === ORDER_STATUS.ACCEPTED) accepted += 1;
      else if (o.orderStatus === ORDER_STATUS.PREPARING) preparing += 1;
      else if (o.orderStatus === ORDER_STATUS.READY) ready += 1;
    }
    return { acceptedCount: accepted, preparingCount: preparing, readyCount: ready };
  }, [kitchenOrders]);

  const visibleOrders = useMemo(() => {
    const filtered = kitchenOrders.filter((order) => {
      if (queueView === 'accepted') return order.orderStatus === ORDER_STATUS.ACCEPTED;
      if (queueView === 'preparing') return order.orderStatus === ORDER_STATUS.PREPARING;
      if (queueView === 'ready') return order.orderStatus === ORDER_STATUS.READY;
      return true;
    });

    const priority = {
      [ORDER_STATUS.ACCEPTED]: 0,
      [ORDER_STATUS.PREPARING]: 1,
      [ORDER_STATUS.READY]: 2,
    };

    return filtered.sort((a, b) => {
      const pDiff = (priority[a.orderStatus] ?? 9) - (priority[b.orderStatus] ?? 9);
      if (pDiff !== 0) return pDiff;
      return new Date(a.acceptedAt || a.createdAt) - new Date(b.acceptedAt || b.createdAt);
    });
  }, [kitchenOrders, queueView]);

  const handleItemTransition = async (orderId, itemId, nextItemStatus) => {
    const key = `${orderId}:${itemId}:${nextItemStatus}`;
    const itemLockPrefix = `${orderId}:${itemId}:`;
    if (Array.from(busyKeys).some((k) => k.startsWith(itemLockPrefix))) return;
    setKeyBusy(key, true);
    try {
      await updateKitchenOrderItemStatus(orderId, itemId, nextItemStatus);
    } catch (err) {
      showToast(err.message || 'Unable to update item status.', 'error');
    } finally {
      setKeyBusy(key, false);
    }
  };

  const handleOrderTransition = async (orderId, nextStatus) => {
    const key = `${orderId}:ALL:${nextStatus}`;
    if (isOrderBusy(orderId)) return;
    setKeyBusy(key, true);
    try {
      await updateKitchenOrderStatus(orderId, nextStatus);
    } catch (err) {
      showToast(err.message || 'Unable to update kitchen order status.', 'error');
    } finally {
      setKeyBusy(key, false);
    }
  };

  return (
    <div>
      <div
        className="card"
        style={{
          padding: '1rem 1.2rem',
          marginBottom: '1.2rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.85rem',
        }}
      >
        <div className="availability-pills">
          <button
            type="button"
            className={`filter-pill ${queueView === 'all' ? 'filter-pill--active' : ''}`}
            onClick={() => setQueueView('all')}
          >
            All Accepted Queue ({kitchenOrders.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${queueView === 'accepted' ? 'filter-pill--active' : ''}`}
            onClick={() => setQueueView('accepted')}
          >
            Accepted ({acceptedCount})
          </button>
          <button
            type="button"
            className={`filter-pill ${queueView === 'preparing' ? 'filter-pill--active' : ''}`}
            onClick={() => setQueueView('preparing')}
          >
            Preparing ({preparingCount})
          </button>
          <button
            type="button"
            className={`filter-pill ${queueView === 'ready' ? 'filter-pill--active' : ''}`}
            onClick={() => setQueueView('ready')}
          >
            Ready ({readyCount})
          </button>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="badge badge-silver">{acceptedCount} ACCEPTED</span>
          <span className="badge badge-limited">{preparingCount} PREPARING</span>
          <span className="badge badge-available">{readyCount} READY</span>
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <EmptyState
          icon={ChefHat}
          title="No Active Kitchen Orders"
          description="Accepted orders appear here automatically. Mark each food item Preparing and Ready — Waiters receive Ready items directly."
        />
      ) : (
        <div className="kitchen-grid">
          {visibleOrders.map((order) => {
            const isAccepted = order.orderStatus === ORDER_STATUS.ACCEPTED;
            const isPreparing = order.orderStatus === ORDER_STATUS.PREPARING;
            const isReady = order.orderStatus === ORDER_STATUS.READY;

            const hasPendingItems = (order.items || []).some(
              (it) => deriveOrderItemStatus(it, order.orderStatus) === ITEM_STATUS.PENDING
            );
            const hasPreparingItems = (order.items || []).some(
              (it) => deriveOrderItemStatus(it, order.orderStatus) === ITEM_STATUS.PREPARING
            );

            return (
              <article
                key={order._id}
                className={`card kitchen-table-card ${
                  isAccepted
                    ? 'kitchen-table-card--alert'
                    : isPreparing
                      ? 'kitchen-table-card--preparing'
                      : isReady
                        ? 'kitchen-table-card--ready'
                        : ''
                }`}
                style={{ display: 'flex', flexDirection: 'column' }}
              >
                <header className="kitchen-table-card__head">
                  <div>
                    <div
                      style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.09em',
                        color: 'var(--brand-silver)',
                        fontWeight: 700,
                      }}
                    >
                      ORDER {order.orderCode}
                      {order.assignedWaiterName ? ` • ${order.assignedWaiterName}` : ''}
                    </div>
                    <h2 style={{ margin: 0, fontFamily: 'var(--font-heading)', fontSize: '1.38rem', color: '#FFFFFF' }}>
                      {formatTableNoBadge(order.tableNumber, order.orderType)}
                    </h2>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
                    <OrderStatusBadge status={order.orderStatus} paymentStatus={order.paymentStatus} />
                    <span style={{ fontSize: '0.74rem', color: 'var(--brand-silver)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} /> {formatOrderTime(order.createdAt)} ({formatRelativeTime(order.createdAt)})
                    </span>
                  </div>
                </header>

                <div className="kitchen-order-block" style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '0.65rem' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {(order.items || []).map((item, idx) => {
                      const itemId = item.itemId || item.productId || `idx-${idx}`;
                      const st = deriveOrderItemStatus(item, order.orderStatus);
                      const isItemPending = st === ITEM_STATUS.PENDING;
                      const isItemPreparing = st === ITEM_STATUS.PREPARING;
                      const isItemReady = st === ITEM_STATUS.READY;
                      const isItemServed = st === ITEM_STATUS.SERVED;

                      return (
                        <div
                          key={`${itemId}-${idx}`}
                          style={{
                            padding: '0.6rem 0.72rem',
                            borderRadius: 'var(--radius-sm)',
                            background: isItemReady
                              ? '#f0fdf4'
                              : isItemPreparing
                                ? '#fffbeb'
                                : isItemServed
                                  ? '#f8fafc'
                                  : '#FFFFFF',
                            border: `1px solid ${
                              isItemReady ? '#86efac' : isItemPreparing ? '#fde68a' : 'var(--border-default)'
                            }`,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <div style={{ fontWeight: 700, color: 'var(--brand-navy)', fontSize: '0.94rem' }}>
                              {item.productName}{' '}
                              <span style={{ fontWeight: 800 }}>× {item.quantity}</span>
                            </div>
                            <span
                              className={`badge ${
                                isItemReady
                                  ? 'badge-available'
                                  : isItemPreparing
                                    ? 'badge-limited'
                                    : 'badge-silver'
                              }`}
                              style={{ fontSize: '0.7rem' }}
                            >
                              {ITEM_STATUS_LABELS[st] || st}
                            </span>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                              {isItemPreparing && item.preparingAt ? (
                                <LiveShortDuration startIso={item.preparingAt} prefix="Preparing: " />
                              ) : isItemReady && item.kitchenReadyAt ? (
                                <>
                                  Ready at {formatOrderTime(item.kitchenReadyAt)} (
                                  <LiveShortDuration startIso={item.kitchenReadyAt} prefix="Wait " suffix=")" />
                                </>
                              ) : isItemServed && item.servedAt ? (
                                `Served by Waiter at ${formatOrderTime(item.servedAt)}`
                              ) : (
                                'Waiting in queue'
                              )}
                            </span>

                            <div style={{ display: 'flex', gap: '0.35rem' }}>
                              {isItemPending ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={isBusy(`${order._id}:${itemId}:${ITEM_STATUS.PREPARING}`) || isBusy(`${order._id}:${itemId}:${ITEM_STATUS.READY}`)}
                                  onClick={() =>
                                    handleItemTransition(order._id, itemId, ITEM_STATUS.PREPARING)
                                  }
                                >
                                  <Flame size={13} />
                                  {isBusy(`${order._id}:${itemId}:${ITEM_STATUS.PREPARING}`)
                                    ? 'Updating...'
                                    : 'Start Preparing'}
                                </button>
                              ) : null}

                              {isItemPending || isItemPreparing ? (
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  disabled={isBusy(`${order._id}:${itemId}:${ITEM_STATUS.PREPARING}`) || isBusy(`${order._id}:${itemId}:${ITEM_STATUS.READY}`)}
                                  onClick={() =>
                                    handleItemTransition(order._id, itemId, ITEM_STATUS.READY)
                                  }
                                >
                                  <CheckCircle2 size={13} />
                                  {isBusy(`${order._id}:${itemId}:${ITEM_STATUS.READY}`)
                                    ? 'Updating...'
                                    : 'Mark Ready'}
                                </button>
                              ) : null}

                              {isItemReady ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    color: '#15803d',
                                  }}
                                >
                                  <CheckCheck size={14} /> Visible to Waiter
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {order.customerNote ? (
                    <div
                      style={{
                        padding: '0.5rem 0.7rem',
                        borderRadius: 6,
                        background: 'var(--status-limited-bg)',
                        border: '1px solid var(--status-limited-border)',
                        color: 'var(--status-limited-text)',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                      }}
                    >
                      Special Instructions: {order.customerNote}
                    </div>
                  ) : null}

                  {(hasPendingItems || hasPreparingItems) && (order.items || []).length > 1 ? (
                    <div style={{ marginTop: 'auto', display: 'flex', gap: '0.45rem', flexWrap: 'wrap', paddingTop: '0.25rem' }}>
                      {isAccepted ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ flex: 1 }}
                          disabled={isOrderBusy(order._id)}
                          onClick={() => handleOrderTransition(order._id, ORDER_STATUS.PREPARING)}
                        >
                          <Flame size={14} /> Start All Items
                        </button>
                      ) : null}
                      {isPreparing && hasPreparingItems ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ flex: 1 }}
                          disabled={isOrderBusy(order._id)}
                          onClick={() => handleOrderTransition(order._id, ORDER_STATUS.READY)}
                        >
                          <CheckCircle2 size={14} /> Mark Remaining Ready
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
