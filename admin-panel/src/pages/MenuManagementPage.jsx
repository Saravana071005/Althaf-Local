import React, { useMemo, useState } from 'react';
import { Plus, Search, Pencil, Trash2, Check, X, Eye, EyeOff } from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { formatCurrency, resolveImageUrl } from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import ProductFormModal from '../components/ProductFormModal';
import { AvailabilityBadge, DietIndicator } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

export default function MenuManagementPage({ headingNote = '' }) {
  const {
    products,
    categories,
    createProduct,
    updateProduct,
    setProductAvailability,
    deleteProduct,
  } = useAdmin();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [availFilter, setAvailFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('newest');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [deletingProduct, setDeletingProduct] = useState(null);

  const [inlinePriceId, setInlinePriceId] = useState(null);
  const [inlinePriceVal, setInlinePriceVal] = useState('');

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      const catId = p.categoryId?._id || p.categoryId;
      const catName = p.categoryId?.name || '';
      const matchCat = selectedCategory === 'ALL' || catId === selectedCategory;
      const matchAvail = availFilter === 'ALL' || p.availability === availFilter;
      const matchSearch =
        !q ||
        p.productName.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.productId.toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q);
      return matchCat && matchAvail && matchSearch;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      if (sortBy === 'name_asc') return a.productName.localeCompare(b.productName);
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
  }, [products, searchQuery, selectedCategory, availFilter, sortBy]);

  const handleSaveModal = async (formData) => {
    if (editingProduct) {
      await updateProduct(editingProduct._id, formData);
    } else {
      await createProduct(formData);
    }
    setModalOpen(false);
    setEditingProduct(null);
  };

  const handleSaveInlinePrice = async (productId) => {
    const val = Number(inlinePriceVal);
    if (Number.isFinite(val) && val > 0) {
      await updateProduct(productId, { price: val });
    }
    setInlinePriceId(null);
  };

  return (
    <div>
      {headingNote ? (
        <div className="card" style={{ padding: '0.85rem 1.15rem', marginBottom: '1rem', background: 'var(--brand-navy-tint)', borderColor: 'var(--brand-silver)', fontSize: '0.86rem', color: 'var(--brand-navy)' }}>
          {headingNote}
        </div>
      ) : null}

      <div
        className="card"
        style={{
          padding: '1rem 1.15rem',
          marginBottom: '1.15rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', flex: 1 }}>
          <div className="search-input-wrap" style={{ maxWidth: 280 }}>
            <Search size={16} className="search-input-wrap__icon" />
            <input
              type="search"
              className="input-field search-input-wrap__input"
              placeholder="Search dish, ID, category..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 155 }}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {categories.map((cat) => (
              <option key={cat._id} value={cat._id}>{cat.name}</option>
            ))}
          </select>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 155 }}
            value={availFilter}
            onChange={(e) => setAvailFilter(e.target.value)}
          >
            <option value="ALL">All Availability</option>
            <option value={AVAILABILITY.AVAILABLE}>AVAILABLE</option>
            <option value={AVAILABILITY.LIMITED}>LIMITED</option>
            <option value={AVAILABILITY.UNAVAILABLE}>UNAVAILABLE</option>
          </select>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 145 }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="newest">Sort: Newest</option>
            <option value="name_asc">Sort: Name (A-Z)</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditingProduct(null);
            setModalOpen(true);
          }}
        >
          <Plus size={16} />
          Create Product
        </button>
      </div>

      {filteredProducts.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching products"
          description="Try clearing search/filters or create a new menu dish."
          action={
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('ALL');
                setAvailFilter('ALL');
              }}
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Visibility</th>
                  <th>Availability</th>
                  <th>Control</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((product) => (
                  <tr key={product._id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                        <img
                          src={resolveImageUrl(product.imageUrl, API_BASE_URL)}
                          alt={product.productName}
                          loading="lazy"
                          style={{ width: 56, height: 42, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                        />
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <DietIndicator isVeg={product.isVeg} />
                            <strong style={{ color: 'var(--color-burgundy-dark)' }}>{product.productName}</strong>
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--color-muted)' }}>
                            {product.productId}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td><span className="badge badge-gold">{product.categoryId?.name || '—'}</span></td>
                    <td>
                      {inlinePriceId === product._id ? (
                        <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                          <input
                            type="number"
                            min="1"
                            className="input-field"
                            style={{ width: 82, padding: '0.3rem 0.5rem' }}
                            value={inlinePriceVal}
                            onChange={(e) => setInlinePriceVal(e.target.value)}
                          />
                          <button type="button" className="btn btn-success btn-sm" onClick={() => handleSaveInlinePrice(product._id)}>
                            <Check size={13} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInlinePriceId(null)}>
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setInlinePriceId(product._id);
                            setInlinePriceVal(String(product.price));
                          }}
                          title="Click to edit price"
                          style={{
                            border: '1px dashed var(--color-border-strong)',
                            background: 'var(--color-ivory)',
                            borderRadius: 6,
                            padding: '0.24rem 0.55rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {formatCurrency(product.price)}
                        </button>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${product.isVisible !== false ? 'btn-outline' : 'btn-danger'}`}
                        onClick={() => updateProduct(product._id, { isVisible: !(product.isVisible !== false) })}
                        title="Toggle customer visibility"
                      >
                        {product.isVisible !== false ? <Eye size={13} /> : <EyeOff size={13} />}
                        {product.isVisible !== false ? 'Visible' : 'Hidden'}
                      </button>
                    </td>
                    <td><AvailabilityBadge availability={product.availability} /></td>
                    <td>
                      <select
                        className="select-field"
                        style={{ width: 'auto', minWidth: 130, padding: '0.35rem 0.55rem', fontSize: '0.82rem' }}
                        value={product.availability}
                        onChange={(e) => setProductAvailability(product._id, e.target.value)}
                      >
                        <option value={AVAILABILITY.AVAILABLE}>AVAILABLE</option>
                        <option value={AVAILABILITY.LIMITED}>LIMITED</option>
                        <option value={AVAILABILITY.UNAVAILABLE}>UNAVAILABLE</option>
                      </select>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setEditingProduct(product);
                            setModalOpen(true);
                          }}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => setDeletingProduct(product)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ProductFormModal
        open={modalOpen}
        initialProduct={editingProduct}
        categories={categories}
        onSave={handleSaveModal}
        onClose={() => {
          setModalOpen(false);
          setEditingProduct(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingProduct)}
        title="Delete Product from Catalog?"
        message={
          deletingProduct
            ? `Delete "${deletingProduct.productName}"? Existing orders preserve their snapshot names and prices.`
            : ''
        }
        confirmLabel="Delete Product"
        variant="danger"
        onConfirm={async () => {
          if (deletingProduct) await deleteProduct(deletingProduct._id);
          setDeletingProduct(null);
        }}
        onCancel={() => setDeletingProduct(null)}
      />
    </div>
  );
}
