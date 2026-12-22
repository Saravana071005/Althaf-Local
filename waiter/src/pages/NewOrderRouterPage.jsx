import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, QrCode, UtensilsCrossed } from 'lucide-react';
import { formatTableLabel } from '../../../../shared/utils/formatters.js';
import WaiterShell from '../components/WaiterShell';
import { useWaiter } from '../context/WaiterContext';

export default function NewOrderRouterPage() {
  const { authorizedTablesToday, assignedTables, businessDate } = useWaiter();
  const unlockedList = authorizedTablesToday?.length ? authorizedTablesToday : assignedTables;

  return (
    <WaiterShell>
      <div className="card" style={{ padding: '1rem', marginBottom: '0.9rem' }}>
        <h1 className="waiter-section-title" style={{ fontSize: '1.12rem', marginBottom: '0.25rem' }}>
          <UtensilsCrossed size={18} /> Take Table Order
        </h1>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Select a table you already scanned today{businessDate ? ` (${businessDate})` : ''}, or scan another table&apos;s QR code.
        </p>
      </div>

      {unlockedList.length === 0 ? (
        <div className="card" style={{ padding: '1.35rem', textAlign: 'center' }}>
          <p style={{ margin: '0 0 1rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Scan the QR code at the table once today to unlock ordering.
          </p>
          <Link to="/scan" className="btn btn-primary btn-touch">
            <QrCode size={16} /> Scan QR
          </Link>
        </div>
      ) : (
        <>
          <div className="table-grid" style={{ marginBottom: '0.9rem' }}>
            {unlockedList.map((tbl) => (
              <article key={tbl.tableNumber} className="waiter-table-card waiter-table-card--mine">
                <strong style={{ fontSize: '1.08rem', color: 'var(--brand-navy)' }}>
                  {formatTableLabel(tbl.tableNumber)}
                </strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Unlocked today • No re-scan needed
                </div>
                <Link
                  to={`/table/${tbl.tableNumber}`}
                  className="btn btn-primary btn-touch"
                  style={{ width: '100%' }}
                >
                  Open Table Order <ArrowRight size={15} />
                </Link>
              </article>
            ))}
          </div>
          <div style={{ textAlign: 'center' }}>
            <Link to="/scan" className="btn btn-secondary btn-touch">
              <QrCode size={16} /> Scan Another Table QR
            </Link>
          </div>
        </>
      )}
    </WaiterShell>
  );
}
