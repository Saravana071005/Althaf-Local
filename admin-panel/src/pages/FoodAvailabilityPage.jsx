import React, { useMemo, useState } from 'react';
import { Database, Search } from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { formatCurrency, resolveImageUrl } from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import { AvailabilityBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

export default function FoodAvailabilityPage() {
  const { products, categories, setProductAvailability, updateProduct } = useAdmin();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catId = p.categoryId?._id || p.categoryId;
      const matchCat = catFilter === 'ALL' || catId === catFilter;
      const matchQ = !q || p.productName.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [products, search, catFilter]);

  return (
    <div>
      <div className="card" style={{ padding: '1rem 1.15rem', marginBottom: '1.15rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="search-input-wrap" style={{ maxWidth: 320 }}>
          <Search size={16} className="search-input-wrap__icon" />
          <input
            type="search"
            className="input-field search-input-wrap__input"
            placeholder="Quick search dish availability..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="select-field" style={{ width: 'auto', minWidth: 165 }} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="ALL">All Categories</option>
            {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
          <span className="badge badge-navy" style={{ padding: '0.45rem 0.75rem' }}>
            <Database size={13} /> Shared MongoDB Atlas — Live Sync
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '1rem' }}>
        {filtered.map((p) => (
          <div key={p._id} className="card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <img
                src={resolveImageUrl(p.imageUrl, API_BASE_URL)}
                alt={p.productName}
                loading="lazy"
                style={{ width: 64, height: 50, borderRadius: 8, objectFit: 'cover' }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ color: 'var(--color-burgundy-dark)' }}>{p.productName}</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)' }}>
                  {p.categoryId?.name} • {formatCurrency(p.price)}
                </div>
              </div>
              <AvailabilityBadge availability={p.availability} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.4rem' }}>
              <button
                type="button"
                className={`btn btn-sm ${p.availability === AVAILABILITY.AVAILABLE ? 'btn-success' : 'btn-outline'}`}
                onClick={() => setProductAvailability(p._id, AVAILABILITY.AVAILABLE)}
              >
                Available
              </button>
              <button
                type="button"
                className={`btn btn-sm ${p.availability === AVAILABILITY.LIMITED ? 'btn-gold' : 'btn-outline'}`}
                onClick={() => setProductAvailability(p._id, AVAILABILITY.LIMITED)}
              >
                Limited
              </button>
              <button
                type="button"
                className={`btn btn-sm ${p.availability === AVAILABILITY.UNAVAILABLE ? 'btn-danger' : 'btn-outline'}`}
                onClick={() => setProductAvailability(p._id, AVAILABILITY.UNAVAILABLE)}
              >
                Unavailable
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.6rem' }}>
              <span style={{ color: 'var(--color-muted)' }}>Public Visibility</span>
              <button
                type="button"
                className={`btn btn-sm ${p.isVisible !== false ? 'btn-outline' : 'btn-danger'}`}
                onClick={() => updateProduct(p._id, { isVisible: !(p.isVisible !== false) })}
              >
                {p.isVisible !== false ? 'Visible on Websites' : 'Hidden'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
