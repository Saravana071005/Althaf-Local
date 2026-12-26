import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  QrCode,
  X,
  XCircle,
} from 'lucide-react';
import {
  normalizeOrderStatus,
  ORDER_STATUS,
  toCustomerDisplayStatus,
} from '@shared/constants/orderStatus.js';
import {
  formatCurrency,
  formatOrderDateTime,
  formatTableNoBadge,
  ORDER_SOURCE,
} from '@shared/utils/formatters.js';
import { apiRequest, createRealtimeSocket } from '../api/client';
import BrandLogo from '../components/BrandLogo';
import CustomerLayout from '../components/CustomerLayout';
import QrCodeDisplay, { downloadOrderQrPng } from '../components/QrCodeDisplay';
import { useOrdering } from '../context/OrderingContext';

const ORDER_POLL_INTERVAL_MS = 4000;

const STATUS_PROGRESSION_RANK = {
  [ORDER_STATUS.NEW]: 1,
  [ORDER_STATUS.PENDING]: 2,
  [ORDER_STATUS.ACCEPTED]: 3,
  [ORDER_STATUS.PREPARING]: 4,
  [ORDER_STATUS.READY]: 5,
  [ORDER_STATUS.SERVED]: 6,
  [ORDER_STATUS.COMPLETED]: 6,
  [ORDER_STATUS.REJECTED]: 7,
  [ORDER_STATUS.CANCELLED]: 7,
};

function normalizeOrderSnapshot(order) {
  if (!order) return null;
  return {
    ...order,
    orderStatus: normalizeOrderStatus(order.orderStatus, order.paymentStatus),
  };
}

function pickFresherOrder(current, incoming) {
  const next = normalizeOrderSnapshot(incoming);
  if (!next) return current;
  if (!current) return next;

  const curTime = Date.parse(current.updatedAt || current.createdAt || 0);
  const incTime = Date.parse(next.updatedAt || next.createdAt || 0);
  if (Number.isFinite(curTime) && Number.isFinite(incTime) && incTime !== curTime) {
    return incTime > curTime ? next : current;
  }

  const curRank = STATUS_PROGRESSION_RANK[current.orderStatus] || 0;
  const incRank = STATUS_PROGRESSION_RANK[next.orderStatus] || 0;
  return incRank >= curRank ? next : current;
}

