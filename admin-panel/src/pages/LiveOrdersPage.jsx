import React, { useMemo, useState } from 'react';
import {
  Search,
  Clock,
  CheckCircle2,
  XCircle,
  Utensils,
  CheckCheck,
  ChefHat,
  ThumbsUp,
  Ban,
} from 'lucide-react';
import {
  CHEF_VISIBLE_STATUSES,
  deriveOrderItemStatus,
  ITEM_STATUS,
  ITEM_STATUS_LABELS,
  normalizeOrderStatus,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import { PAYMENT_STATUS } from '../../../../shared/constants/payment.js';
import {
  formatCurrency,
  formatOrderSourceLabel,
  formatOrderTime,
  formatRelativeTime,
  formatTableNoBadge,
  ORDER_SOURCE,
  resolveOrderSource,
} from '../../../../shared/utils/formatters.js';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

const STATUS_FILTERS = [
  { key: 'ACTIVE', label: 'Active Orders' },
  { key: 'ALL', label: 'All Orders' },
  { key: ORDER_STATUS.NEW, label: 'New' },
  { key: ORDER_STATUS.PENDING, label: 'Pending' },
  { key: ORDER_STATUS.ACCEPTED, label: 'Accepted' },
  { key: ORDER_STATUS.PREPARING, label: 'Preparing' },
  { key: ORDER_STATUS.READY, label: 'Ready' },
  { key: ORDER_STATUS.SERVED, label: 'Completed' },
  { key: ORDER_STATUS.REJECTED, label: 'Rejected / Cancelled' },
];

function isLiveActiveOrder(order) {
  const st = order.orderStatus;
  if (st === ORDER_STATUS.CANCELLED || st === ORDER_STATUS.REJECTED) return false;
  const isServed = st === ORDER_STATUS.SERVED || st === ORDER_STATUS.COMPLETED;
  if (isServed && order.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE) return false;
  if (order.paymentStatus === PAYMENT_STATUS.PAID && (isServed || Boolean(order.sessionClosedAt))) {
    return false;
  }
  return true;
}

export default function LiveOrdersPage() {
  const { orders, updateOrderStatus, markOrderPaid, showToast } = useAdmin();
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [tableFilter, setTableFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionOrder, setActionOrder] = useState(null); // { order, actionStatus: 'REJECTED' | 'CANCELLED' }
  const [busyOrderId, setBusyOrderId] = useState('');

  const normalizedOrders = useMemo(
    () =>
      orders.map((order) => ({
        ...order,
        orderType: order.orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINING',
        orderSource: resolveOrderSource(order),
        orderStatus: normalizeOrderStatus(order.orderStatus, order.paymentStatus),
      })),
    [orders]
  );

  const countForFilter = (key) => {
    if (key === 'ALL') return normalizedOrders.length;
    if (key === 'ACTIVE') return normalizedOrders.filter(isLiveActiveOrder).length;
    if (key === ORDER_STATUS.REJECTED) {
      return normalizedOrders.filter(
        (o) => o.orderStatus === ORDER_STATUS.REJECTED || o.orderStatus === ORDER_STATUS.CANCELLED
      ).length;
    }
    return normalizedOrders.filter((o) => o.orderStatus === key).length;
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedOrders.filter((order) => {
      const matchStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'ACTIVE'
            ? isLiveActiveOrder(order)
            : statusFilter === ORDER_STATUS.REJECTED
              ? order.orderStatus === ORDER_STATUS.REJECTED ||
                order.orderStatus === ORDER_STATUS.CANCELLED
              : order.orderStatus === statusFilter;

      const matchTable =
        tableFilter === 'ALL' ||
        (tableFilter === 'CUSTOMER_ONLINE'
          ? order.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE
          : tableFilter === 'TAKEAWAY'
            ? order.orderType === 'TAKEAWAY'
            : order.tableNumber === Number(tableFilter));

      const matchQ =
        !q ||
        order.orderCode.toLowerCase().includes(q) ||
        formatOrderSourceLabel(order).toLowerCase().includes(q) ||
        formatTableNoBadge(order.tableNumber, order.orderType, order.orderSource).toLowerCase().includes(q) ||
        String(order.paymentReference || '').toLowerCase().includes(q) ||
        (q &&
          (order.customerName?.toLowerCase().includes(q) ||
            order.customerMobile?.toLowerCase().includes(q))) ||
        order.items.some((i) => i.productName.toLowerCase().includes(q));
      return matchStatus && matchTable && matchQ;
    });
  }, [normalizedOrders, statusFilter, tableFilter, searchQuery]);

  const handleStatusAction = async (orderId, targetStatus) => {
    if (busyOrderId === orderId) return;
    setBusyOrderId(orderId);
    try {
      await updateOrderStatus(orderId, targetStatus);
    } catch (err) {
      showToast(err.message || `Unable to update order to ${targetStatus}.`, 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleMarkPaid = async (orderId) => {
    if (busyOrderId === orderId) return;
    setBusyOrderId(orderId);
    try {
      await markOrderPaid(orderId);
    } catch (err) {
      showToast(err.message || 'Unable to verify payment.', 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleConfirmRejectOrCancel = async () => {
    if (!actionOrder || busyOrderId) return;
    const { order, actionStatus } = actionOrder;
    setBusyOrderId(order._id);
    try {
      await updateOrderStatus(order._id, actionStatus);
      setActionOrder(null);
    } catch (err) {
      showToast(err.message || 'Unable to update order.', 'error');
    } finally {
      setBusyOrderId('');
    }
  };

  return (
    <div>
      <div className="card" style={{ padding: '1rem 1.15rem', marginBottom: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
          <div className="search-input-wrap" style={{ maxWidth: 320 }}>
            <Search size={16} className="search-input-wrap__icon" />
            <input
              type="search"
              className="input-field search-input-wrap__input"
              placeholder="Search #orderCode, Customer Online, Table, Dish..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 155 }}
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            aria-label="Filter by table"
          >
            <option value="ALL">All Tables &amp; Types</option>
            {[1, 2, 3, 4, 5, 6].map((num) => (
              <option key={num} value={String(num)}>
                TABLE NO: {String(num).padStart(2, '0')}
              </option>
            ))}
            <option value="CUSTOMER_ONLINE">Customer Online</option>
            <option value="TAKEAWAY">Takeaway</option>
          </select>
          <span style={{ fontSize: '0.84rem', color: 'var(--color-muted)', fontWeight: 600 }}>
            {filteredOrders.length} orders
          </span>
        </div>

        <div className="filter-pills-scroll">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`filter-pill ${statusFilter === f.key ? 'filter-pill--active' : ''}`}
              onClick={() => setStatusFilter(f.key)}
            >
              {f.label} ({countForFilter(f.key)})
            </button>
          ))}
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No orders matching filter"
          description="Incoming orders from Customer Ordering appear here immediately for Admin acceptance."
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
          {filteredOrders.map((order) => {
            const isBusy = busyOrderId === order._id;
            const isNewOrPending =
              order.orderStatus === ORDER_STATUS.NEW ||
              order.orderStatus === ORDER_STATUS.PENDING;
            const isInKitchen = CHEF_VISIBLE_STATUSES.includes(order.orderStatus);
            const isServed = order.orderStatus === ORDER_STATUS.SERVED;
            const isRejectedOrCancelled =
              order.orderStatus === ORDER_STATUS.REJECTED ||
              order.orderStatus === ORDER_STATUS.CANCELLED;
            const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;
            const isOnlineOrder = order.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE;

            return (
              <article key={order._id} className="card" style={{ padding: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '1.15rem', color: 'var(--brand-navy)' }}>
                        ORDER {order.orderCode}
                      </strong>
                      <span className="badge badge-navy" style={{ fontWeight: 800 }}>
                        {formatTableNoBadge(order.tableNumber, order.orderType, order.orderSource)}
                      </span>
                      <span
                        className={`badge ${
                          order.orderSource === ORDER_SOURCE.CUSTOMER_ONLINE
                            ? 'badge-online'
                            : 'badge-silver'
                        }`}
                      >
                        {formatOrderSourceLabel(order)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      {formatOrderTime(order.createdAt)} ({formatRelativeTime(order.createdAt)})
                      {(order.customerName || order.customerMobile) ? (
                        <span>
                          {' '}•{' '}
                          <strong style={{ color: 'var(--brand-navy)' }}>
                            {order.customerName || 'Guest'}
                          </strong>
                          {order.customerMobile ? ` (${order.customerMobile})` : ''}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <OrderStatusBadge status={order.orderStatus} paymentStatus={order.paymentStatus} />
                </div>

                <div style={{ background: 'var(--color-ivory)', borderRadius: 'var(--radius-sm)', padding: '0.7rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.32rem', fontSize: '0.88rem' }}>
                  {order.items.map((item, idx) => {
                    const itemSt = deriveOrderItemStatus(item, order.orderStatus);
                    return (
                      <div key={`${item.itemId || item.productId || idx}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>
                          {item.productName} × <strong>{item.quantity}</strong>
                          <span
                            className={`badge ${
                              itemSt === ITEM_STATUS.READY
                                ? 'badge-available'
                                : itemSt === ITEM_STATUS.PREPARING
                                  ? 'badge-limited'
                                  : 'badge-silver'
                            }`}
                            style={{ marginLeft: 6, fontSize: '0.68rem' }}
                          >
                            {item.delayExceeded ? 'DELAYED • ' : ''}
                            {ITEM_STATUS_LABELS[itemSt] || itemSt}
                          </span>
                        </span>
                        <span style={{ fontWeight: 600 }}>{formatCurrency(item.lineTotal)}</span>
                      </div>
                    );
                  })}
                  {order.customerNote ? (
                    <div style={{ marginTop: 4, paddingTop: 4, borderTop: '1px dashed var(--border-strong)', fontSize: '0.78rem', color: 'var(--status-limited-text)', fontWeight: 600 }}>
                      Special Instructions: {order.customerNote}
                    </div>
                  ) : null}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
                    <strong style={{ fontSize: '1.1rem', color: 'var(--color-burgundy-dark)' }}>{formatCurrency(order.totalAmount)}</strong>
                    {Number(order.originalSubtotalAmount || 0) > Number(order.totalAmount || 0) && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textDecoration: 'line-through' }}>
                        {formatCurrency(order.originalSubtotalAmount)}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    {order.paymentMethod ? (
                      <span className="badge badge-silver">{order.paymentMethod}</span>
                    ) : null}
                    {(!isOnlineOrder || order.paymentMethod || isPaid) ? (
                      <PaymentStatusBadge status={order.paymentStatus} />
                    ) : (
                      <span className="badge badge-silver">ORDER ONLY</span>
                    )}
                    {order.paymentReference ? (
                      <span className="badge badge-silver" title="Transaction Reference">
                        Ref: {order.paymentReference}
                      </span>
                    ) : null}
                  </div>
                </div>
                {(Number(order.productOfferDiscountAmount || 0) > 0 ||
                  Number(order.couponDiscountAmount || 0) > 0) && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.35rem',
                      marginTop: '0.35rem',
                      fontSize: '0.75rem',
                      color: '#15803d',
                      fontWeight: 600,
                    }}
                  >
                    {Number(order.productOfferDiscountAmount || 0) > 0 && (
                      <span className="badge badge-available" style={{ fontSize: '0.7rem' }}>
                        Offer -{formatCurrency(order.productOfferDiscountAmount)}
                      </span>
                    )}
                    {Number(order.couponDiscountAmount || 0) > 0 && (
                      <span className="badge badge-available" style={{ fontSize: '0.7rem' }}>
                        {order.appliedCoupon?.code || 'COUPON'} -{formatCurrency(order.couponDiscountAmount)}
                      </span>
                    )}
                  </div>
                )}

                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {isNewOrPending ? (
                    <>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-burgundy)', fontWeight: 600 }}>
                        Awaiting Admin approval (hidden from Chef until accepted)
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleStatusAction(order._id, ORDER_STATUS.ACCEPTED)}
                        >
                          <ThumbsUp size={14} /> {isBusy ? 'Saving...' : 'Accept Order'}
                        </button>
                        {!isOnlineOrder && !isPaid ? (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            disabled={isBusy}
                            onClick={() => handleMarkPaid(order._id)}
                          >
                            <CheckCircle2 size={14} /> Mark Paid
                          </button>
                        ) : null}
                        {!isOnlineOrder ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={isBusy}
                            onClick={() => setActionOrder({ order, actionStatus: ORDER_STATUS.REJECTED })}
                          >
                            <Ban size={14} /> Reject
                          </button>
                        ) : null}
                      </div>
                    </>
                  ) : isInKitchen ? (
                    <>
                      <div style={{ fontSize: '0.78rem', color: 'var(--status-available-text)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <ChefHat size={14} /> Live on Chef Dashboard ({order.orderStatus})
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        {!isOnlineOrder && !isPaid ? (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            disabled={isBusy}
                            onClick={() => handleMarkPaid(order._id)}
                          >
                            <CheckCircle2 size={14} /> Mark Paid
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleStatusAction(order._id, ORDER_STATUS.SERVED)}
                        >
                          <Utensils size={14} /> {isBusy ? 'Saving...' : isOnlineOrder ? 'Mark as Completed' : 'Mark Completed'}
                        </button>
                        {!isOnlineOrder ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={isBusy}
                            title="Cancel accepted order"
                            onClick={() => setActionOrder({ order, actionStatus: ORDER_STATUS.CANCELLED })}
                          >
                            <XCircle size={14} />
                          </button>
                        ) : null}
                      </div>
                    </>
                  ) : isServed ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="badge badge-available">
                        <CheckCheck size={14} /> Completed • SERVED
                      </span>
                      <span style={{ fontSize: '0.76rem', color: 'var(--color-muted)' }}>
                        Payment: {order.paymentStatus}
                      </span>
                    </div>
                  ) : isRejectedOrCancelled ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="badge badge-unavailable">
                        <XCircle size={14} /> {order.orderStatus}
                      </span>
                      {isPaid ? (
                        <span style={{ fontSize: '0.76rem', color: 'var(--status-unavailable-text)', fontWeight: 600 }}>
                          Paid — process refund manually
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(actionOrder)}
        title={actionOrder?.actionStatus === ORDER_STATUS.REJECTED ? 'Reject Customer Order?' : 'Cancel Active Order?'}
        message={
          actionOrder
            ? actionOrder.order.paymentStatus === PAYMENT_STATUS.PAID
              ? `Order ${actionOrder.order.orderCode} is PAID (${formatCurrency(actionOrder.order.totalAmount)}). Confirm ${actionOrder.actionStatus}? (Manual refund required if paid.)`
              : `Confirm ${actionOrder.actionStatus} for Order ${actionOrder.order.orderCode}? It will not be sent to Kitchen.`
            : ''
        }
        confirmLabel={actionOrder?.actionStatus === ORDER_STATUS.REJECTED ? 'Reject Order' : 'Cancel Order'}
        variant="danger"
        onConfirm={handleConfirmRejectOrCancel}
        onCancel={() => setActionOrder(null)}
      />
    </div>
  );
}
