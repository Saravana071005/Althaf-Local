import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Check,
  X,
  Upload,
  Image as ImageIcon,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Package,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import {
  formatCurrency,
  formatOrderDateTime,
  formatRelativeTime,
  resolveImageUrl,
} from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import ProductFormModal from '../components/ProductFormModal';
import { AvailabilityBadge, DietIndicator } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

const AVAILABILITY_OPTIONS = [
  { value: AVAILABILITY.AVAILABLE, label: 'Available' },
  { value: AVAILABILITY.UNAVAILABLE, label: 'Unavailable' },
  { value: AVAILABILITY.OUT_OF_STOCK, label: 'Out of Stock' },
  { value: AVAILABILITY.LIMITED, label: 'Limited Stock' },
];

function buildDraftFromProduct(product, fallbackCategoryId = '') {
  return {
    productName: product.productName || '',
    description: product.description || '',
    categoryId: product.categoryId?._id || product.categoryId || fallbackCategoryId,
    price: String(product.price ?? ''),
    displayOrder: String(product.displayOrder ?? 0),
    availability: product.availability || AVAILABILITY.AVAILABLE,
    isVisible: product.isVisible !== false,
    isVeg: Boolean(product.isVeg),
    imageUrl: product.imageUrl || '',
    selectedFile: null,
    previewUrl: product.imageUrl ? resolveImageUrl(product.imageUrl, API_BASE_URL) : '',
    removeImage: false,
  };
}