export default function OrderSuccessPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const {
    lastOrderCode,
    activeTable,
    settings,
    showToast,
    getCancellationToken,
    cancelCustomerOrder,
  } = useOrdering();

  const targetCode =
    searchParams.get('orderId') || location.state?.order?.orderCode || lastOrderCode;

  const [order, setOrder] = useState(() => normalizeOrderSnapshot(location.state?.order || null));
  const [loading, setLoading] = useState(!location.state?.order);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const orderRef = useRef(order);
  orderRef.current = order;
  const pollInFlightRef = useRef(false);

  const fetchLatestOrder = useCallback(
    async (signal) => {
      if (!targetCode || pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const data = await apiRequest(
          `/api/orders/${encodeURIComponent(targetCode)}`,
          signal ? { signal } : undefined
        );
        if (!signal?.aborted) {
          setOrder((prev) => pickFresherOrder(prev, data));
        }
      } catch {
        // retain current snapshot cleanly
      } finally {
        pollInFlightRef.current = false;
        if (!signal?.aborted) setLoading(false);
      }
    },
    [targetCode]
  );

  useEffect(() => {
    if (!targetCode) {
      setLoading(false);
      return undefined;
    }

    let active = true;
    const abortController = new AbortController();
    fetchLatestOrder(abortController.signal);

    const socket = createRealtimeSocket();
    const normalizedTarget = targetCode.startsWith('#') ? targetCode : `#${targetCode}`;

    const subscribeToOrder = () => {
      if (!active) return;
      socket.emit('order:subscribe', {
        orderCode: normalizedTarget,
        orderId: orderRef.current?._id || undefined,
      });
      fetchLatestOrder(abortController.signal);
    };

    const handleOrderUpdated = (payload) => {
      const incoming = payload?.order;
      if (!incoming || !active) return;
      const matches =
        incoming.orderCode === targetCode ||
        incoming.orderCode === normalizedTarget ||
        incoming._id === targetCode ||
        (orderRef.current?._id && incoming._id === orderRef.current._id);
      if (matches) {
        setOrder((prev) => pickFresherOrder(prev, incoming));
      }
    };

    socket.on('connect', subscribeToOrder);
    socket.on('order_updated', handleOrderUpdated);
    socket.on('order:updated', handleOrderUpdated);
    if (socket.connected) subscribeToOrder();

    const pollTimer = window.setInterval(() => {
      if (active && !socket.connected) {
        fetchLatestOrder(abortController.signal);
      }
    }, ORDER_POLL_INTERVAL_MS);

    return () => {
      active = false;
      abortController.abort();
      socket.off('connect', subscribeToOrder);
      socket.off('order_updated', handleOrderUpdated);
      socket.off('order:updated', handleOrderUpdated);
      socket.disconnect();
      window.clearInterval(pollTimer);
    };
  }, [targetCode, fetchLatestOrder]);

  // Non-PII Order Identification QR generated strictly after saved order exists
  const orderIdentificationQrValue = useMemo(() => {
    if (!order?._id || !order?.orderCode) return '';
    if (order.orderQrValue) return order.orderQrValue;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://altaf-food-court-ordering.vercel.app';
    const refPart = order.orderQrRef ? `&ref=${encodeURIComponent(order.orderQrRef)}` : '';
    return `${origin}/order-success?orderId=${encodeURIComponent(order.orderCode)}${refPart}`;
  }, [order]);

  const effectiveTable = order?.tableNumber || activeTable;

  if (loading) {
    return (
      <CustomerLayout activeTable={effectiveTable} showCartLink={false}>
        <div className="container" style={{ padding: '3rem 1rem', textAlign: 'center' }}>
          <div className="card" style={{ padding: '2rem', maxWidth: 480, margin: '0 auto' }}>
            Loading your order confirmation...
          </div>
        </div>
      </CustomerLayout>
    );
  }

  if (!order) {
    return (
      <CustomerLayout showCartLink={false} showSessionBadge={false}>
        <div className="container" style={{ padding: '3rem 1rem' }}>
          <div className="empty-state">
            <h2 className="empty-state__title">Order Not Found</h2>
            <p className="empty-state__desc">Return to the menu to start a fresh dining order.</p>
            <Link to="/" className="btn btn-primary">
              Browse Menu
            </Link>
          </div>
        </div>
      </CustomerLayout>
    );
  }

  const normalizedStatus = normalizeOrderStatus(order.orderStatus, order.paymentStatus);
  const customerStatus = toCustomerDisplayStatus(normalizedStatus);
  const isPending = customerStatus === ORDER_STATUS.PENDING;
  const isAccepted = customerStatus === ORDER_STATUS.ACCEPTED;
  const isServed = customerStatus === ORDER_STATUS.SERVED;
  const isCancelled = customerStatus === ORDER_STATUS.CANCELLED;

  const hasCancelToken = Boolean(getCancellationToken(order));
  const canSelfCancel = isPending && hasCancelToken;

  const handleDownloadOrderQr = async () => {
    try {
      await downloadOrderQrPng({
        orderCode: order.orderCode,
        targetUrl: orderIdentificationQrValue,
        restaurantName: settings?.restaurantName || 'ALTHAF FOOD COURT',
      });
      showToast('Order QR downloaded.', 'success');
    } catch (err) {
      showToast(err?.message || 'Unable to download Order QR.', 'error');
    }
  };

  const handleConfirmCancellation = async () => {
    if (cancelling) return;
    setCancelError('');
    setCancelling(true);
    try {
      const updated = await cancelCustomerOrder(order);
      setOrder((prev) => pickFresherOrder(prev, updated));
      setCancelModalOpen(false);
    } catch (err) {
      const msg = err?.message || 'Unable to cancel this order.';
      setCancelError(msg);
      showToast(msg, 'error');
      setCancelModalOpen(false);
      fetchLatestOrder();
    } finally {
      setCancelling(false);
    }
  };

  return (
    <CustomerLayout activeTable={effectiveTable} showCartLink={false}>
      <div className="container" style={{ padding: '1.35rem 1rem 3.5rem' }}>
        <div className="card order-success-card">
          <div className="order-success-card__header">
            <BrandLogo size="sm" />
            <div
              className={`order-success-icon ${
                isCancelled ? 'order-success-icon--cancelled' : 'order-success-icon--ok'
              }`}
            >
              {isCancelled ? <XCircle size={28} /> : <CheckCircle2 size={28} />}
            </div>
            <h1 className="order-success-card__title">
              {isCancelled
                ? 'Order Cancelled'
                : isServed
                  ? 'Order Completed'
                  : isAccepted
                    ? 'Order Accepted by Kitchen'
                    : 'Order Placed Successfully'}
            </h1>
            <p className="order-success-card__sub">
              {isCancelled
                ? 'This order has been cancelled and removed from the kitchen queue.'
                : isServed
                  ? 'Your order has been completed. Enjoy your meal!'
                  : isAccepted
                    ? 'Our kitchen team has accepted your order and started preparing it.'
                    : 'Your order is queued for kitchen acceptance.'}
            </p>
          </div>

          {/* ORDER NUMBER & LIVE STATUS SPOTLIGHT */}
          <div className="order-code-spotlight">
            <div className="order-code-spotlight__label">
              Order Number •{' '}
              {formatTableNoBadge(order.tableNumber, order.orderType, ORDER_SOURCE.CUSTOMER_ONLINE)}
            </div>
            <div className="order-code-spotlight__code">{order.orderCode}</div>
            <div className="order-code-spotlight__meta">
              Total: <strong>{formatCurrency(order.totalAmount)}</strong> •{' '}
              {formatOrderDateTime(order.createdAt)}
            </div>
            <div style={{ marginTop: '0.55rem' }}>
              <span
                className={`badge ${
                  isCancelled
                    ? 'badge-unavailable'
                    : isServed
                      ? 'badge-available'
                      : isAccepted
                        ? 'badge-silver'
                        : 'badge-limited'
                }`}
              >
                Status: {isCancelled ? 'CANCELLED' : isServed ? 'COMPLETED' : isAccepted ? normalizedStatus : 'AWAITING ACCEPTANCE'}
              </span>
            </div>
          </div>

          {/* ORDER IDENTIFICATION QR CODE (NOT A PAYMENT QR) */}
          {!isCancelled && orderIdentificationQrValue ? (
            <section className="order-id-qr-panel" aria-label="Order Identification QR Code">
              <div className="order-id-qr-panel__badge">
                <QrCode size={13} /> ORDER IDENTIFICATION QR
              </div>
              <QrCodeDisplay
                value={orderIdentificationQrValue}
                size={180}
                alt={`Order ${order.orderCode} Identification QR`}
              />
              <div className="order-id-qr-panel__caption">
                Show this QR at the counter or scan it to view live order updates for{' '}
                <strong>Order {order.orderCode}</strong>. Contains no personal or payment data.
              </div>
              <div className="order-id-qr-panel__actions">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setQrModalOpen(true)}
                >
                  <Eye size={14} /> View Large QR
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleDownloadOrderQr}
                >
                  <Download size={14} /> Download QR
                </button>
              </div>
            </section>
          ) : null}

          {/* ORDERED ITEMS & OPTIONAL DETAILS SUMMARY */}
          <div className="order-items-box">
            <h2 className="order-items-box__title">Ordered Items</h2>
            {order.customerName ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: '0.55rem' }}>
                Name: <strong style={{ color: 'var(--brand-navy)' }}>{order.customerName}</strong>
              </div>
            ) : null}
            {(order.items || []).map((i, idx) => (
              <div key={`${i.productId || idx}-${idx}`} className="order-items-box__row">
                <span>
                  {i.productName} × {i.quantity}{' '}
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                    ({formatCurrency(i.unitPrice)} each)
                  </span>
                </span>
                <strong>{formatCurrency(i.lineTotal)}</strong>
              </div>
            ))}
            {order.customerNote ? (
              <div className="order-items-box__note">
                <strong>Note:</strong> {order.customerNote}
              </div>
            ) : null}
            {Number(order.couponDiscountAmount || 0) > 0 ? (
              <div className="summary-line" style={{ color: 'var(--status-available-text)', fontWeight: 600, marginTop: 6 }}>
                <span>Coupon ({order.appliedCoupon?.code || 'COUPON'})</span>
                <span>−{formatCurrency(order.couponDiscountAmount)}</span>
              </div>
            ) : null}
            <div className="summary-line summary-line--total" style={{ marginTop: 8 }}>
              <span>Order Total</span>
              <span>{formatCurrency(order.totalAmount)}</span>
            </div>
          </div>

          {cancelError ? (
            <div role="alert" className="cart-alert-banner" style={{ marginTop: '0.9rem' }}>
              {cancelError}
            </div>
          ) : null}

          {!isCancelled && !isServed && canSelfCancel ? (
            <div className="order-cancel-bar">
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Need to cancel before kitchen acceptance?
              </div>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={cancelling}
                onClick={() => setCancelModalOpen(true)}
              >
                <XCircle size={15} /> {cancelling ? 'Cancelling...' : 'Cancel Order'}
              </button>
            </div>
          ) : null}

          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1.25rem' }}>
            <Link to="/" className="btn btn-primary btn-lg">
              Order More Dishes <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </div>

      {/* LARGE ORDER QR MODAL */}
      {qrModalOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Order ${order.orderCode} QR Preview`}
          onClick={() => setQrModalOpen(false)}
        >
          <div className="modal-card modal-card--sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">Order {order.orderCode} QR</h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setQrModalOpen(false)}
                aria-label="Close QR Preview"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem' }}>
              <QrCodeDisplay
                value={orderIdentificationQrValue}
                size={260}
                alt={`Order ${order.orderCode} Large QR`}
              />
              <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
                Order Identification QR only (Order {order.orderCode})
              </span>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={handleDownloadOrderQr}>
                <Download size={15} /> Download PNG
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cancel-order-title">
          <div className="modal-card modal-card--sm">
            <div className="modal-header">
              <div className="modal-title-row">
                <span className="modal-icon-circle" style={{ background: 'var(--status-unavailable-bg)', color: 'var(--status-unavailable-text)' }}>
                  <AlertTriangle size={20} />
                </span>
                <h3 id="cancel-order-title" className="modal-title">
                  Cancel Order {order.orderCode}?
                </h3>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setCancelModalOpen(false)}
                aria-label="Close cancellation dialog"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Are you sure you want to cancel Order <strong>{order.orderCode}</strong>?
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-outline"
                disabled={cancelling}
                onClick={() => setCancelModalOpen(false)}
              >
                Keep Order
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={cancelling}
                onClick={handleConfirmCancellation}
              >
                {cancelling ? 'Cancelling...' : 'Yes, Cancel Order'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </CustomerLayout>
  );
}
