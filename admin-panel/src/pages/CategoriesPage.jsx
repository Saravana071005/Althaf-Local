import React, { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Tags,
  Search,
  ChevronDown,
  ChevronUp,
  Power,
  AlertTriangle,
} from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { formatCurrency, resolveImageUrl } from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import { AvailabilityBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';
import {
  CATEGORY_MAX_LENGTH,
  validateCategoryNameClient,
} from '../utils/categoryValidation';

export default function CategoriesPage() {
  const {
    categories,
    products,
    createCategory,
    renameCategory,
    deleteCategory,
    showToast,
  } = useAdmin();

  const [newName, setNewName] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [addError, setAddError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editVal, setEditVal] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [expandedCatId, setExpandedCatId] = useState(null);

  const [deletingCat, setDeletingCat] = useState(null);
  const [reassignTargetId, setReassignTargetId] = useState('');
  const [deletingBusy, setDeletingBusy] = useState(false);

  const productsByCategory = useMemo(() => {
    const map = new Map();
    for (const p of products) {
      const cid = String(p.categoryId?._id || p.categoryId || '');
      if (!cid) continue;
      if (!map.has(cid)) map.set(cid, []);
      map.get(cid).push(p);
    }
    return map;
  }, [products]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => {
      if (String(c.name || '').toLowerCase().includes(q)) return true;
      const catProducts = productsByCategory.get(String(c._id)) || [];
      return catProducts.some((p) => String(p.productName || '').toLowerCase().includes(q));
    });
  }, [categories, searchQuery, productsByCategory]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (addingCategory) return;
    const check = validateCategoryNameClient(newName, categories);
    if (!check.valid) {
      setAddError(check.error);
      showToast(check.error, 'warning');
      return;
    }

    setAddError('');
    setAddingCategory(true);
    try {
      await createCategory(check.cleaned);
      setNewName('');
    } catch (err) {
      const msg = err?.message || 'Unable to create category.';
      setAddError(msg);
      showToast(msg, 'error');
    } finally {
      setAddingCategory(false);
    }
  };

  const handleSaveRename = async (id) => {
    if (renamingBusy) return;
    const check = validateCategoryNameClient(editVal, categories, id);
    if (!check.valid) {
      showToast(check.error, 'warning');
      return;
    }
    setRenamingBusy(true);
    try {
      await renameCategory(id, { name: check.cleaned });
      setEditingId(null);
    } catch (err) {
      showToast(err?.message || 'Unable to rename category.', 'error');
    } finally {
      setRenamingBusy(false);
    }
  };

  const handleToggleActive = async (cat) => {
    setTogglingId(cat._id);
    try {
      await renameCategory(cat._id, { isActive: !cat.isActive });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const openDeleteModal = (cat) => {
    const others = categories.filter((c) => c._id !== cat._id);
    setDeletingCat(cat);
    setReassignTargetId(others[0]?._id || '');
  };

  const confirmDelete = async () => {
    if (!deletingCat || deletingBusy) return;
    const catProducts = productsByCategory.get(String(deletingCat._id)) || [];
    const totalLinked = Number(deletingCat.totalProducts ?? catProducts.length);

    if (totalLinked > 0 && !reassignTargetId) {
      showToast('Select another category to reassign products before deleting.', 'warning');
      return;
    }

    setDeletingBusy(true);
    try {
      await deleteCategory(deletingCat._id, totalLinked > 0 ? reassignTargetId : '');
      setDeletingCat(null);
      setReassignTargetId('');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setDeletingBusy(false);
    }
  };

  const deletingLinkedCount = deletingCat
    ? Number(
        deletingCat.totalProducts ??
          (productsByCategory.get(String(deletingCat._id)) || []).length
      )
    : 0;
  const replacementOptions = deletingCat
    ? categories.filter((c) => c._id !== deletingCat._id)
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Add Category + Search */}
      <div className="card" style={{ padding: '1rem 1.2rem', display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <form
          onSubmit={handleAdd}
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '0.65rem', flex: '1 1 340px' }}
        >
          <div style={{ flex: 1, minWidth: 220 }}>
            <label htmlFor="cat-create" className="form-label">New Category Name</label>
            <input
              id="cat-create"
              type="text"
              className="input-field"
              maxLength={CATEGORY_MAX_LENGTH}
              value={newName}
              disabled={addingCategory}
              onChange={(e) => {
                setNewName(e.target.value);
                if (addError) setAddError('');
              }}
              placeholder="e.g. Desserts, Tandoor Breads"
            />
            {addError ? (
              <div style={{ marginTop: 4, fontSize: '0.78rem', fontWeight: 600, color: '#b91c1c' }} role="alert">
                {addError}
              </div>
            ) : null}
          </div>
          <button type="submit" className="btn btn-primary" disabled={addingCategory}>
            <Plus size={16} /> {addingCategory ? 'Adding...' : 'Add Category'}
          </button>
        </form>

        <div className="search-input-wrap" style={{ flex: '1 1 240px', maxWidth: 320 }}>
          <Search size={16} className="search-input-wrap__icon" />
          <input
            type="search"
            className="input-field search-input-wrap__input"
            placeholder="Search categories or products..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Category Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1rem' }}>
        {filteredCategories.map((cat) => {
          const catProducts = productsByCategory.get(String(cat._id)) || [];
          const totalCount = Number(cat.totalProducts ?? catProducts.length);
          const availableCount = Number(
            cat.availableProducts ??
              catProducts.filter(
                (p) =>
                  p.availability !== AVAILABILITY.UNAVAILABLE &&
                  p.availability !== AVAILABILITY.OUT_OF_STOCK
              ).length
          );
          const isExpanded = expandedCatId === cat._id;

          return (
            <div key={cat._id} className="card" style={{ padding: '1.05rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem' }}>
                {editingId === cat._id ? (
                  <div style={{ display: 'flex', gap: '0.35rem', flex: 1 }}>
                    <input
                      type="text"
                      className="input-field"
                      style={{ padding: '0.35rem 0.6rem' }}
                      value={editVal}
                      onChange={(e) => setEditVal(e.target.value)}
                      autoFocus
                    />
                    <button type="button" className="btn btn-success btn-sm" onClick={() => handleSaveRename(cat._id)} aria-label="Save category name">
                      <Check size={14} />
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)} aria-label="Cancel rename">
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                      <Tags size={16} color="#172947" />
                      <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem', color: 'var(--brand-navy)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {cat.name}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', gap: '0.25rem', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        title="Rename Category"
                        onClick={() => {
                          setEditingId(cat._id);
                          setEditVal(cat.name);
                        }}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--status-unavailable-text)' }}
                        title="Delete Category"
                        onClick={() => openDeleteModal(cat)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  <strong>{totalCount}</strong> product{totalCount === 1 ? '' : 's'} •{' '}
                  <span style={{ color: '#15803d', fontWeight: 600 }}>{availableCount} available</span>
                </div>

                <button
                  type="button"
                  disabled={togglingId === cat._id}
                  className={`badge ${cat.isActive !== false ? 'badge-available' : 'badge-silver'}`}
                  style={{ cursor: 'pointer', border: 'none', padding: '0.28rem 0.6rem' }}
                  onClick={() => handleToggleActive(cat)}
                  title="Toggle category active status"
                >
                  <Power size={12} />
                  {cat.isActive !== false ? 'Active' : 'Inactive'}
                </button>
              </div>

              <div style={{ borderTop: '1px solid var(--border-default)', paddingTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ width: '100%', justifyContent: 'space-between' }}
                  onClick={() => setExpandedCatId((cur) => (cur === cat._id ? null : cat._id))}
                >
                  <span>Associated Products ({catProducts.length})</span>
                  {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

                {isExpanded ? (
                  <div style={{ marginTop: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: 220, overflowY: 'auto' }}>
                    {catProducts.length === 0 ? (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', padding: '0.35rem 0' }}>
                        No products currently assigned to this category.
                      </div>
                    ) : (
                      catProducts.map((prod) => (
                        <div
                          key={prod._id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            padding: '0.35rem 0.5rem',
                            borderRadius: 6,
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-default)',
                            fontSize: '0.8rem',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                            {prod.imageUrl ? (
                              <img
                                src={resolveImageUrl(prod.imageUrl, API_BASE_URL)}
                                alt={prod.productName}
                                style={{
                                  width: 32,
                                  height: 28,
                                  borderRadius: 4,
                                  objectFit: 'contain',
                                  objectPosition: 'center',
                                  background: '#f8fafc',
                                  flexShrink: 0,
                                }}
                              />
                            ) : null}
                            <span style={{ fontWeight: 600, color: 'var(--brand-navy)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {prod.productName}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                            <strong>{formatCurrency(prod.price)}</strong>
                            <AvailabilityBadge availability={prod.availability} />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* Safe Delete / Product Reassignment Modal */}
      {deletingCat ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cat-del-title">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3 id="cat-del-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={18} color="#b91c1c" /> Delete Category "{deletingCat.name}"?
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => !deletingBusy && setDeletingCat(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {deletingLinkedCount > 0 ? (
                <>
                  <div style={{ padding: '0.7rem 0.85rem', borderRadius: 8, background: '#fef3c7', border: '1px solid #fde68a', fontSize: '0.84rem', color: '#92400e' }}>
                    <strong>{deletingLinkedCount} product(s)</strong> currently belong to{' '}
                    <strong>{deletingCat.name}</strong>. Products will NOT be deleted.
                    {replacementOptions.length > 0
                      ? ' Choose a destination category below to safely reassign them first:'
                      : ' Create another category first before deleting this one.'}
                  </div>

                  {replacementOptions.length > 0 ? (
                    <div>
                      <label htmlFor="cat-reassign" className="form-label">
                        Reassign Existing Products To *
                      </label>
                      <select
                        id="cat-reassign"
                        className="select-field"
                        value={reassignTargetId}
                        onChange={(e) => setReassignTargetId(e.target.value)}
                      >
                        {replacementOptions.map((opt) => (
                          <option key={opt._id} value={opt._id}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </>
              ) : (
                <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                  Delete empty category <strong>"{deletingCat.name}"</strong>? This action removes only the empty category.
                </p>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-outline"
                disabled={deletingBusy}
                onClick={() => setDeletingCat(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={deletingBusy || (deletingLinkedCount > 0 && replacementOptions.length === 0)}
                onClick={confirmDelete}
              >
                {deletingBusy
                  ? 'Processing...'
                  : deletingLinkedCount > 0
                    ? 'Reassign Products & Delete Category'
                    : 'Delete Category'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
