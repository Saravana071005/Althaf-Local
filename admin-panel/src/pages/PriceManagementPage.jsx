import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { formatCurrency } from '../../../../shared/utils/formatters.js';
import { useAdmin } from '../context/AdminContext';

export default function PriceManagementPage() {
  const { products, updateProduct, showToast } = useAdmin();
  const [draftPrices, setDraftPrices] = useState({});
  const [savingId, setSavingId] = useState(null);

  const handleSave = async (product) => {
    const raw = draftPrices[product._id] ?? product.price;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      showToast('Price must be greater than 0.', 'warning');
      return;
    }
    setSavingId(product._id);
    try {
      await updateProduct(product._id, { price: numeric });
      setDraftPrices((prev) => {
        const next = { ...prev };
        delete next[product._id];
        return next;
      });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      <div style={{ padding: '1rem 1.2rem', borderBottom: '1px solid var(--color-border)', background: 'var(--color-ivory)' }}>
        <strong>Instant Price Matrix</strong>
        <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)' }}>
          Updating a dish price updates both Ordering and Public Availability menus immediately while preserving historical prices inside existing orders.
        </div>
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Product ID</th>
              <th>Dish Name</th>
              <th>Category</th>
              <th>Current Price</th>
              <th>New Price (INR)</th>
              <th style={{ textAlign: 'right' }}>Update</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const draft = draftPrices[p._id] !== undefined ? draftPrices[p._id] : String(p.price);
              const changed = Number(draft) !== Number(p.price);
              return (
                <tr key={p._id}>
                  <td><code>{p.productId}</code></td>
                  <td><strong>{p.productName}</strong></td>
                  <td><span className="badge badge-gold">{p.categoryId?.name}</span></td>
                  <td>{formatCurrency(p.price)}</td>
                  <td>
                    <input
                      type="number"
                      min="1"
                      className="input-field"
                      style={{ width: 110, padding: '0.38rem 0.6rem' }}
                      value={draft}
                      onChange={(e) => setDraftPrices((prev) => ({ ...prev, [p._id]: e.target.value }))}
                    />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${changed ? 'btn-primary' : 'btn-outline'}`}
                      disabled={!changed || savingId === p._id}
                      onClick={() => handleSave(p)}
                    >
                      <Save size={14} />
                      {savingId === p._id ? 'Saving...' : 'Update Price'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