function ProductInlineEditor({
  product,
  draft,
  categories,
  saving,
  errorMsg,
  onChangeDraft,
  onSave,
  onCancel,
}) {
  if (!draft) return null;

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onChangeDraft({
      selectedFile: file,
      removeImage: false,
      previewUrl: URL.createObjectURL(file),
    });
  };

  const handleClearImage = () => {
    onChangeDraft({
      selectedFile: null,
      imageUrl: '',
      previewUrl: '',
      removeImage: true,
    });
  };

  return (
    <div className="product-inline-drawer" role="region" aria-label={`Edit ${product.productName}`}>
      <div className="product-inline-drawer__header">
        <div>
          <strong style={{ color: 'var(--brand-navy)', fontSize: '0.95rem' }}>
            Edit Product: {product.productName}
          </strong>
          <span style={{ marginLeft: 8, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            Code: <code>{product.productId}</code>
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} aria-label="Close inline editor">
          <X size={15} /> Cancel
        </button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          style={{
            marginBottom: '0.75rem',
            padding: '0.55rem 0.8rem',
            borderRadius: 8,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.83rem',
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      ) : null}

      <div className="product-inline-drawer__grid">
        {/* Image Management Column */}
        <div className="product-inline-drawer__media">
          <span className="form-label">Product Image</span>
          <div className="product-inline-drawer__preview">
            {draft.previewUrl ? (
              <img
                src={draft.previewUrl}
                alt={draft.productName || product.productName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.76rem', padding: '0.5rem' }}>
                <ImageIcon size={24} style={{ margin: '0 auto 0.25rem', opacity: 0.7 }} />
                No Image
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', width: '100%' }}>
            <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', justifyContent: 'center' }}>
              <Upload size={14} />
              {draft.selectedFile
                ? draft.selectedFile.name.slice(0, 18)
                : draft.previewUrl
                  ? 'Replace Image'
                  : 'Upload Image'}
              <input
                type="file"
                accept="image/*"
                onChange={handleFilePick}
                style={{ display: 'none' }}
              />
            </label>

            {(draft.previewUrl || product.imageUrl) && !draft.removeImage ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleClearImage}
                style={{ justifyContent: 'center' }}
              >
                <Trash2 size={13} /> Remove Image
              </button>
            ) : null}

            <input
              type="text"
              className="input-field"
              style={{ fontSize: '0.78rem', padding: '0.42rem 0.6rem' }}
              placeholder="Or paste image URL..."
              value={draft.removeImage ? '' : draft.imageUrl}
              onChange={(e) => {
                const nextVal = e.target.value;
                onChangeDraft({
                  imageUrl: nextVal,
                  selectedFile: null,
                  removeImage: false,
                  previewUrl: nextVal ? resolveImageUrl(nextVal, API_BASE_URL) : '',
                });
              }}
            />
          </div>
        </div>

        {/* Core Product Fields */}
        <div className="product-inline-drawer__fields">
          <div className="product-inline-drawer__row2">
            <div>
              <label className="form-label" htmlFor={`edit-name-${product._id}`}>Product Name *</label>
              <input
                id={`edit-name-${product._id}`}
                type="text"
                className="input-field"
                value={draft.productName}
                onChange={(e) => onChangeDraft({ productName: e.target.value })}
              />
            </div>
            <div>
              <label className="form-label" htmlFor={`edit-cat-${product._id}`}>Category *</label>
              <select
                id={`edit-cat-${product._id}`}
                className="select-field"
                value={draft.categoryId}
                onChange={(e) => onChangeDraft({ categoryId: e.target.value })}
              >
                {categories.map((cat) => (
                  <option key={cat._id} value={cat._id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="product-inline-drawer__row3">
            <div>
              <label className="form-label" htmlFor={`edit-price-${product._id}`}>Price (₹) *</label>
              <input
                id={`edit-price-${product._id}`}
                type="number"
                min="1"
                step="0.5"
                className="input-field"
                value={draft.price}
                onChange={(e) => onChangeDraft({ price: e.target.value })}
              />
            </div>

            <div>
              <label className="form-label" htmlFor={`edit-avail-${product._id}`}>Availability Status</label>
              <select
                id={`edit-avail-${product._id}`}
                className="select-field"
                value={draft.availability}
                onChange={(e) => onChangeDraft({ availability: e.target.value })}
              >
                {AVAILABILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label" htmlFor={`edit-order-${product._id}`}>Display Order</label>
              <input
                id={`edit-order-${product._id}`}
                type="number"
                className="input-field"
                value={draft.displayOrder}
                onChange={(e) => onChangeDraft({ displayOrder: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="form-label" htmlFor={`edit-desc-${product._id}`}>Description *</label>
            <textarea
              id={`edit-desc-${product._id}`}
              rows={2}
              className="textarea-field"
              value={draft.description}
              onChange={(e) => onChangeDraft({ description: e.target.value })}
            />
          </div>

          <div className="product-inline-drawer__footer">
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`filter-pill ${draft.isVisible ? 'filter-pill--active' : ''}`}
                onClick={() => onChangeDraft({ isVisible: !draft.isVisible })}
              >
                {draft.isVisible ? <Eye size={13} /> : <EyeOff size={13} />}
                <span style={{ marginLeft: 4 }}>
                  {draft.isVisible ? 'Visible on Websites' : 'Hidden from Websites'}
                </span>
              </button>
              <button
                type="button"
                className={`filter-pill ${draft.isVeg ? 'filter-pill--active' : ''}`}
                onClick={() => onChangeDraft({ isVeg: !draft.isVeg })}
              >
                {draft.isVeg ? 'Veg Dish' : 'Non-Veg Dish'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={onCancel} disabled={saving}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={onSave} disabled={saving}>
                <Check size={14} />
                {saving ? 'Saving Changes...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ProductManagementPage() {
  const {
    products,
    categories,
    loadingData,
    refreshAllData,
    createProduct,
    updateProduct,
    setProductAvailability,
    deleteProduct,
    bulkUpdateProducts,
    showToast,
  } = useAdmin();

  // Search, Filters, Sorting, Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [availFilter, setAvailFilter] = useState('ALL');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Create Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);

  // Inline Expandable Editor State
  const [expandedId, setExpandedId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [savingInline, setSavingInline] = useState(false);
  const [inlineError, setInlineError] = useState('');

  // Quick availability lock
  const [updatingAvailId, setUpdatingAvailId] = useState(null);

  // Single Delete Confirmation
  const [deletingProduct, setDeletingProduct] = useState(null);
  const [deletingSingle, setDeletingSingle] = useState(false);

  // Bulk Selection & Bulk Actions State
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkAvailability, setBulkAvailability] = useState(AVAILABILITY.AVAILABLE);
  const [bulkPriceMode, setBulkPriceMode] = useState('set');
  const [bulkPriceValue, setBulkPriceValue] = useState('');
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (!bulkCategoryId && categories.length > 0) {
      setBulkCategoryId(categories[0]._id);
    }
  }, [categories, bulkCategoryId]);

  // Keep selectedIds valid when products reload
  useEffect(() => {
    const activeIds = new Set(products.map((p) => p._id));
    setSelectedIds((prev) => {
      const cleaned = new Set([...prev].filter((id) => activeIds.has(id)));
      return cleaned.size === prev.size ? prev : cleaned;
    });
  }, [products]);

  const summaryCounts = useMemo(() => {
    const total = products.length;
    const available = products.filter((p) => p.availability === AVAILABILITY.AVAILABLE).length;
    const unavailable = products.filter((p) => p.availability === AVAILABILITY.UNAVAILABLE).length;
    const outOfStock = products.filter((p) => p.availability === AVAILABILITY.OUT_OF_STOCK).length;
    const limited = products.filter((p) => p.availability === AVAILABILITY.LIMITED).length;
    return { total, available, unavailable, outOfStock, limited };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minP = minPrice !== '' ? Number(minPrice) : null;
    const maxP = maxPrice !== '' ? Number(maxPrice) : null;

    const list = products.filter((p) => {
      const catId = p.categoryId?._id || p.categoryId;
      const catName = p.categoryId?.name || '';
      if (selectedCategory !== 'ALL' && catId !== selectedCategory) return false;
      if (availFilter !== 'ALL' && p.availability !== availFilter) return false;

      const numericPrice = Number(p.price || 0);
      if (minP !== null && Number.isFinite(minP) && numericPrice < minP) return false;
      if (maxP !== null && Number.isFinite(maxP) && numericPrice > maxP) return false;

      if (q) {
        const hit =
          String(p.productName || '').toLowerCase().includes(q) ||
          String(p.description || '').toLowerCase().includes(q) ||
          String(p.productId || '').toLowerCase().includes(q) ||
          String(catName).toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'display_order') {
        const diff = Number(a.displayOrder ?? 0) - Number(b.displayOrder ?? 0);
        return diff !== 0 ? diff : String(a.productName).localeCompare(String(b.productName));
      }
      if (sortBy === 'name_asc') return String(a.productName).localeCompare(String(b.productName));
      if (sortBy === 'name_desc') return String(b.productName).localeCompare(String(a.productName));
      if (sortBy === 'price_asc') return Number(a.price || 0) - Number(b.price || 0);
      if (sortBy === 'price_desc') return Number(b.price || 0) - Number(a.price || 0);
      if (sortBy === 'newest') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    });
  }, [products, searchQuery, selectedCategory, availFilter, minPrice, maxPrice, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedCategory, availFilter, minPrice, maxPrice, sortBy, pageSize]);

  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, safePage, pageSize]);

  const allOnPageSelected =
    paginatedProducts.length > 0 && paginatedProducts.every((p) => selectedIds.has(p._id));

  const toggleSelectOne = (productId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        paginatedProducts.forEach((p) => next.delete(p._id));
      } else {
        paginatedProducts.forEach((p) => next.add(p._id));
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredProducts.map((p) => p._id)));
  };

  const openInlineEditor = (product) => {
    if (expandedId === product._id) {
      setExpandedId(null);
      setEditDraft(null);
      setInlineError('');
      return;
    }
    setExpandedId(product._id);
    setEditDraft(buildDraftFromProduct(product, categories[0]?._id || ''));
    setInlineError('');
  };

  const handleSaveInline = async () => {
    if (!expandedId || !editDraft) return;
    setInlineError('');

    if (!editDraft.productName.trim()) {
      setInlineError('Product name is required.');
      return;
    }
    if (!editDraft.description.trim()) {
      setInlineError('Product description is required.');
      return;
    }
    if (!editDraft.categoryId) {
      setInlineError('Please select a category.');
      return;
    }
    const parsedPrice = Number(editDraft.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setInlineError('Price must be greater than ₹0.');
      return;
    }

    const parsedOrder = Number.isFinite(Number(editDraft.displayOrder))
      ? Math.floor(Number(editDraft.displayOrder))
      : 0;

    const formData = new FormData();
    formData.append('productName', editDraft.productName.trim());
    formData.append('description', editDraft.description.trim());
    formData.append('categoryId', editDraft.categoryId);
    formData.append('price', String(parsedPrice));
    formData.append('displayOrder', String(parsedOrder));
    formData.append('availability', editDraft.availability);
    formData.append('isVisible', String(Boolean(editDraft.isVisible)));
    formData.append('isVeg', String(Boolean(editDraft.isVeg)));

    if (editDraft.selectedFile) {
      formData.append('image', editDraft.selectedFile);
    } else if (editDraft.removeImage) {
      formData.append('removeImage', 'true');
    } else if (editDraft.imageUrl !== undefined) {
      formData.append('imageUrl', editDraft.imageUrl.trim());
    }

    setSavingInline(true);
    try {
      await updateProduct(expandedId, formData);
      setExpandedId(null);
      setEditDraft(null);
    } catch (err) {
      setInlineError(err.message || 'Failed to save product updates.');
    } finally {
      setSavingInline(false);
    }
  };

  const handleQuickAvailability = async (productId, nextAvail) => {
    setUpdatingAvailId(productId);
    try {
      await setProductAvailability(productId, nextAvail);
      if (expandedId === productId && editDraft) {
        setEditDraft((prev) => (prev ? { ...prev, availability: nextAvail } : prev));
      }
    } catch (err) {
      showToast(err.message || 'Failed to update availability.', 'error');
    } finally {
      setUpdatingAvailId(null);
    }
  };

  const handleBulkAvailability = async () => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      await bulkUpdateProducts('update_availability', Array.from(selectedIds), {
        availability: bulkAvailability,
      });
    } catch (err) {
      showToast(err.message || 'Bulk availability update failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkPrice = async () => {
    if (selectedIds.size === 0) return;
    const numeric = Number(bulkPriceValue);
    if (!Number.isFinite(numeric)) {
      showToast('Enter a valid number for bulk price adjustment.', 'warning');
      return;
    }
    if (bulkPriceMode === 'set' && numeric <= 0) {
      showToast('Fixed bulk price must be greater than ₹0.', 'warning');
      return;
    }
    setBulkBusy(true);
    try {
      await bulkUpdateProducts('update_price', Array.from(selectedIds), {
        mode: bulkPriceMode,
        value: numeric,
      });
      setBulkPriceValue('');
    } catch (err) {
      showToast(err.message || 'Bulk price update failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkCategory = async () => {
    if (selectedIds.size === 0 || !bulkCategoryId) return;
    setBulkBusy(true);
    try {
      await bulkUpdateProducts('update_category', Array.from(selectedIds), {
        categoryId: bulkCategoryId,
      });
    } catch (err) {
      showToast(err.message || 'Bulk category change failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const targetIds = Array.from(selectedIds);
      await bulkUpdateProducts('archive_delete', targetIds, { confirm: true });
      if (expandedId && selectedIds.has(expandedId)) {
        setExpandedId(null);
        setEditDraft(null);
      }
      setSelectedIds(new Set());
      setBulkDeleteModalOpen(false);
    } catch (err) {
      showToast(err.message || 'Bulk archive failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const selectedProductNames = useMemo(
    () => products.filter((p) => selectedIds.has(p._id)).map((p) => p.productName),
    [products, selectedIds]
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedCategory('ALL');
    setAvailFilter('ALL');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('updated_desc');
  };

  return (
    <div>
      {/* Header Banner */}
      <div
        className="card"
        style={{
          padding: '0.9rem 1.15rem',
          marginBottom: '1rem',
          background: 'var(--brand-navy-tint)',
          borderColor: 'var(--brand-silver)',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <SlidersHorizontal size={18} color="var(--brand-navy)" />
          <div>
            <strong style={{ color: 'var(--brand-navy)', fontSize: '0.95rem' }}>
              Unified Product Management Dashboard
            </strong>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Edit names, prices, images, categories, display order, and availability in one screen — synced live with MongoDB Atlas, Dining, Ordering &amp; Availability websites.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => refreshAllData({ notify: true })}
            disabled={loadingData}
          >
            <RefreshCw size={14} /> {loadingData ? 'Syncing...' : 'Sync Atlas'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setCreateModalOpen(true)}
          >
            <Plus size={15} /> Add New Product
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${availFilter === 'ALL' ? 'kpi-card--selected' : ''}`}
          onClick={() => setAvailFilter('ALL')}
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Total Products</span>
            <span className="kpi-card__icon"><Package size={17} /></span>
          </div>
          <div className="kpi-card__value">{summaryCounts.total}</div>
          <div className="kpi-card__sub">
            {summaryCounts.limited > 0 ? `${summaryCounts.limited} limited stock` : 'Active catalog items'}
          </div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${availFilter === AVAILABILITY.AVAILABLE ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setAvailFilter((cur) => (cur === AVAILABILITY.AVAILABLE ? 'ALL' : AVAILABILITY.AVAILABLE))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Available Products</span>
            <span className="kpi-card__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <CheckCircle2 size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{summaryCounts.available}</div>
          <div className="kpi-card__sub">Ready for ordering</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${availFilter === AVAILABILITY.UNAVAILABLE ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setAvailFilter((cur) => (cur === AVAILABILITY.UNAVAILABLE ? 'ALL' : AVAILABILITY.UNAVAILABLE))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Unavailable Products</span>
            <span className="kpi-card__icon" style={{ background: '#fee2e2', color: '#b91c1c' }}>
              <XCircle size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{summaryCounts.unavailable}</div>
          <div className="kpi-card__sub">Temporarily disabled</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${availFilter === AVAILABILITY.OUT_OF_STOCK ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setAvailFilter((cur) => (cur === AVAILABILITY.OUT_OF_STOCK ? 'ALL' : AVAILABILITY.OUT_OF_STOCK))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Out of Stock Products</span>
            <span className="kpi-card__icon" style={{ background: '#ffedd5', color: '#c2410c' }}>
              <AlertTriangle size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{summaryCounts.outOfStock}</div>
          <div className="kpi-card__sub">Blocked until restocked</div>
        </button>
      </div>

      {/* Search, Filters & Sort Toolbar */}
      <div className="card product-mgmt-toolbar">
        <div className="product-mgmt-toolbar__row">
          <div className="search-input-wrap" style={{ flex: '1 1 240px', maxWidth: 'none' }}>
            <Search size={16} className="search-input-wrap__icon" />
            <input
              type="search"
              className="input-field search-input-wrap__input"
              placeholder="Search product name, code, category..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 155 }}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="ALL">All Categories</option>
            {categories.map((cat) => (
              <option key={cat._id} value={cat._id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 155 }}
            value={availFilter}
            onChange={(e) => setAvailFilter(e.target.value)}
            aria-label="Filter by availability"
          >
            <option value="ALL">All Statuses</option>
            {AVAILABILITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <input
              type="number"
              min="0"
              className="input-field"
              style={{ width: 88, padding: '0.52rem 0.6rem' }}
              placeholder="Min ₹"
              aria-label="Minimum price"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
            />
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>–</span>
            <input
              type="number"
              min="0"
              className="input-field"
              style={{ width: 88, padding: '0.52rem 0.6rem' }}
              placeholder="Max ₹"
              aria-label="Maximum price"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
          </div>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 180 }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort products"
          >
            <option value="updated_desc">Sort: Recently Updated</option>
            <option value="display_order">Sort: Display Order</option>
            <option value="name_asc">Sort: Name (A–Z)</option>
            <option value="name_desc">Sort: Name (Z–A)</option>
            <option value="price_asc">Sort: Price (Low → High)</option>
            <option value="price_desc">Sort: Price (High → Low)</option>
            <option value="newest">Sort: Newest Created</option>
          </select>
        </div>
      </div>

      {/* Bulk Action Bar (contextual) */}
      {selectedIds.size > 0 ? (
        <div className="card product-bulk-bar" role="region" aria-label="Bulk Product Actions">
          <div className="product-bulk-bar__summary">
            <span className="badge badge-navy" style={{ fontSize: '0.8rem', padding: '0.35rem 0.68rem' }}>
              {selectedIds.size} selected
            </span>
            {selectedIds.size < filteredProducts.length ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={selectAllFiltered}>
                Select all {filteredProducts.length} filtered
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear
            </button>
          </div>

          <div className="product-bulk-bar__actions">
            {/* Bulk Availability */}
            <div className="product-bulk-group">
              <select
                className="select-field"
                style={{ width: 'auto', padding: '0.4rem 0.6rem', fontSize: '0.82rem' }}
                value={bulkAvailability}
                onChange={(e) => setBulkAvailability(e.target.value)}
                aria-label="Bulk availability status"
              >
                {AVAILABILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={bulkBusy}
                onClick={handleBulkAvailability}
              >
                Apply Status
              </button>
            </div>

            {/* Bulk Price */}
            <div className="product-bulk-group">
              <select
                className="select-field"
                style={{ width: 'auto', padding: '0.4rem 0.55rem', fontSize: '0.82rem' }}
                value={bulkPriceMode}
                onChange={(e) => setBulkPriceMode(e.target.value)}
                aria-label="Bulk price mode"
              >
                <option value="set">Set Price ₹</option>
                <option value="adjust_percent">Adjust % (+/-)</option>
                <option value="adjust_amount">Adjust ₹ (+/-)</option>
              </select>
              <input
                type="number"
                className="input-field"
                style={{ width: 88, padding: '0.4rem 0.55rem', fontSize: '0.82rem' }}
                placeholder={bulkPriceMode === 'set' ? 'e.g. 220' : 'e.g. 10 or -10'}
                value={bulkPriceValue}
                onChange={(e) => setBulkPriceValue(e.target.value)}
                aria-label="Bulk price value"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={bulkBusy}
                onClick={handleBulkPrice}
              >
                Update Price
              </button>
            </div>

            {/* Bulk Category */}
            <div className="product-bulk-group">
              <select
                className="select-field"
                style={{ width: 'auto', padding: '0.4rem 0.55rem', fontSize: '0.82rem' }}
                value={bulkCategoryId}
                onChange={(e) => setBulkCategoryId(e.target.value)}
                aria-label="Bulk target category"
              >
                {categories.map((cat) => (
                  <option key={cat._id} value={cat._id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={bulkBusy || !bulkCategoryId}
                onClick={handleBulkCategory}
              >
                Move Category
              </button>
            </div>

            {/* Bulk Archive Delete */}
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={bulkBusy}
              onClick={() => setBulkDeleteModalOpen(true)}
            >
              <Trash2 size={14} /> Delete Selected ({selectedIds.size})
            </button>
          </div>
        </div>
      ) : null}

      {/* Products Empty vs Unified Table & Mobile Cards */}
      {filteredProducts.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching products"
          description="Try clearing search/filters or click Add New Product to create a dish."
          action={
            <button type="button" className="btn btn-outline" onClick={resetAllFilters}>
              Reset Filters
            </button>
          }
        />
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="card product-desktop-table" style={{ overflow: 'hidden' }}>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        aria-label="Select all products on this page"
                      />
                    </th>
                    <th>Product &amp; Image</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Availability Status</th>
                    <th>Display Order</th>
                    <th>Last Updated</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedProducts.map((product) => {
                    const isExpanded = expandedId === product._id;
                    const isChecked = selectedIds.has(product._id);
                    const thumb = product.imageUrl
                      ? resolveImageUrl(product.imageUrl, API_BASE_URL)
                      : '';
                    return (
                      <React.Fragment key={product._id}>
                        <tr className={isExpanded ? 'product-row--editing' : ''}>
                          <td>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectOne(product._id)}
                              aria-label={`Select ${product.productName}`}
                            />
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                              <div className="product-thumb-box">
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={product.productName}
                                    loading="lazy"
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                ) : (
                                  <ImageIcon size={18} color="#64748B" />
                                )}
                              </div>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                  <DietIndicator isVeg={product.isVeg} />
                                  <strong style={{ color: 'var(--brand-navy)' }}>
                                    {product.productName}
                                  </strong>
                                  {product.isVisible === false ? (
                                    <span className="badge badge-silver" style={{ fontSize: '0.66rem' }}>
                                      Hidden
                                    </span>
                                  ) : null}
                                  {product.hasActiveOffer ? (
                                    <span className="badge badge-navy" style={{ fontSize: '0.66rem' }}>
                                      Offer: {formatCurrency(product.effectivePrice)}
                                    </span>
                                  ) : null}
                                </div>
                                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                  <code>{product.productId}</code>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="badge badge-navy">{product.categoryId?.name || '—'}</span>
                          </td>
                          <td>
                            <strong style={{ color: 'var(--brand-navy)' }}>
                              {formatCurrency(product.price)}
                            </strong>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                              <AvailabilityBadge availability={product.availability} />
                              <select
                                className="select-field"
                                style={{ width: 'auto', minWidth: 122, padding: '0.28rem 0.45rem', fontSize: '0.76rem' }}
                                value={product.availability}
                                disabled={updatingAvailId === product._id}
                                onChange={(e) => handleQuickAvailability(product._id, e.target.value)}
                                aria-label={`Change availability for ${product.productName}`}
                              >
                                {AVAILABILITY_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td>
                            <span className="badge badge-silver" style={{ fontWeight: 700 }}>
                              #{Number(product.displayOrder ?? 0)}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--brand-navy)' }}>
                              {formatRelativeTime(product.updatedAt)}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                              {formatOrderDateTime(product.updatedAt)}
                            </div>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                              <button
                                type="button"
                                className={`btn btn-sm ${isExpanded ? 'btn-primary' : 'btn-outline'}`}
                                onClick={() => openInlineEditor(product)}
                              >
                                <Pencil size={13} /> {isExpanded ? 'Editing' : 'Edit'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => setDeletingProduct(product)}
                                aria-label={`Delete ${product.productName}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded ? (
                          <tr>
                            <td colSpan={8} style={{ padding: 0, background: 'var(--bg-primary)' }}>
                              <ProductInlineEditor
                                product={product}
                                draft={editDraft}
                                categories={categories}
                                saving={savingInline}
                                errorMsg={inlineError}
                                onChangeDraft={(patch) =>
                                  setEditDraft((prev) => (prev ? { ...prev, ...patch } : prev))
                                }
                                onSave={handleSaveInline}
                                onCancel={() => {
                                  setExpandedId(null);
                                  setEditDraft(null);
                                  setInlineError('');
                                }}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Responsive Card View (< 920px, zero horizontal scroll) */}
          <div className="product-mobile-list">
            <div className="card" style={{ padding: '0.65rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={allOnPageSelected}
                  onChange={toggleSelectPage}
                />
                Select Page ({paginatedProducts.length})
              </label>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {filteredProducts.length} items
              </span>
            </div>

            {paginatedProducts.map((product) => {
              const isExpanded = expandedId === product._id;
              const isChecked = selectedIds.has(product._id);
              const thumb = product.imageUrl
                ? resolveImageUrl(product.imageUrl, API_BASE_URL)
                : '';

              return (
                <article key={product._id} className="card product-mobile-card">
                  <div className="product-mobile-card__top">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectOne(product._id)}
                      aria-label={`Select ${product.productName}`}
                    />
                    <div className="product-thumb-box">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={product.productName}
                          loading="lazy"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <ImageIcon size={18} color="#64748B" />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <DietIndicator isVeg={product.isVeg} />
                        <strong style={{ color: 'var(--brand-navy)', fontSize: '0.94rem' }}>
                          {product.productName}
                        </strong>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {product.categoryId?.name || '—'} • <strong>{formatCurrency(product.price)}</strong> • Order #{Number(product.displayOrder ?? 0)}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        Updated {formatRelativeTime(product.updatedAt)}
                      </div>
                    </div>
                  </div>

                  <div className="product-mobile-card__controls">
                    <AvailabilityBadge availability={product.availability} />
                    <select
                      className="select-field"
                      style={{ flex: 1, minWidth: 120, padding: '0.35rem 0.5rem', fontSize: '0.8rem' }}
                      value={product.availability}
                      disabled={updatingAvailId === product._id}
                      onChange={(e) => handleQuickAvailability(product._id, e.target.value)}
                    >
                      {AVAILABILITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`btn btn-sm ${isExpanded ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => openInlineEditor(product)}
                    >
                      <Pencil size={13} /> {isExpanded ? 'Close' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setDeletingProduct(product)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  {isExpanded ? (
                    <div style={{ marginTop: '0.75rem' }}>
                      <ProductInlineEditor
                        product={product}
                        draft={editDraft}
                        categories={categories}
                        saving={savingInline}
                        errorMsg={inlineError}
                        onChangeDraft={(patch) =>
                          setEditDraft((prev) => (prev ? { ...prev, ...patch } : prev))
                        }
                        onSave={handleSaveInline}
                        onCancel={() => {
                          setExpandedId(null);
                          setEditDraft(null);
                          setInlineError('');
                        }}
                      />
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          {/* Pagination Footer */}
          <div className="card product-pagination-bar">
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Showing{' '}
              <strong>
                {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredProducts.length)}
              </strong>{' '}
              of <strong>{filteredProducts.length}</strong> product(s)
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <select
                className="select-field"
                style={{ width: 'auto', padding: '0.32rem 0.5rem', fontSize: '0.8rem' }}
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Products per page"
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </select>

              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} /> Prev
              </button>

              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--brand-navy)', padding: '0 0.25rem' }}>
                Page {safePage} / {totalPages}
              </span>

              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Create New Product Modal */}
      <ProductFormModal
        open={createModalOpen}
        initialProduct={null}
        categories={categories}
        onSave={async (formData) => {
          await createProduct(formData);
          setCreateModalOpen(false);
        }}
        onClose={() => setCreateModalOpen(false)}
      />

      {/* Single Archive / Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingProduct)}
        title="Archive Product from Active Menu?"
        message={
          deletingProduct
            ? `Remove "${deletingProduct.productName}" (${deletingProduct.productId}) from active menus? This archives the item safely so all historical order records and snapshots remain intact.`
            : ''
        }
        confirmLabel={deletingSingle ? 'Archiving...' : 'Confirm Delete'}
        variant="danger"
        onConfirm={async () => {
          if (!deletingProduct || deletingSingle) return;
          setDeletingSingle(true);
          try {
            await deleteProduct(deletingProduct._id);
            if (expandedId === deletingProduct._id) {
              setExpandedId(null);
              setEditDraft(null);
            }
            setDeletingProduct(null);
          } finally {
            setDeletingSingle(false);
          }
        }}
        onCancel={() => {
          if (!deletingSingle) setDeletingProduct(null);
        }}
      />

      {/* Bulk Archive / Delete Confirmation */}
      <ConfirmDialog
        open={bulkDeleteModalOpen}
        title={`Archive ${selectedIds.size} Selected Product(s)?`}
        message={
          selectedIds.size > 0
            ? `WARNING: This will remove ${selectedIds.size} selected product(s) from active Dining, Ordering, Waiter, and Availability menus (${selectedProductNames
                .slice(0, 5)
                .join(', ')}${selectedProductNames.length > 5 ? `, +${selectedProductNames.length - 5} more` : ''}). Historical orders and item snapshots in MongoDB Atlas will be preserved.`
            : ''
        }
        confirmLabel={bulkBusy ? 'Archiving...' : `Confirm Delete (${selectedIds.size})`}
        variant="danger"
        onConfirm={handleConfirmBulkDelete}
        onCancel={() => {
          if (!bulkBusy) setBulkDeleteModalOpen(false);
        }}
      />
    </div>
  );
}
