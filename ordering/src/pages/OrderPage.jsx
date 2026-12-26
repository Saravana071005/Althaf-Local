import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Globe,
  Leaf,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';
import { isOrderBlockedAvailability } from '@shared/constants/availability.js';
import { BRAND, formatBrandDisplayName } from '@shared/constants/brand.js';
import { formatCurrency, formatTableNoBadge, resolveImageUrl } from '@shared/utils/formatters.js';
import { evaluateProductOffer } from '@shared/utils/pricing.js';
import { API_BASE_URL } from '../api/client';
import BrandLogo from '../components/BrandLogo';
import CustomerLayout from '../components/CustomerLayout';
import ProductCard, { AvailabilityBadge } from '../components/ProductCard';
import StickyMiniCart from '../components/StickyMiniCart';
import { useOrdering } from '../context/OrderingContext';

const SPICE_OPTIONS = ['Regular', 'Mild', 'Extra Spicy'];

export default function OrderPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const {
    products,
    categories,
    publicTables,
    settings,
    loading,
    apiError,
    activeTable,
    lockedTable,
    optionalTable,
    setOptionalTable,
    customerQrValidation,
    cartQuantityMap,
    pricing,
    loadSharedMenuData,
    lockTableFromQr,
    verifyCustomerQrStatus,
    getItemPreference,
    setItemPreference,
    addToCart,
    updateCartQuantity,
    showToast,
  } = useOrdering();

  const rawTableParam = searchParams.get('table');
  const rawCtParam = searchParams.get('ct');
  const rawWaiterTokenParam = searchParams.get('t');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [vegOnly, setVegOnly] = useState(false);

  const [inspectedProduct, setInspectedProduct] = useState(null);
  const [spiceChoice, setSpiceChoice] = useState('Regular');
  const [customNote, setCustomNote] = useState('');

  useEffect(() => {
    if (rawWaiterTokenParam && !rawCtParam) {
      return;
    }
    if (!rawTableParam && !rawCtParam && location.pathname === '/') {
      return;
    }

    const result = lockTableFromQr(rawTableParam, rawCtParam || '');
    if (result.table || result.ct) {
      verifyCustomerQrStatus({
        tableNumber: result.table,
        ctToken: result.ct || '',
      });
    }
    if (result.tamperedAttempt) {
      showToast('Active table session preserved.', 'info');
      navigate('/order', { replace: true });
    }
  }, [
    location.pathname,
    rawTableParam,
    rawCtParam,
    rawWaiterTokenParam,
    lockTableFromQr,
    verifyCustomerQrStatus,
    navigate,
    showToast,
  ]);

  const inspectedOffer = useMemo(
    () => (inspectedProduct ? evaluateProductOffer(inspectedProduct) : null),
    [inspectedProduct]
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      if (vegOnly && !p.isVeg) continue;
      const cid = String(p.categoryId?._id || p.categoryId || '');
      if (cid) counts.set(cid, (counts.get(cid) || 0) + 1);
    }
    return counts;
  }, [products, vegOnly]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (vegOnly && !p.isVeg) return false;
      const catId = String(p.categoryId?._id || p.categoryId || '');
      if (selectedCategory !== 'ALL' && catId !== String(selectedCategory)) {
        return false;
      }
      if (!q) return true;
      const catName = String(p.categoryId?.name || '').toLowerCase();
      return (
        String(p.productName || '').toLowerCase().includes(q) ||
        catName.includes(q)
      );
    });
  }, [products, vegOnly, selectedCategory, searchQuery]);

  const handleInspect = useCallback(
    (product) => {
      const existingPref = getItemPreference(product._id);
      setSpiceChoice(existingPref?.spiceLevel || 'Regular');
      setCustomNote(existingPref?.note || '');
      setInspectedProduct(product);
    },
    [getItemPreference]
  );

  const handleAdd = useCallback(
    (product) => {
      addToCart(product);
    },
    [addToCart]
  );

  const handleIncrement = useCallback(
    (productId) => {
      updateCartQuantity(productId, 1);
    },
    [updateCartQuantity]
  );

  const handleDecrement = useCallback(
    (productId) => {
      updateCartQuantity(productId, -1);
    },
    [updateCartQuantity]
  );

  const handleSaveDishCustomization = () => {
    if (!inspectedProduct) return;
    const isDefault = spiceChoice === 'Regular' && !customNote.trim();
    setItemPreference(
      inspectedProduct._id,
      inspectedProduct.productName,
      isDefault ? null : { spiceLevel: spiceChoice, note: customNote }
    );
    const qty = cartQuantityMap.get(inspectedProduct._id) || 0;
    if (qty === 0 && !isOrderBlockedAvailability(inspectedProduct.availability)) {
      addToCart(inspectedProduct);
    } else {
      showToast(`Saved preference for ${inspectedProduct.productName}.`, 'success');
    }
    setInspectedProduct(null);
  };

  if (rawWaiterTokenParam && !rawCtParam) {
    return (
      <CustomerLayout showCartLink={false} showSessionBadge={false}>
        <div className="container" style={{ padding: '3rem 1rem' }}>
          <div className="empty-state">
            <div className="empty-state__icon">
              <AlertTriangle size={26} />
            </div>
            <h2 className="empty-state__title">Authorized Staff Only</h2>
            <p className="empty-state__desc">
              This QR code is restricted to restaurant staff operations.
            </p>
          </div>
        </div>
      </CustomerLayout>
    );
  }

  if (!customerQrValidation.valid && !customerQrValidation.checking && (lockedTable || rawCtParam)) {
    const statusLabel =
      customerQrValidation.status === 'REVOKED'
        ? 'Table QR Replaced'
        : customerQrValidation.status === 'DISABLED'
          ? 'Table QR Temporarily Disabled'
          : 'Invalid Table QR';

    return (
      <CustomerLayout showCartLink={false} showSessionBadge={false}>
        <div className="container" style={{ padding: '3rem 1rem' }}>
          <div className="empty-state">
            <div className="empty-state__icon">
              <AlertTriangle size={26} />
            </div>
            <h2 className="empty-state__title">{statusLabel}</h2>
            <p className="empty-state__desc">
              {customerQrValidation.message ||
                `Please scan an active QR code or order directly from the main menu.`}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate('/', { replace: true })}
            >
              Browse Main Menu
            </button>
          </div>
        </div>
      </CustomerLayout>
    );
  }

  const brandName = formatBrandDisplayName(settings?.restaurantName);
  const availableCount = products.filter((p) => !isOrderBlockedAvailability(p.availability)).length;

  return (
    <CustomerLayout
      activeTable={activeTable}
      cartCount={pricing.totalItems}
      brandSubtitle={lockedTable ? `Dine-In ${formatTableNoBadge(lockedTable)}` : 'Fresh Kitchen Menu'}
    >
      <div className="container ordering-menu-container">
        {/* MODERN COMPACT HERO STRIP */}
        <section className="dining-hero-banner" aria-label="Restaurant Overview">
          <div className="dining-hero-banner__main">
            <div className="dining-hero-banner__eyebrow">
              <Sparkles size={12} /> {brandName} • {settings?.openingHours || BRAND.defaultHours}
            </div>
            <h1 className="dining-hero-banner__title">
              {lockedTable
                ? `Welcome to ${formatTableNoBadge(lockedTable)}`
                : 'Order Fresh from Our Kitchen'}
            </h1>
            <p className="dining-hero-banner__sub">
              Browse {availableCount || 'live'} fresh dishes, customize spice preferences, and send your order directly to our kitchen.
            </p>
          </div>

          <div className="dining-hero-banner__controls">
            {lockedTable ? (
              <div className="hero-session-box">
                <span className="hero-session-box__label">Dining Table</span>
                <strong className="hero-session-box__val">
                  <Utensils size={14} /> {formatTableNoBadge(lockedTable)}
                </strong>
              </div>
            ) : publicTables.length > 0 ? (
              <div className="hero-session-box">
                <label htmlFor="menu-optional-table" className="hero-session-box__label">
                  Table (Optional)
                </label>
                <select
                  id="menu-optional-table"
                  className="select-field hero-table-select"
                  value={optionalTable ? String(optionalTable) : ''}
                  onChange={(e) => setOptionalTable(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Online Dining (No Table)</option>
                  {publicTables.map((t) => (
                    <option key={t.tableNumber} value={String(t.tableNumber)}>
                      Table {String(t.tableNumber).padStart(2, '0')}
                      {t.tableName ? ` • ${t.tableName}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="hero-session-box">
                <span className="hero-session-box__label">Order Mode</span>
                <strong className="hero-session-box__val">
                  <Globe size={14} /> Online Order
                </strong>
              </div>
            )}

            {pricing.totalItems > 0 ? (
              <div className="hero-total-box" aria-live="polite">
                <span className="hero-total-box__label">
                  {pricing.totalItems} {pricing.totalItems === 1 ? 'Item' : 'Items'} in Cart
                </span>
                <strong className="hero-total-box__val">{formatCurrency(pricing.totalAmount)}</strong>
              </div>
            ) : null}
          </div>
        </section>

        {/* STICKY SEARCH & CATEGORY NAVIGATION BAR */}
        <section className="dining-filter-bar" aria-label="Search and Categories">
          <div className="dining-filter-top">
            <div className="search-input-wrap dining-search-wrap">
              <Search size={16} className="search-input-wrap__icon" aria-hidden="true" />
              <input
                type="search"
                role="searchbox"
                aria-label="Search dishes by name or category"
                className="input-field search-input-wrap__input dining-search-input"
                placeholder="Search biryani, fried rice, starters..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="search-input-wrap__clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={15} />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              className={`veg-toggle-btn ${vegOnly ? 'veg-toggle-btn--active' : ''}`}
              aria-pressed={vegOnly}
              onClick={() => setVegOnly((v) => !v)}
            >
              <Leaf size={14} /> Veg Only
            </button>
          </div>

          <nav className="filter-pills-scroll dining-categories-row" aria-label="Product categories">
            <button
              type="button"
              className={`filter-pill ${selectedCategory === 'ALL' ? 'filter-pill--active' : ''}`}
              onClick={() => setSelectedCategory('ALL')}
            >
              All ({vegOnly ? products.filter((p) => p.isVeg).length : products.length})
            </button>
            {categories.map((cat) => {
              const cnt = categoryCounts.get(String(cat._id)) || 0;
              return (
                <button
                  key={cat._id}
                  type="button"
                  className={`filter-pill ${selectedCategory === cat._id ? 'filter-pill--active' : ''}`}
                  onClick={() => setSelectedCategory(cat._id)}
                >
                  {cat.name} ({cnt})
                </button>
              );
            })}
          </nav>
        </section>

        {apiError && products.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state__icon">
              <AlertTriangle size={26} />
            </div>
            <h2 className="empty-state__title">Unable to Load Menu</h2>
            <p className="empty-state__desc">{apiError}</p>
            <button type="button" className="btn btn-primary" onClick={loadSharedMenuData}>
              <RefreshCw size={16} /> Retry Menu
            </button>
          </div>
        ) : loading && products.length === 0 ? (
          <div className="menu-grid" aria-label="Loading menu">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="menu-card-skeleton">
                <div className="menu-card-skeleton__img" />
                <div className="menu-card-skeleton__line" />
                <div className="menu-card-skeleton__line menu-card-skeleton__line--short" />
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="empty-state">
            <h3 className="empty-state__title">No dishes match your filter</h3>
            <p className="empty-state__desc">Clear your search or switch category to view all dishes.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('ALL');
                setVegOnly(false);
              }}
            >
              Show All Dishes
            </button>
          </div>
        ) : (
          <div className="menu-grid">
            {filteredProducts.map((product, index) => (
              <ProductCard
                key={product._id}
                product={product}
                priorityImage={index < 4}
                quantityInCart={cartQuantityMap.get(product._id) || 0}
                onInspect={handleInspect}
                onAdd={handleAdd}
                onIncrement={handleIncrement}
                onDecrement={handleDecrement}
              />
            ))}
          </div>
        )}
      </div>

      {/* DISH CUSTOMIZATION MODAL */}
      {inspectedProduct ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customize-dish-title"
          onClick={() => setInspectedProduct(null)}
        >
          <div className="modal-card modal-card--sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-row">
                <BrandLogo size="xs" showWordmark={false} />
                <h3 id="customize-dish-title" className="modal-title">
                  {inspectedProduct.productName}
                </h3>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setInspectedProduct(null)}
                aria-label="Close dish details"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ borderRadius: 'var(--radius-md)', overflow: 'hidden', aspectRatio: '16 / 10', background: '#eef2f8' }}>
                <img
                  src={resolveImageUrl(inspectedProduct.imageUrl, API_BASE_URL)}
                  alt={inspectedProduct.productName}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className={`diet-dot ${inspectedProduct.isVeg ? 'diet-dot--veg' : 'diet-dot--nonveg'}`} />
                  {inspectedOffer?.hasActiveOffer ? (
                    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.4rem' }}>
                      <strong style={{ color: 'var(--brand-navy)' }}>{formatCurrency(inspectedOffer.effectivePrice)}</strong>
                      <s style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{formatCurrency(inspectedOffer.originalPrice)}</s>
                      <span className="badge badge-available" style={{ fontSize: '0.7rem' }}>
                        Save {formatCurrency(inspectedOffer.offerSavings)}
                      </span>
                    </span>
                  ) : (
                    <strong style={{ color: 'var(--brand-navy)' }}>{formatCurrency(inspectedProduct.price)}</strong>
                  )}
                </div>
                <AvailabilityBadge availability={inspectedProduct.availability} />
              </div>
              {inspectedProduct.description ? (
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                  {inspectedProduct.description}
                </p>
              ) : null}

              {!isOrderBlockedAvailability(inspectedProduct.availability) ? (
                <>
                  <div>
                    <div className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <SlidersHorizontal size={14} /> Spice Level (Optional)
                    </div>
                    <div className="availability-pills">
                      {SPICE_OPTIONS.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={`filter-pill ${spiceChoice === opt ? 'filter-pill--active' : ''}`}
                          onClick={() => setSpiceChoice(opt)}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="dish-custom-note" className="form-label">
                      Special Request (Optional)
                    </label>
                    <input
                      id="dish-custom-note"
                      type="text"
                      className="input-field"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="e.g. Less spicy, no onions..."
                    />
                  </div>
                </>
              ) : null}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setInspectedProduct(null)}>
                Close
              </button>
              {!isOrderBlockedAvailability(inspectedProduct.availability) ? (
                <button type="button" className="btn btn-primary" onClick={handleSaveDishCustomization}>
                  Save &amp; Add to Cart
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <StickyMiniCart itemCount={pricing.totalItems} totalAmount={pricing.totalAmount} to="/cart" />
    </CustomerLayout>
  );
}
