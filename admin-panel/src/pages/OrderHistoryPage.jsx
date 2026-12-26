import React, { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { normalizeOrderStatus, ORDER_STATUS } from '../../../../shared/constants/orderStatus.js';
import { formatCurrency, formatOrderDateTime, formatOrderSourceLabel, formatTableLabel, ORDER_SOURCE, resolveOrderSource } from '../../../../shared/utils/formatters.js';
import EmptyState from '../components/EmptyState';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

export default function OrderHistoryPage() {
  const { orders } = useAdmin();
  const [search, setSearch] = useState('');

  const archived = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders
      .map((o) => ({
        ...o,
        orderStatus: normalizeOrderStatus(o.orderStatus, o.paymentStatus),
      }))
      .filter((o) => {
        if (
          ![
            ORDER_STATUS.SERVED,
            ORDER_STATUS.COMPLETED,
            ORDER_STATUS.REJECTED,
            ORDER_STATUS.CANCELLED,
          ].includes(o.orderStatus)
        ) {
          return false;
        }
        return (
          !q ||
          o.orderCode.toLowerCase().includes(q) ||
          formatOrderSourceLabel(o).toLowerCase().includes(q) ||
          formatTableLabel(o.tableNumber, o.orderType, resolveOrderSource(o)).toLowerCase().includes(q) ||
          (o.customerName && o.customerName.toLowerCase().includes(q)) ||
          (o.customerMobile && o.customerMobile.includes(q)) ||
          o.items.some((i) => i.productName.toLowerCase().includes(q))
        );
      });
  }, [orders, search]);

  return (
    <div>
      <div className="card" style={{ padding: '1rem 1.15rem', marginBottom: '1.15rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
        <div>
          <strong style={{ color: 'var(--color-burgundy-dark)' }}>Historical Orders Archive</strong>
          <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)' }}>
            All past orders retain original item names and snapshot prices even if menu prices change later.
          </div>
        </div>
        <div className="search-input-wrap" style={{ maxWidth: 280 }}>
          <Search size={16} className="search-input-wrap__icon" />
          <input type="search" className="input-field search-input-wrap__input" placeholder="Search completed orders..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {archived.length === 0 ? (
        <EmptyState icon={History} title="No historical orders yet" description="Orders marked SERVED or CANCELLED appear here." />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order Code</th>
                  <th>Customer</th>
                  <th>Table &amp; Type</th>
                  <th>Snapshot Items &amp; Prices</th>
                  <th>Total</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {archived.map((ord) => (
                  <tr key={ord._id}>
                    <td><strong>{ord.orderCode}</strong></td>
                    <td>
                      {(ord.customerName || ord.customerMobile) ? (
                        <div>
                          <strong style={{ color: 'var(--brand-navy)' }}>{ord.customerName || 'Guest'}</strong>
                          {ord.customerMobile ? (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{ord.customerMobile}</div>
                          ) : null}
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Walk-In / Optional</span>
                      )}
                    </td>
                    <td>
                      <div>{formatTableLabel(ord.tableNumber, ord.orderType, resolveOrderSource(ord))}</div>
                      <span
                        className={`badge ${resolveOrderSource(ord) === ORDER_SOURCE.CUSTOMER_ONLINE ? 'badge-online' : 'badge-silver'}`}
                        style={{ marginTop: 2 }}
                      >
                        {formatOrderSourceLabel(ord)}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {ord.items.map((i, idx) => (
                          <div key={`${i.itemId || i.productId || idx}-${idx}`} style={{ fontSize: '0.84rem' }}>
                            {i.productName} ×{i.quantity} ({formatCurrency(i.unitPrice)})
                            {i.delayExceeded ? (
                              <span className="badge badge-unavailable" style={{ marginLeft: 6, fontSize: '0.68rem' }}>
                                Delayed{i.delayDurationMs ? ` ${Math.round(i.delayDurationMs / 60000)}m` : ''}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td>
                      <strong>{formatCurrency(ord.totalAmount)}</strong>
                      {(Number(ord.productOfferDiscountAmount || 0) > 0 ||
                        Number(ord.couponDiscountAmount || 0) > 0) && (
                        <div style={{ fontSize: '0.74rem', color: '#15803d', marginTop: '0.15rem' }}>
                          {Number(ord.originalSubtotalAmount || 0) > Number(ord.totalAmount || 0) && (
                            <span style={{ color: 'var(--text-muted)', textDecoration: 'line-through', marginRight: '0.35rem' }}>
                              {formatCurrency(ord.originalSubtotalAmount)}
                            </span>
                          )}
                          {Number(ord.productOfferDiscountAmount || 0) > 0 && (
                            <span>Offer -{formatCurrency(ord.productOfferDiscountAmount)} </span>
                          )}
                          {Number(ord.couponDiscountAmount || 0) > 0 && (
                            <span>
                              ({ord.appliedCoupon?.code || 'COUPON'} -{formatCurrency(ord.couponDiscountAmount)})
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      {ord.paymentMethod ? (
                        <span style={{ marginRight: 6, fontSize: '0.78rem', fontWeight: 700 }}>{ord.paymentMethod}</span>
                      ) : null}
                      {resolveOrderSource(ord) === ORDER_SOURCE.CUSTOMER_ONLINE && !ord.paymentMethod && ord.paymentStatus !== 'PAID' ? (
                        <span className="badge badge-silver">ORDER ONLY</span>
                      ) : (
                        <PaymentStatusBadge status={ord.paymentStatus} />
                      )}
                    </td>
                    <td><OrderStatusBadge status={ord.orderStatus} /></td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--color-muted)' }}>{formatOrderDateTime(ord.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
