import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChefHat, Plus, QrCode, RefreshCw } from 'lucide-react';
import { ORDER_STATUS, ORDER_STATUS_LABELS } from '../../../../shared/constants/orderStatus.js';
import { formatCurrency, formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';
import WaiterShell from '../components/WaiterShell';
import { useWaiter } from '../context/WaiterContext';

function getOrderPillClass(status) {
  if (status === ORDER_STATUS.PREPARING) return 'status-pill status-pill--preparing';
  if (status === ORDER_STATUS.READY) return 'status-pill status-pill--ready';
  if (status === ORDER_STATUS.SERVED) return 'status-pill status-pill--served';
  return 'status-pill status-pill--active';
}

export default function ActiveOrdersPage() {
  const {
    activeOrders,
    pendingOrders,
    kitchenOrders,
    readyOrders,
    servedOrders,
    tablesLoading,
    refreshTables,
    markOrderServed,
  } = useWaiter();

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [servingId, setServingId] = useState('');

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'PENDING') return pendingOrders;
    if (statusFilter === 'KITCHEN') return kitchenOrders;
    if (statusFilter === 'READY') return readyOrders;
    if (statusFilter === 'SERVED') return servedOrders;
    return activeOrders;
  }, [statusFilter, activeOrders, pendingOrders, kitchenOrders, readyOrders, servedOrders]);

  const handleServe = async (ord) => {
    setServingId(ord._id);
    try {
      await markOrderServed(ord);
    } catch {
      // toast handled if needed
    } finally {
      setServingId('');
    }
  };

  return (
    <WaiterShell>
      <section className="card" style={{ padding: '0.95rem 1rem', marginBottom: '0.85rem' }}>
        <div className="waiter-section-head" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="waiter-section-title" style={{ fontSize: '1.15rem' }}>
              <ChefHat size={18} /> Active Orders ({activeOrders.length})
            </h1>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Live status across your assigned dining tables
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={refreshTables}
            disabled={tablesLoading}
            style={{ minHeight: 38 }}
          >
            <RefreshCw size={14} /> {tablesLoading ? 'Syncing' : 'Refresh'}
          </button>
        </div>
      </section>

      <div className="waiter-scroll-chips" style={{ marginBottom: '0.85rem' }}>
        {[
          { key: 'ALL', label: `All (${activeOrders.length})` },
          { key: 'PENDING', label: `Pending (${pendingOrders.length})` },
          { key: 'KITCHEN', label: `In Kitchen (${kitchenOrders.length})` },
          { key: 'READY', label: `Ready (${readyOrders.length})` },
          { key: 'SERVED', label: `Served (${servedOrders.length})` },
        ].map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => setStatusFilter(chip.key)}
            className={`btn btn-sm ${statusFilter === chip.key ? 'btn-primary' : 'btn-secondary'}`}
            style={{ whiteSpace: 'nowrap', minHeight: 38 }}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {filteredOrders.length === 0 ? (
        <div className="card" style={{ padding: '1.35rem', textAlign: 'center' }}>
          <p style={{ margin: '0 0 0.9rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            No orders match this status right now. Scan a table QR or add items from a table view.
          </p>
          <div style={{ display: 'flex', gap: '0.55rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/scan" className="btn btn-primary btn-touch">
              <QrCode size={16} /> Scan Table QR
            </Link>
            <Link to="/order" className="btn btn-secondary btn-touch">
              <Plus size={16} /> New Order
            </Link>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {filteredOrders.map((ord) => (
            <article key={ord._id} className="waiter-order-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <strong style={{ color: 'var(--brand-navy)', fontSize: '1rem' }}>
                    {ord.orderCode}
                  </strong>
                  <span
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      padding: '0.16rem 0.5rem',
                      borderRadius: '999px',
                      background: 'var(--brand-navy-tint)',
                      color: 'var(--brand-navy)',
                    }}
                  >
                    {formatTableLabel(ord.tableNumber)}
                  </span>
                </div>
                <span className={getOrderPillClass(ord.orderStatus)}>
                  {ORDER_STATUS_LABELS[ord.orderStatus] || ord.orderStatus}
                </span>
              </div>

              <div style={{ fontSize: '0.86rem', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                {(ord.items || []).map((item, idx) => (
                  <div key={`${ord._id}-i-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>
                      {item.productName} × <strong>{item.quantity}</strong>
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {formatCurrency(item.lineTotal || Number(item.unitPrice || 0) * item.quantity)}
                    </span>
                  </div>
                ))}
              </div>

              {ord.customerNote ? (
                <div
                  style={{
                    fontSize: '0.79rem',
                    padding: '0.4rem 0.6rem',
                    borderRadius: 'var(--radius-xs)',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    color: '#92400e',
                  }}
                >
                  Note: {ord.customerNote}
                </div>
              ) : null}

              <div
                style={{
                  borderTop: '1px solid var(--border-default)',
                  paddingTop: '0.5rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  Order Time: {formatOrderTime(ord.createdAt)}
                </span>
                <strong style={{ color: 'var(--brand-navy)', fontSize: '0.96rem' }}>
                  {formatCurrency(ord.totalAmount)}
                </strong>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {ord.orderStatus === ORDER_STATUS.READY ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-touch"
                    style={{ flex: '1 1 160px' }}
                    disabled={servingId === ord._id}
                    onClick={() => handleServe(ord)}
                  >
                    <CheckCircle2 size={15} />
                    {servingId === ord._id ? 'Updating...' : 'Mark Served'}
                  </button>
                ) : null}
                <Link
                  to={`/table/${ord.tableNumber}`}
                  className="btn btn-secondary btn-touch"
                  style={{ flex: '1 1 120px' }}
                >
                  Open {formatTableLabel(ord.tableNumber)}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </WaiterShell>
  );
}
