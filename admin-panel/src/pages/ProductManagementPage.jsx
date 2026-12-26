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
  Package,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Camera,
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
import { formatProductCode } from '../utils/takeawayTax';
import { useAdmin } from '../context/AdminContext';

const AVAILABILITY_OPTIONS = [
  { value: AVAILABILITY.AVAILABLE, label: 'Available' },
  { value: AVAILABILITY.UNAVAILABLE, label: 'Unavailable' },
  { value: AVAILABILITY.OUT_OF_STOCK, label: 'Out of Stock' },
  { value: AVAILABILITY.LIMITED, label: 'Limited Stock' },
];

function useIsDesktopViewport() {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 920px)').matches
      : true
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia('(min-width: 920px)');
    const onChange = (e) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return isDesktop;
}

function ProductImageQuickModal({ product, onSave, onClose }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [removeImage, setRemoveImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!product) return;
    setSelectedFile(null);
    setImageUrlInput(product.imageUrl || '');
    setPreviewUrl(product.imageUrl ? resolveImageUrl(product.imageUrl, API_BASE_URL) : '');
    setRemoveImage(false);
    setErrorMsg('');
    setSaving(false);
  }, [product]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  if (!product) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setRemoveImage(false);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleClearImage = () => {
    setSelectedFile(null);
    setImageUrlInput('');
    setPreviewUrl('');
    setRemoveImage(true);
  };

  const hasPendingChange =
    Boolean(selectedFile) ||
    removeImage ||
    String(imageUrlInput || '').trim() !== String(product.imageUrl || '').trim();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!hasPendingChange) {
      onClose();
      return;
    }

    const formData = new FormData();
    if (selectedFile) {
      formData.append('image', selectedFile);
    } else if (removeImage) {
      formData.append('removeImage', 'true');
    } else {
      formData.append('imageUrl', String(imageUrlInput || '').trim());
    }

    setSaving(true);
    setErrorMsg('');
    try {
      await onSave(product._id, formData);
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Image update failed. Existing image has been preserved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="quick-img-title">
      <form className="modal-card" style={{ maxWidth: 460 }} onSubmit={handleSubmit}>
        <div className="modal-header">
          <h3 id="quick-img-title" className="modal-title">
            Edit Product Image — {product.productName}
          </h3>
          <button type="button" className="modal-close-btn" onClick={() => !saving && onClose()} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {errorMsg ? (
            <div style={{ padding: '0.6rem 0.85rem', borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontSize: '0.84rem', fontWeight: 600 }}>
              {errorMsg}
            </div>
          ) : null}

          <div
            style={{
              width: '100%',
              aspectRatio: '16 / 10',
              borderRadius: 12,
              overflow: 'hidden',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {previewUrl ? (
              <img src={previewUrl} alt={product.productName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                <ImageIcon size={32} style={{ opacity: 0.6, marginBottom: 6 }} />
                <div>No Image Selected</div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', flex: 1, justifyContent: 'center' }}>
              <Upload size={14} />
              {selectedFile ? selectedFile.name.slice(0, 24) : previewUrl ? 'Choose Replacement Image' : 'Upload Image'}
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                style={{ display: 'none' }}
              />
            </label>

            {previewUrl || (product.imageUrl && !removeImage) ? (
              <button type="button" className="btn btn-danger btn-sm" onClick={handleClearImage}>
                <Trash2 size={14} /> Remove Image
              </button>
            ) : null}
          </div>

          <div>
            <label htmlFor="quick-img-url" className="form-label">Or Image URL</label>
            <input
              id="quick-img-url"
              type="text"
              className="input-field"
              placeholder="Paste image URL or keep existing..."
              value={removeImage ? '' : imageUrlInput}
              onChange={(e) => {
                const v = e.target.value;
                setImageUrlInput(v);
                setSelectedFile(null);
                setRemoveImage(false);
                setPreviewUrl(v ? resolveImageUrl(v, API_BASE_URL) : '');
              }}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Uploading...' : hasPendingChange ? 'Save Image' : 'Done'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function ProductManagementPage() {
  const {
    products,
    categories,
    loadingData,
    refreshAllData,
    createCategory,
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
  const [waiterVisFilter, setWaiterVisFilter] = useState('ALL');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Add / Full Edit Product Modal State
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);

  // Quick Hover Image Edit Modal
  const [quickImageProduct, setQuickImageProduct] = useState(null);

  // Inline Product Name Editing State
  const [inlineNameId, setInlineNameId] = useState(null);
  const [inlineNameValue, setInlineNameValue] = useState('');
  const [savingNameId, setSavingNameId] = useState(null);

  // Quick status & visibility locks
  const [updatingAvailId, setUpdatingAvailId] = useState(null);
  const [updatingWaiterVisId, setUpdatingWaiterVisId] = useState(null);

  // Single Delete Confirmation
  const [deletingProduct, setDeletingProduct] = useState(null);
  const [deletingSingle, setDeletingSingle] = useState(false);

  // Bulk Selection & Bulk Actions State
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkAvailability, setBulkAvailability] = useState(AVAILABILITY.AVAILABLE);
  const [bulkPriceMode, setBulkPriceMode] = useState('set');
  const [bulkPriceValue, setBulkPriceValue] = useState('');
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const isDesktopViewport = useIsDesktopViewport();
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (!bulkCategoryId && categories.length > 0) {
      setBulkCategoryId(categories[0]._id);
    }
  }, [categories, bulkCategoryId]);

  useEffect(() => {
    const activeIds = new Set(products.map((p) => p._id));
    setSelectedIds((prev) => {
      const cleaned = new Set([...prev].filter((id) => activeIds.has(id)));
      return cleaned.size === prev.size ? prev : cleaned;
    });
  }, [products]);

  const summaryCounts = useMemo(() => {
    let available = 0;
    let unavailable = 0;
    let hiddenFromWaiter = 0;
    let limited = 0;
    for (const p of products) {
      if (p.availability === AVAILABILITY.AVAILABLE) available += 1;
      else if (p.availability === AVAILABILITY.UNAVAILABLE || p.availability === AVAILABILITY.OUT_OF_STOCK) {
        unavailable += 1;
      } else if (p.availability === AVAILABILITY.LIMITED) {
        limited += 1;
      }
      if (p.waiterVisible === false) hiddenFromWaiter += 1;
    }
    return { total: products.length, available, unavailable, hiddenFromWaiter, limited };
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
      const isWaiterShown = p.waiterVisible !== false;
      if (waiterVisFilter === 'VISIBLE' && !isWaiterShown) return false;
      if (waiterVisFilter === 'HIDDEN' && isWaiterShown) return false;

      const numericPrice = Number(p.price || 0);
      if (minP !== null && Number.isFinite(minP) && numericPrice < minP) return false;
      if (maxP !== null && Number.isFinite(maxP) && numericPrice > maxP) return false;

      if (q) {
        const numericQuery = /^\d+$/.test(q) ? Number(q) : null;
        const numCode = formatProductCode(p).toLowerCase();
        const hit =
          String(p.productName || '').toLowerCase().includes(q) ||
          String(p.description || '').toLowerCase().includes(q) ||
          String(p.productId || '').toLowerCase().includes(q) ||
          numCode.includes(q) ||
          (numericQuery !== null && Number(p.productNumber) === numericQuery) ||
          String(catName).toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'product_id_asc') {
        const diff = Number(a.productNumber ?? 999999) - Number(b.productNumber ?? 999999);
        return diff !== 0 ? diff : String(a.productName).localeCompare(String(b.productName));
      }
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
  }, [products, searchQuery, selectedCategory, availFilter, waiterVisFilter, minPrice, maxPrice, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedCategory, availFilter, waiterVisFilter, minPrice, maxPrice, sortBy, pageSize]);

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

  const startInlineNameEdit = (product) => {
    setInlineNameId(product._id);
    setInlineNameValue(product.productName || '');
  };

  const cancelInlineNameEdit = () => {
    setInlineNameId(null);
    setInlineNameValue('');
  };

  const saveInlineNameEdit = async (product) => {
    const cleaned = inlineNameValue.trim();
    if (!cleaned) {
      showToast('Product name cannot be empty.', 'warning');
      return;
    }
    if (cleaned === product.productName) {
      cancelInlineNameEdit();
      return;
    }
    setSavingNameId(product._id);
    try {
      await updateProduct(product._id, { productName: cleaned });
      cancelInlineNameEdit();
    } catch (err) {
      showToast(err.message || 'Failed to rename product.', 'error');
    } finally {
      setSavingNameId(null);
    }
  };

  const handleQuickAvailability = async (productId, nextAvail) => {
    setUpdatingAvailId(productId);
    try {
      await setProductAvailability(productId, nextAvail);
    } catch (err) {
      showToast(err.message || 'Failed to update availability.', 'error');
    } finally {
      setUpdatingAvailId(null);
    }
  };

  const handleToggleWaiterVisibility = async (product) => {
    const nextVal = !(product.waiterVisible !== false);
    setUpdatingWaiterVisId(product._id);
    try {
      await updateProduct(product._id, { waiterVisible: nextVal });
    } catch (err) {
      showToast(err.message || 'Failed to update Waiter menu visibility.', 'error');
    } finally {
      setUpdatingWaiterVisId(null);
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

  const handleBulkWaiterVisibility = async (nextWaiterVisible) => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      await bulkUpdateProducts('update_waiter_visibility', Array.from(selectedIds), {
        waiterVisible: nextWaiterVisible,
      });
    } catch (err) {
      showToast(err.message || 'Bulk Waiter visibility update failed.', 'error');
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
    setWaiterVisFilter('ALL');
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
              Products Control Center
            </strong>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Manage images, dish names, prices, descriptions, food availability, and Waiter menu visibility in one unified workspace.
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
            onClick={() => {
              setEditingProduct(null);
              setFormModalOpen(true);
            }}
          >
            <Plus size={15} /> Add Product
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${availFilter === 'ALL' && waiterVisFilter === 'ALL' ? 'kpi-card--selected' : ''}`}
          onClick={() => {
            setAvailFilter('ALL');
            setWaiterVisFilter('ALL');
          }}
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
          <div className="kpi-card__sub">Orderable right now</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${availFilter === AVAILABILITY.UNAVAILABLE ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setAvailFilter((cur) => (cur === AVAILABILITY.UNAVAILABLE ? 'ALL' : AVAILABILITY.UNAVAILABLE))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Unavailable / Out</span>
            <span className="kpi-card__icon" style={{ background: '#fee2e2', color: '#b91c1c' }}>
              <XCircle size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{summaryCounts.unavailable}</div>
          <div className="kpi-card__sub">Ordering blocked on backend</div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-card--interactive ${waiterVisFilter === 'HIDDEN' ? 'kpi-card--selected' : ''}`}
          onClick={() =>
            setWaiterVisFilter((cur) => (cur === 'HIDDEN' ? 'ALL' : 'HIDDEN'))
          }
        >
          <div className="kpi-card__top">
            <span className="kpi-card__label">Hidden in Waiter Menu</span>
            <span className="kpi-card__icon" style={{ background: '#e2e8f0', color: '#334155' }}>
              <EyeOff size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{summaryCounts.hiddenFromWaiter}</div>
          <div className="kpi-card__sub">Omitted from Waiter APK menu</div>
        </button>
      </div>

      {/* Search, Filters & Sort Toolbar */}
      <div className="card product-mgmt-toolbar">
        <div className="product-mgmt-toolbar__row">
          <div className="search-input-wrap" style={{ flex: '1 1 220px', maxWidth: 'none' }}>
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
            style={{ width: 'auto', minWidth: 150 }}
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
            style={{ width: 'auto', minWidth: 145 }}
            value={availFilter}
            onChange={(e) => setAvailFilter(e.target.value)}
            aria-label="Filter by availability"
          >
            <option value="ALL">All Availability</option>
            {AVAILABILITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 165 }}
            value={waiterVisFilter}
            onChange={(e) => setWaiterVisFilter(e.target.value)}
            aria-label="Filter by Waiter Menu Visibility"
          >
            <option value="ALL">Waiter Menu: All</option>
            <option value="VISIBLE">Waiter Menu: Shown</option>
            <option value="HIDDEN">Waiter Menu: Hidden</option>
          </select>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <input
              type="number"
              min="0"
              className="input-field"
              style={{ width: 82, padding: '0.52rem 0.55rem' }}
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
              style={{ width: 82, padding: '0.52rem 0.55rem' }}
              placeholder="Max ₹"
              aria-label="Maximum price"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
          </div>

          <select
            className="select-field"
            style={{ width: 'auto', minWidth: 170 }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort products"
          >
            <option value="updated_desc">Sort: Recently Updated</option>
            <option value="product_id_asc">Sort: Product ID (001→999)</option>
            <option value="display_order">Sort: Display Order</option>
            <option value="name_asc">Sort: Name (A–Z)</option>
            <option value="name_desc">Sort: Name (Z–A)</option>
            <option value="price_asc">Sort: Price (Low → High)</option>
            <option value="price_desc">Sort: Price (High → Low)</option>
            <option value="newest">Sort: Newest Created</option>
          </select>
        </div>
      </div>

      {/* Bulk Action Bar */}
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
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedIds(new Set())}>
              Clear
            </button>
          </div>

          <div className="product-bulk-bar__actions">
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

            <div className="product-bulk-group">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={bulkBusy}
                onClick={() => handleBulkWaiterVisibility(true)}
              >
                <Eye size={13} /> Show in Waiter Menu
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={bulkBusy}
                onClick={() => handleBulkWaiterVisibility(false)}
              >
                <EyeOff size={13} /> Hide from Waiter Menu
              </button>
            </div>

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

      {/* Products List */}
      {filteredProducts.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching products"
          description="Try clearing search/filters or click Add Product to create a dish."
          action={
            <button type="button" className="btn btn-outline" onClick={resetAllFilters}>
              Reset Filters
            </button>
          }
        />
      ) : (
        <>
          {isDesktopViewport ? (
          /* Desktop Table View */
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
                    <th>Availability</th>
                    <th>Waiter Menu Visibility</th>
                    <th>Updated</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedProducts.map((product) => {
                    const isChecked = selectedIds.has(product._id);
                    const isEditingName = inlineNameId === product._id;
                    const isWaiterShown = product.waiterVisible !== false;
                    const thumb = product.imageUrl
                      ? resolveImageUrl(product.imageUrl, API_BASE_URL)
                      : '';
                    return (
                      <tr key={product._id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(product._id)}
                            aria-label={`Select ${product.productName}`}
                          />
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <button
                              type="button"
                              className="product-thumb-box product-thumb-trigger"
                              onClick={() => setQuickImageProduct(product)}
                              title="Click to upload or replace image"
                              aria-label={`Edit image for ${product.productName}`}
                            >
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
                              <span className="product-thumb-overlay">
                                <Camera size={13} />
                                Edit
                              </span>
                            </button>

                            <div style={{ minWidth: 160 }}>
                              {isEditingName ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <input
                                    type="text"
                                    className="input-field"
                                    style={{ padding: '0.3rem 0.55rem', fontSize: '0.86rem', minWidth: 150 }}
                                    value={inlineNameValue}
                                    onChange={(e) => setInlineNameValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        saveInlineNameEdit(product);
                                      } else if (e.key === 'Escape') {
                                        cancelInlineNameEdit();
                                      }
                                    }}
                                    disabled={savingNameId === product._id}
                                    aria-label="Edit product name"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-success btn-sm"
                                    disabled={savingNameId === product._id}
                                    onClick={() => saveInlineNameEdit(product)}
                                    aria-label="Save product name"
                                  >
                                    <Check size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={savingNameId === product._id}
                                    onClick={cancelInlineNameEdit}
                                    aria-label="Cancel product name edit"
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                  <DietIndicator isVeg={product.isVeg} />
                                  <strong style={{ color: 'var(--brand-navy)' }}>
                                    {product.productName}
                                  </strong>
                                  <button
                                    type="button"
                                    className="product-name-pencil-btn"
                                    onClick={() => startInlineNameEdit(product)}
                                    title="Edit product name inline"
                                    aria-label={`Edit name for ${product.productName}`}
                                  >
                                    <Pencil size={13} />
                                  </button>
                                  {product.hasActiveOffer ? (
                                    <span className="badge badge-navy" style={{ fontSize: '0.66rem' }}>
                                      Offer: {formatCurrency(product.effectivePrice)}
                                    </span>
                                  ) : null}
                                </div>
                              )}
                                <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span className="badge badge-navy" style={{ fontSize: '0.66rem', padding: '0.1rem 0.45rem', fontFamily: 'monospace' }}>
                                    ID {formatProductCode(product)}
                                  </span>
                                  <code>{product.productId}</code>
                                  {product.isVisible === false ? ' • Hidden on public site' : ''}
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
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <AvailabilityBadge availability={product.availability} />
                            <select
                              className="select-field"
                              style={{ width: 'auto', minWidth: 118, padding: '0.26rem 0.45rem', fontSize: '0.76rem' }}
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
                          <button
                            type="button"
                            disabled={updatingWaiterVisId === product._id}
                            className={`visibility-pill-btn ${
                              isWaiterShown ? 'visibility-pill-btn--shown' : 'visibility-pill-btn--hidden'
                            }`}
                            onClick={() => handleToggleWaiterVisibility(product)}
                            title="Click to toggle Waiter APK menu visibility"
                            aria-label={`Waiter menu visibility for ${product.productName}: ${isWaiterShown ? 'Shown' : 'Hidden'}`}
                          >
                            {isWaiterShown ? <Eye size={13} /> : <EyeOff size={13} />}
                            {isWaiterShown ? 'Shown in Waiter Menu' : 'Hidden from Waiter Menu'}
                          </button>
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
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setEditingProduct(product);
                                setFormModalOpen(true);
                              }}
                            >
                              <Pencil size={13} /> Edit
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          ) : (
          /* Mobile Responsive Card View */
          <div className="product-mobile-list">
            <div className="card" style={{ padding: '0.65rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', fontWeight: 600 }}>
                <input type="checkbox" checked={allOnPageSelected} onChange={toggleSelectPage} />
                Select Page ({paginatedProducts.length})
              </label>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {filteredProducts.length} items
              </span>
            </div>

            {paginatedProducts.map((product) => {
              const isChecked = selectedIds.has(product._id);
              const isEditingName = inlineNameId === product._id;
              const isWaiterShown = product.waiterVisible !== false;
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
                    <button
                      type="button"
                      className="product-thumb-box product-thumb-trigger"
                      onClick={() => setQuickImageProduct(product)}
                      aria-label={`Edit image for ${product.productName}`}
                    >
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
                      <span className="product-thumb-overlay">
                        <Camera size={12} />
                        Edit
                      </span>
                    </button>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      {isEditingName ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <input
                            type="text"
                            className="input-field"
                            style={{ padding: '0.3rem 0.5rem', fontSize: '0.86rem' }}
                            value={inlineNameValue}
                            onChange={(e) => setInlineNameValue(e.target.value)}
                            disabled={savingNameId === product._id}
                            autoFocus
                          />
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            disabled={savingNameId === product._id}
                            onClick={() => saveInlineNameEdit(product)}
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={cancelInlineNameEdit}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <DietIndicator isVeg={product.isVeg} />
                          <strong style={{ color: 'var(--brand-navy)', fontSize: '0.94rem' }}>
                            {product.productName}
                          </strong>
                          <button
                            type="button"
                            className="product-name-pencil-btn"
                            onClick={() => startInlineNameEdit(product)}
                            aria-label={`Edit name for ${product.productName}`}
                          >
                            <Pencil size={12} />
                          </button>
                        </div>
                      )}
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="badge badge-navy" style={{ fontSize: '0.66rem', padding: '0.1rem 0.4rem', fontFamily: 'monospace' }}>
                          ID {formatProductCode(product)}
                        </span>
                        <span>{product.categoryId?.name || '—'} • <strong>{formatCurrency(product.price)}</strong></span>
                      </div>
                      <div style={{ marginTop: 5 }}>
                        <button
                          type="button"
                          disabled={updatingWaiterVisId === product._id}
                          className={`visibility-pill-btn ${
                            isWaiterShown ? 'visibility-pill-btn--shown' : 'visibility-pill-btn--hidden'
                          }`}
                          onClick={() => handleToggleWaiterVisibility(product)}
                        >
                          {isWaiterShown ? <Eye size={12} /> : <EyeOff size={12} />}
                          {isWaiterShown ? 'Shown in Waiter Menu' : 'Hidden from Waiter Menu'}
                        </button>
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
                      aria-label={`Change availability for ${product.productName}`}
                    >
                      {AVAILABILITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setEditingProduct(product);
                        setFormModalOpen(true);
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
                </article>
              );
            })}
          </div>
          )}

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

      {/* Complete Add / Edit Product Modal */}
      <ProductFormModal
        open={formModalOpen}
        initialProduct={editingProduct}
        categories={categories}
        onCreateCategory={createCategory}
        onSave={async (formData) => {
          if (editingProduct) {
            await updateProduct(editingProduct._id, formData);
          } else {
            await createProduct(formData);
          }
          setFormModalOpen(false);
          setEditingProduct(null);
        }}
        onClose={() => {
          setFormModalOpen(false);
          setEditingProduct(null);
        }}
      />

      {/* Quick Image Upload/Replace Modal */}
      <ProductImageQuickModal
        product={quickImageProduct}
        onSave={updateProduct}
        onClose={() => setQuickImageProduct(null)}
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
