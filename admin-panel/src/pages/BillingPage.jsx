import React, { useMemo, useState } from 'react';
import { CheckCircle2, Printer, Receipt, Search, X } from 'lucide-react';
import { normalizeOrderStatus, ORDER_STATUS } from '../../../../shared/constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../../../../shared/constants/payment.js';
import {
  formatCurrency,
  formatOrderDateTime,
  formatTableLabel,
} from '../../../../shared/utils/formatters.js';
import BrandLogo from '../components/BrandLogo';
import EmptyState from '../components/EmptyState';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import TakeawayReceiptModal from '../components/TakeawayReceiptModal';
import { useAdmin } from '../context/AdminContext';
import { formatProductCode, GST_MODES } from '../utils/takeawayTax';

export default function BillingPage() {
  const {
    orders,
    settings,
    printerConfig,
    markOrderPaid,
    markTakeawayBillPaid,
    logTakeawayPrintResult,
    showToast,
  } = useAdmin();
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');
  const [billOrderId, setBillOrderId] = useState(null);
  const [markingId, setMarkingId] = useState('');

  const normalizedOrders = useMemo(
    () =>
      orders.map((ord) => ({
        ...ord,
        orderStatus: normalizeOrderStatus(ord.orderStatus, ord.paymentStatus),
      })),
    [orders]
  );

  const billOrder = useMemo(
    () => normalizedOrders.find((o) => o._id === billOrderId) || null,
    [normalizedOrders, billOrderId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return normalizedOrders.filter((o) => {
      const isCancelledOrRejected =
        o.orderStatus === ORDER_STATUS.CANCELLED || o.orderStatus === ORDER_STATUS.REJECTED;
      if (isCancelledOrRejected && tab === 'pending') return false;
      const matchTab =
        tab === 'all' ||
        (tab === 'pending' && o.paymentStatus === PAYMENT_STATUS.PENDING) ||
        (tab === 'paid' && o.paymentStatus === PAYMENT_STATUS.PAID);
      const matchQ =
        !q ||
        o.orderCode.toLowerCase().includes(q) ||
        String(o.billNumber || '').toLowerCase().includes(q) ||
        String(o.billedBy?.name || '').toLowerCase().includes(q) ||
        formatTableLabel(o.tableNumber, o.orderType).toLowerCase().includes(q);
      return matchTab && matchQ;
    });
  }, [normalizedOrders, tab, search]);

  const pendingCash = normalizedOrders
    .filter(
      (o) =>
        o.paymentStatus === PAYMENT_STATUS.PENDING &&
        o.orderStatus !== ORDER_STATUS.CANCELLED &&
        o.orderStatus !== ORDER_STATUS.REJECTED &&
        o.paymentMethod === PAYMENT_METHODS.CASH
    )
    .reduce((s, o) => s + Number(o.totalAmount || 0), 0);

  const pendingUpi = normalizedOrders
    .filter(
      (o) =>
        o.paymentStatus === PAYMENT_STATUS.PENDING &&
        o.orderStatus !== ORDER_STATUS.CANCELLED &&
        o.orderStatus !== ORDER_STATUS.REJECTED &&
        o.paymentMethod === PAYMENT_METHODS.UPI
    )
    .reduce((s, o) => s + Number(o.totalAmount || 0), 0);

  const handleMarkPaid = async (orderId) => {
    if (markingId === orderId) return;
    setMarkingId(orderId);
    try {
      const target = normalizedOrders.find((o) => o._id === orderId);
      if (target?.orderType === 'TAKEAWAY') {
        await markTakeawayBillPaid(orderId, {});
      } else {
        await markOrderPaid(orderId);
      }
    } catch (err) {
      showToast(err.message || 'Unable to verify payment.', 'error');
    } finally {
      setMarkingId('');
    }
  };

  return (
    <div>
      <div className="kpi-grid no-print" style={{ marginBottom: '1.15rem' }}>
        <div className="card kpi-card">
          <div className="kpi-card__label">Pending Cash Counter</div>
          <div className="kpi-card__value">{formatCurrency(pendingCash)}</div>
          <div className="kpi-card__sub">Verify order code before marking Paid</div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-card__label">Pending UPI Verification</div>
          <div className="kpi-card__value">{formatCurrency(pendingUpi)}</div>
          <div className="kpi-card__sub">Confirm UPI receipt before marking Paid</div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-card__label">Paid Bills</div>
          <div className="kpi-card__value">
            {normalizedOrders.filter((o) => o.paymentStatus === PAYMENT_STATUS.PAID).length}
          </div>
          <div className="kpi-card__sub">Completed settlements</div>
        </div>
      </div>

      <div className="card no-print" style={{ padding: '1rem 1.15rem', marginBottom: '1.15rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.8rem' }}>
        <div className="availability-pills">
          <button type="button" className={`filter-pill ${tab === 'pending' ? 'filter-pill--active' : ''}`} onClick={() => setTab('pending')}>Pending Payments</button>
          <button type="button" className={`filter-pill ${tab === 'paid' ? 'filter-pill--active' : ''}`} onClick={() => setTab('paid')}>Paid Bills</button>
          <button type="button" className={`filter-pill ${tab === 'all' ? 'filter-pill--active' : ''}`} onClick={() => setTab('all')}>All Orders</button>
        </div>
        <div className="search-input-wrap" style={{ maxWidth: 260 }}>
          <Search size={16} className="search-input-wrap__icon" />
          <input type="search" className="input-field search-input-wrap__input" placeholder="Search #code or Table..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Receipt} title="No matching bills" description="Bills matching the active payment filter will appear here." />
      ) : (
        <div className="card no-print" style={{ overflow: 'hidden' }}>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order Code</th>
                  <th>Table</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Method</th>
                  <th>Payment</th>
                  <th>Order Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((ord) => {
                  const isMarking = markingId === ord._id;
                  return (
                    <tr key={ord._id}>
                      <td>
                        <strong>{ord.billNumber || ord.orderCode}</strong>
                        {ord.orderType === 'TAKEAWAY' ? (
                          <span className="badge badge-navy" style={{ marginLeft: 6, fontSize: '0.66rem', padding: '0.08rem 0.4rem' }}>
                            TAKEAWAY
                          </span>
                        ) : null}
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{formatOrderDateTime(ord.createdAt)}</div>
                        {ord.billedBy?.name ? (
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            Billed By: <strong>{ord.billedBy.name}</strong>
                          </div>
                        ) : null}
                        {(ord.customerName || ord.customerMobile) ? (
                          <div style={{ fontSize: '0.76rem', color: 'var(--brand-navy)', fontWeight: 600 }}>
                            {ord.customerName || 'Guest'}
                            {ord.customerMobile ? ` • ${ord.customerMobile}` : ''}
                          </div>
                        ) : null}
                      </td>
                      <td>{formatTableLabel(ord.tableNumber, ord.orderType, ord.orderSource)}</td>
                      <td style={{ maxWidth: 240 }}>
                        {ord.items
                          .map((i) =>
                            ord.orderType === 'TAKEAWAY'
                              ? `#${formatProductCode(i)} ${i.productName} ×${i.quantity}`
                              : `${i.productName} ×${i.quantity}`
                          )
                          .join(', ')}
                      </td>
                      <td>
                        <strong>{formatCurrency(ord.totalAmount)}</strong>
                        {(Number(ord.productOfferDiscountAmount || 0) > 0 ||
                          Number(ord.couponDiscountAmount || 0) > 0) && (
                          <div style={{ fontSize: '0.74rem', color: '#15803d', marginTop: '0.15rem' }}>
                            {Number(ord.productOfferDiscountAmount || 0) > 0 && (
                              <span>Offer -{formatCurrency(ord.productOfferDiscountAmount)} </span>
                            )}
                            {Number(ord.couponDiscountAmount || 0) > 0 && (
                              <span>
                                {ord.appliedCoupon?.code || 'COUPON'} -{formatCurrency(ord.couponDiscountAmount)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td><span className="badge badge-silver">{ord.paymentMethod || 'Counter'}</span></td>
                      <td><PaymentStatusBadge status={ord.paymentStatus} /></td>
                      <td><OrderStatusBadge status={ord.orderStatus} paymentStatus={ord.paymentStatus} /></td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                          {ord.paymentStatus === PAYMENT_STATUS.PENDING &&
                          ord.orderStatus !== ORDER_STATUS.CANCELLED &&
                          ord.orderStatus !== ORDER_STATUS.REJECTED ? (
                            <button
                              type="button"
                              className="btn btn-success btn-sm"
                              disabled={isMarking}
                              onClick={() => handleMarkPaid(ord._id)}
                            >
                              <CheckCircle2 size={14} /> {isMarking ? 'Saving...' : 'Mark Paid'}
                            </button>
                          ) : null}
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setBillOrderId(ord._id)}>
                            <Printer size={14} /> Bill
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {billOrder && billOrder.orderType === 'TAKEAWAY' ? (
        <TakeawayReceiptModal
          bill={billOrder}
          settings={settings}
          printerConfig={printerConfig}
          initialPrintError={billOrder.lastPrintStatus === 'FAILED' ? billOrder.lastPrintError || '' : ''}
          onClose={() => setBillOrderId(null)}
          onMarkPaid={markTakeawayBillPaid}
          onLogPrintResult={logTakeawayPrintResult}
          showToast={showToast}
        />
      ) : null}

      {billOrder && billOrder.orderType !== 'TAKEAWAY' ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-card--sm">
            <div className="modal-header no-print">
              <h3 className="modal-title">Receipt — {billOrder.orderCode}</h3>
              <button type="button" className="modal-close-btn" onClick={() => setBillOrderId(null)}><X size={18} /></button>
            </div>
            <div className="modal-body" style={{ background: '#fff' }}>
              <div style={{ textAlign: 'center', marginBottom: '0.9rem', paddingBottom: '0.8rem', borderBottom: '1px dashed #ccc' }}>
                <BrandLogo size="sm" />
                <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)', marginTop: 6 }}>{settings?.address}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)' }}>Tel: {settings?.phone}</div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 4 }}><span>Order:</span><strong>{billOrder.orderCode}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 4 }}><span>Table:</span><strong>{formatTableLabel(billOrder.tableNumber, billOrder.orderType)}</strong></div>
              {billOrder.customerName ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 4 }}>
                  <span>Customer:</span>
                  <strong>{billOrder.customerName} ({billOrder.customerMobile})</strong>
                </div>
              ) : null}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 10 }}><span>Date:</span><span>{formatOrderDateTime(billOrder.createdAt)}</span></div>
              <div style={{ borderTop: '1px dashed #ccc', borderBottom: '1px dashed #ccc', padding: '0.6rem 0', marginBottom: '0.75rem' }}>
                {billOrder.items.map((item, idx) => (
                  <div key={`${item.productId}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: 4 }}>
                    <span>{item.productName} × {item.quantity} ({formatCurrency(item.unitPrice)})</span>
                    <strong>{formatCurrency(item.lineTotal)}</strong>
                  </div>
                ))}
              </div>
              {Number(billOrder.originalSubtotalAmount || 0) > Number(billOrder.totalAmount || 0) && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                  <span>Original Subtotal</span>
                  <span>{formatCurrency(billOrder.originalSubtotalAmount)}</span>
                </div>
              )}
              {Number(billOrder.productOfferDiscountAmount || 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', color: '#15803d', marginBottom: '0.25rem' }}>
                  <span>Product Offer Savings</span>
                  <span>-{formatCurrency(billOrder.productOfferDiscountAmount)}</span>
                </div>
              )}
              {Number(billOrder.couponDiscountAmount || 0) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', color: '#15803d', marginBottom: '0.35rem' }}>
                  <span>Coupon ({billOrder.appliedCoupon?.code || 'COUPON'})</span>
                  <span>-{formatCurrency(billOrder.couponDiscountAmount)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.1rem', fontWeight: 800, color: 'var(--color-burgundy-dark)' }}>
                <span>Total</span><span>{formatCurrency(billOrder.totalAmount)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: '0.84rem' }}>
                <span>Payment: {billOrder.paymentMethod}</span>
                <PaymentStatusBadge status={billOrder.paymentStatus} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, fontSize: '0.84rem' }}>
                <span>Order Status:</span>
                <OrderStatusBadge status={billOrder.orderStatus} paymentStatus={billOrder.paymentStatus} />
              </div>
            </div>
            <div className="modal-footer no-print">
              {billOrder.paymentStatus === PAYMENT_STATUS.PENDING && billOrder.orderStatus !== ORDER_STATUS.CANCELLED ? (
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={markingId === billOrder._id}
                  onClick={() => handleMarkPaid(billOrder._id)}
                >
                  <CheckCircle2 size={15} /> {markingId === billOrder._id ? 'Saving...' : 'Mark Paid'}
                </button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                <Printer size={15} /> Print Bill
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
