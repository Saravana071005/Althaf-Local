import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgePercent,
  CheckCircle2,
  Clock,
  Eye,
  IndianRupee,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  TicketPercent,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import { COUPON_SCOPE, COUPON_STATUS, DISCOUNT_TYPES } from '../../../../shared/constants/coupon.js';
import {
  formatCurrency,
  formatOrderDateTime,
  formatOrderType,
  formatTableNoBadge,
} from '../../../../shared/utils/formatters.js';
import { evaluateProductOffer } from '../../../../shared/utils/pricing.js';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

function toLocalDateTimeInput(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDefaultExpiryLocal() {
  const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  d.setHours(23, 59, 0, 0);
  return toLocalDateTimeInput(d);
}

function CouponRuntimeBadge({ status }) {
  if (status === 'ACTIVE') {
    return <span className="badge badge-available">ACTIVE</span>;
  }
  if (status === 'EXPIRED') {
    return <span className="badge badge-unavailable">EXPIRED</span>;
  }
  if (status === 'SCHEDULED' || status === 'LIMIT_REACHED') {
    return <span className="badge badge-limited">{status.replace('_', ' ')}</span>;
  }
  return <span className="badge badge-silver">INACTIVE</span>;
}

const EMPTY_COUPON_FORM = () => ({
  code: '',
  name: '',
  description: '',
  discountType: DISCOUNT_TYPES.PERCENTAGE,
  discountValue: '20',
  applicableScope: COUPON_SCOPE.ALL,
  applicableProductIds: [],
  allowWithProductOffers: true,
  minCartValue: '0',
  maxDiscountAmount: '0',
  startDate: toLocalDateTimeInput(new Date()),
  expiryDate: getDefaultExpiryLocal(),
  maxUsageLimit: '0',
  perCustomerLimit: '0',
  status: COUPON_STATUS.ACTIVE,
});

export default function CouponsPage() {
  const {
    coupons,
    couponSummary,
    products,
    loadCoupons,
    createCoupon,
    updateCoupon,
    toggleCouponStatus,
    deleteCoupon,
    fetchCouponOrders,
    updateProductOffer,
    showToast,
  } = useAdmin();

  const [activeTab, setActiveTab] = useState('coupons'); // 'coupons' | 'offers'
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);

  // Coupon Create / Edit Modal
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [couponForm, setCouponForm] = useState(EMPTY_COUPON_FORM);
  const [productPickSearch, setProductPickSearch] = useState('');
  const [savingCoupon, setSavingCoupon] = useState(false);
  const [couponFormError, setCouponFormError] = useState('');

  // Coupon Delete & Inspect Orders
  const [deletingCoupon, setDeletingCoupon] = useState(null);
  const [ordersModal, setOrdersModal] = useState(null); // { coupon, orders, loading }

  // Product Offer Modal
  const [offerModalProduct, setOfferModalProduct] = useState(null);
  const [offerForm, setOfferForm] = useState({
    isActive: true,
    offerPrice: '',
    label: 'Special Offer',
    startDate: '',
    expiryDate: '',
  });
  const [savingOffer, setSavingOffer] = useState(false);
  const [offerFormError, setOfferFormError] = useState('');

  useEffect(() => {
    loadCoupons().catch(() => {});
  }, [loadCoupons]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCoupons();
      showToast('Coupons and offers synced.', 'success');
    } catch (err) {
      showToast(err.message || 'Unable to sync coupons.', 'error');
    } finally {
      setRefreshing(false);
    }
  }, [loadCoupons, showToast]);

  const filteredCoupons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return coupons.filter((c) => {
      const matchStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'EXPIRED'
            ? c.isExpired
            : c.runtimeStatus === statusFilter;
      const matchQuery =
        !q ||
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
  }, [coupons, search, statusFilter]);

  const filteredProductsForOffers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      return (
        p.productName.toLowerCase().includes(q) ||
        (p.categoryId?.name || '').toLowerCase().includes(q) ||
        (p.productId || '').toLowerCase().includes(q)
      );
    });
  }, [products, search]);

  const filteredPickerProducts = useMemo(() => {
    const q = productPickSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      return (
        p.productName.toLowerCase().includes(q) ||
        (p.categoryId?.name || '').toLowerCase().includes(q)
      );
    });
  }, [products, productPickSearch]);

  const openCreateCouponModal = () => {
    setEditingCoupon(null);
    setCouponForm(EMPTY_COUPON_FORM());
    setProductPickSearch('');
    setCouponFormError('');
    setCouponModalOpen(true);
  };

  const openEditCouponModal = (coupon) => {
    setEditingCoupon(coupon);
    setCouponForm({
      code: coupon.code || '',
      name: coupon.name || '',
      description: coupon.description || '',
      discountType: coupon.discountType || DISCOUNT_TYPES.PERCENTAGE,
      discountValue: String(coupon.discountValue ?? ''),
      applicableScope: coupon.applicableScope || COUPON_SCOPE.ALL,
      applicableProductIds: (coupon.applicableProductIds || []).map((p) => String(p._id || p)),
      allowWithProductOffers: coupon.allowWithProductOffers !== false,
      minCartValue: String(coupon.minCartValue ?? 0),
      maxDiscountAmount: String(coupon.maxDiscountAmount ?? 0),
      startDate: toLocalDateTimeInput(coupon.startDate),
      expiryDate: toLocalDateTimeInput(coupon.expiryDate),
      maxUsageLimit: String(coupon.maxUsageLimit ?? 0),
      perCustomerLimit: String(coupon.perCustomerLimit ?? 0),
      status: coupon.status || COUPON_STATUS.ACTIVE,
    });
    setProductPickSearch('');
    setCouponFormError('');
    setCouponModalOpen(true);
  };

  const handleToggleProductSelection = (productId) => {
    setCouponForm((prev) => {
      const exists = prev.applicableProductIds.includes(productId);
      return {
        ...prev,
        applicableProductIds: exists
          ? prev.applicableProductIds.filter((id) => id !== productId)
          : [...prev.applicableProductIds, productId],
      };
    });
  };

  const handleSaveCoupon = async (e) => {
    e.preventDefault();
    setCouponFormError('');

    const payload = {
      code: couponForm.code.trim().toUpperCase(),
      name: couponForm.name.trim(),
      description: couponForm.description.trim(),
      discountType: couponForm.discountType,
      discountValue: Number(couponForm.discountValue),
      applicableScope: couponForm.applicableScope,
      applicableProductIds:
        couponForm.applicableScope === COUPON_SCOPE.SELECTED ? couponForm.applicableProductIds : [],
      allowWithProductOffers: Boolean(couponForm.allowWithProductOffers),
      minCartValue: Number(couponForm.minCartValue || 0),
      maxDiscountAmount: Number(couponForm.maxDiscountAmount || 0),
      startDate: new Date(couponForm.startDate).toISOString(),
      expiryDate: new Date(couponForm.expiryDate).toISOString(),
      maxUsageLimit: Number(couponForm.maxUsageLimit || 0),
      perCustomerLimit: Number(couponForm.perCustomerLimit || 0),
      status: couponForm.status,
    };

    if (!payload.code || payload.code.length < 3) {
      setCouponFormError('Coupon code must be at least 3 characters.');
      return;
    }
    if (!payload.name) {
      setCouponFormError('Coupon name is required.');
      return;
    }
    if (!Number.isFinite(payload.discountValue) || payload.discountValue <= 0) {
      setCouponFormError('Discount value must be greater than 0.');
      return;
    }
    if (
      payload.discountType === DISCOUNT_TYPES.PERCENTAGE &&
      payload.discountValue > 100
    ) {
      setCouponFormError('Percentage discount cannot exceed 100%.');
      return;
    }
    if (
      payload.applicableScope === COUPON_SCOPE.SELECTED &&
      payload.applicableProductIds.length === 0
    ) {
      setCouponFormError('Select at least one product when applying to Selected Products.');
      return;
    }

    setSavingCoupon(true);
    try {
      if (editingCoupon) {
        await updateCoupon(editingCoupon._id, payload);
      } else {
        await createCoupon(payload);
      }
      setCouponModalOpen(false);
    } catch (err) {
      setCouponFormError(err.message || 'Failed to save coupon.');
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleStatus = async (coupon) => {
    const nextStatus =
      coupon.status === COUPON_STATUS.ACTIVE ? COUPON_STATUS.INACTIVE : COUPON_STATUS.ACTIVE;
    try {
      await toggleCouponStatus(coupon._id, nextStatus);
    } catch (err) {
      showToast(err.message || 'Unable to update coupon status.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCoupon) return;
    try {
      await deleteCoupon(deletingCoupon._id);
      setDeletingCoupon(null);
    } catch (err) {
      showToast(err.message || 'Unable to delete coupon.', 'error');
      setDeletingCoupon(null);
    }
  };

  const handleInspectOrders = async (coupon) => {
    setOrdersModal({ coupon, orders: [], loading: true });
    try {
      const data = await fetchCouponOrders(coupon._id);
      setOrdersModal({ coupon: data.coupon || coupon, orders: data.orders || [], loading: false });
    } catch (err) {
      showToast(err.message || 'Failed to load orders for coupon.', 'error');
      setOrdersModal(null);
    }
  };

  const openOfferModal = (product) => {
    setOfferModalProduct(product);
    const hasExistingOffer = product.offer?.offerPrice !== null && product.offer?.offerPrice !== undefined;
    setOfferForm({
      isActive: hasExistingOffer ? Boolean(product.offer?.isActive) : true,
      offerPrice: hasExistingOffer
        ? String(product.offer.offerPrice)
        : String(Math.max(1, Math.round(Number(product.price) * 0.8))),
      label: product.offer?.label || 'Special Offer',
      startDate: product.offer?.startDate ? toLocalDateTimeInput(product.offer.startDate) : '',
      expiryDate: product.offer?.expiryDate ? toLocalDateTimeInput(product.offer.expiryDate) : '',
    });
    setOfferFormError('');
  };

  const handleSaveProductOffer = async (e) => {
    e.preventDefault();
    if (!offerModalProduct) return;
    setOfferFormError('');

    const parsedOffer = Number(offerForm.offerPrice);
    if (!Number.isFinite(parsedOffer) || parsedOffer <= 0) {
      setOfferFormError('Offer price must be greater than 0.');
      return;
    }
    if (parsedOffer >= Number(offerModalProduct.price)) {
      setOfferFormError(
        `Offer price must be strictly less than original price (${formatCurrency(offerModalProduct.price)}).`
      );
      return;
    }

    setSavingOffer(true);
    try {
      await updateProductOffer(offerModalProduct._id, {
        isActive: Boolean(offerForm.isActive),
        offerPrice: parsedOffer,
        label: offerForm.label.trim(),
        startDate: offerForm.startDate ? new Date(offerForm.startDate).toISOString() : null,
        expiryDate: offerForm.expiryDate ? new Date(offerForm.expiryDate).toISOString() : null,
      });
      setOfferModalProduct(null);
    } catch (err) {
      setOfferFormError(err.message || 'Failed to update product offer.');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleDisableProductOffer = async (product) => {
    try {
      await updateProductOffer(product._id, {
        isActive: false,
        offerPrice: null,
        label: '',
        startDate: null,
        expiryDate: null,
      });
    } catch (err) {
      showToast(err.message || 'Failed to clear product offer.', 'error');
    }
  };

  const activeOffersCount = useMemo(
    () => products.filter((p) => evaluateProductOffer(p).hasActiveOffer).length,
    [products]
  );

  return (
    <div>
      {/* Reporting KPI Overview */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Total Coupons</span>
            <span className="kpi-card__icon"><TicketPercent size={17} /></span>
          </div>
          <div className="kpi-card__value">{couponSummary.totalCoupons}</div>
          <div className="kpi-card__sub">Configured promo codes</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Active Coupons</span>
            <span className="kpi-card__icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <CheckCircle2 size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{couponSummary.activeCoupons}</div>
          <div className="kpi-card__sub">{activeOffersCount} active product offer(s)</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Expired Coupons</span>
            <span className="kpi-card__icon" style={{ background: '#fee2e2', color: '#991b1b' }}>
              <Clock size={17} />
            </span>
          </div>
          <div className="kpi-card__value">{couponSummary.expiredCoupons}</div>
          <div className="kpi-card__sub">{couponSummary.inactiveCoupons} deactivated</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Total Coupon Usage</span>
            <span className="kpi-card__icon"><BadgePercent size={17} /></span>
          </div>
          <div className="kpi-card__value">{couponSummary.totalUsage}</div>
          <div className="kpi-card__sub">Confirmed customer redemptions</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Total Discount Given</span>
            <span className="kpi-card__icon"><IndianRupee size={17} /></span>
          </div>
          <div className="kpi-card__value">{formatCurrency(couponSummary.totalDiscountGiven)}</div>
          <div className="kpi-card__sub">Across active / completed orders</div>
        </div>
      </div>

      {/* Mode Switch + Search + Action Bar */}
      <div
        className="card"
        style={{
          padding: '1rem 1.15rem',
          marginBottom: '1.15rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.85rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <button
            type="button"
            className={`filter-pill ${activeTab === 'coupons' ? 'filter-pill--active' : ''}`}
            onClick={() => setActiveTab('coupons')}
          >
            <TicketPercent size={14} /> Coupon Codes ({coupons.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${activeTab === 'offers' ? 'filter-pill--active' : ''}`}
            onClick={() => setActiveTab('offers')}
          >
            <Sparkles size={14} /> Product Offers ({activeOffersCount} Active)
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          <div className="search-input-wrap" style={{ minWidth: 230 }}>
            <Search size={16} className="search-input-wrap__icon" />
            <input
              type="search"
              className="input-field search-input-wrap__input"
              placeholder={activeTab === 'coupons' ? 'Search code or title...' : 'Search dish for offer...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {activeTab === 'coupons' ? (
            <select
              className="select-field"
              style={{ width: 150 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter coupons by status"
            >
              <option value="ALL">All Status</option>
              <option value="ACTIVE">Active Only</option>
              <option value="INACTIVE">Inactive Only</option>
              <option value="EXPIRED">Expired Only</option>
            </select>
          ) : null}

          <button type="button" className="btn btn-outline btn-sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw size={14} /> {refreshing ? 'Syncing...' : 'Refresh'}
          </button>

          {activeTab === 'coupons' ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreateCouponModal}>
              <Plus size={15} /> Create Coupon
            </button>
          ) : null}
        </div>
      </div>

      {activeTab === 'coupons' ? (
        filteredCoupons.length === 0 ? (
          <EmptyState
            icon={TicketPercent}
            title="No coupon codes found"
            description="Create a percentage or fixed-amount coupon code like ALTHAF20 for dine-in customers."
            action={
              <button type="button" className="btn btn-primary" onClick={openCreateCouponModal}>
                <Plus size={15} /> Create Coupon Code
              </button>
            }
          />
        ) : (
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Coupon Code</th>
                    <th>Discount Details</th>
                    <th>Applicable To</th>
                    <th>Validity Dates</th>
                    <th>Usage &amp; Savings</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCoupons.map((c) => {
                    const isPct = c.discountType === DISCOUNT_TYPES.PERCENTAGE;
                    return (
                      <tr key={c._id}>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <strong style={{ fontSize: '0.98rem', color: 'var(--brand-navy)', letterSpacing: '0.03em' }}>
                              {c.code}
                            </strong>
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{c.name}</span>
                          </div>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--brand-navy)' }}>
                            {isPct ? `${c.discountValue}% OFF` : `${formatCurrency(c.discountValue)} OFF`}
                          </strong>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                            Min Cart: {c.minCartValue > 0 ? formatCurrency(c.minCartValue) : 'No min'}
                            {c.maxDiscountAmount > 0 ? ` • Cap: ${formatCurrency(c.maxDiscountAmount)}` : ''}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-silver">
                            {c.applicableScope === COUPON_SCOPE.SELECTED
                              ? `${(c.applicableProductIds || []).length} Selected Product(s)`
                              : 'All Products'}
                          </span>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                            {c.allowWithProductOffers !== false
                              ? 'Applies on offer price'
                              : 'Excludes offer items'}
                          </div>
                        </td>
                        <td style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          <div>Start: {formatOrderDateTime(c.startDate)}</div>
                          <div>Expiry: {formatOrderDateTime(c.expiryDate)}</div>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--brand-navy)' }}>
                            {c.usedCount}
                            {c.maxUsageLimit > 0 ? ` / ${c.maxUsageLimit}` : ' used'}
                          </strong>
                          <div style={{ fontSize: '0.75rem', color: 'var(--status-available-text)', fontWeight: 600 }}>
                            {formatCurrency(c.totalDiscountGiven)} saved
                            {c.perCustomerLimit > 0 ? ` • Max ${c.perCustomerLimit}/customer` : ''}
                          </div>
                        </td>
                        <td>
                          <CouponRuntimeBadge status={c.runtimeStatus} />
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleInspectOrders(c)}
                              title="Inspect orders that used this coupon"
                            >
                              <Eye size={14} /> Orders
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleToggleStatus(c)}
                              title={c.status === COUPON_STATUS.ACTIVE ? 'Deactivate coupon' : 'Activate coupon'}
                            >
                              {c.status === COUPON_STATUS.ACTIVE ? (
                                <ToggleRight size={15} color="#15803d" />
                              ) : (
                                <ToggleLeft size={15} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditCouponModal(c)}
                              aria-label={`Edit ${c.code}`}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => setDeletingCoupon(c)}
                              aria-label={`Delete ${c.code}`}
                            >
                              <Trash2 size={14} />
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
        )
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '0.9rem 1.15rem', borderBottom: '1px solid var(--border-default)', background: 'var(--brand-navy-tint)', fontSize: '0.85rem', color: 'var(--brand-navy)' }}>
            <strong>Product-Specific Promotional Prices:</strong> Set promotional offer prices without overwriting the product&apos;s permanent original price.
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Dish Name</th>
                  <th>Category</th>
                  <th>Original Price</th>
                  <th>Offer Price</th>
                  <th>Offer Window</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Offer Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredProductsForOffers.map((p) => {
                  const offerEval = evaluateProductOffer(p);
                  return (
                    <tr key={p._id}>
                      <td>
                        <strong>{p.productName}</strong>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{p.productId}</div>
                      </td>
                      <td>
                        <span className="badge badge-silver">{p.categoryId?.name || 'Menu'}</span>
                      </td>
                      <td>
                        <strong style={{ color: 'var(--brand-navy)' }}>{formatCurrency(offerEval.originalPrice)}</strong>
                      </td>
                      <td>
                        {offerEval.offerPrice ? (
                          <div>
                            <strong style={{ color: 'var(--status-available-text)' }}>
                              {formatCurrency(offerEval.offerPrice)}
                            </strong>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                              Saves {formatCurrency(offerEval.originalPrice - offerEval.offerPrice)}
                              {offerEval.offerLabel ? ` • ${offerEval.offerLabel}` : ''}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>— No Offer —</span>
                        )}
                      </td>
                      <td style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {p.offer?.startDate || p.offer?.expiryDate ? (
                          <>
                            <div>From: {p.offer?.startDate ? formatOrderDateTime(p.offer.startDate) : 'Immediate'}</div>
                            <div>Until: {p.offer?.expiryDate ? formatOrderDateTime(p.offer.expiryDate) : 'No expiry'}</div>
                          </>
                        ) : (
                          <span>Always when active</span>
                        )}
                      </td>
                      <td>
                        <CouponRuntimeBadge status={offerEval.offerStatus} />
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openOfferModal(p)}
                          >
                            <Tag size={13} /> {offerEval.offerPrice ? 'Edit Offer' : 'Set Offer'}
                          </button>
                          {p.offer?.isActive || p.offer?.offerPrice ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleDisableProductOffer(p)}
                            >
                              Clear
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Coupon Modal */}
      {couponModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="coupon-modal-title">
          <form className="modal-card" style={{ maxWidth: 680 }} onSubmit={handleSaveCoupon}>
            <div className="modal-header">
              <h3 id="coupon-modal-title" className="modal-title">
                {editingCoupon ? `Edit Coupon — ${editingCoupon.code}` : 'Create New Coupon Code'}
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setCouponModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              {couponFormError ? (
                <div className="form-error" role="alert" style={{ padding: '0.65rem 0.85rem', borderRadius: 8, background: 'var(--status-unavailable-bg)', fontWeight: 600 }}>
                  {couponFormError}
                </div>
              ) : null}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="cp-code" className="form-label">1. Coupon Code *</label>
                  <input
                    id="cp-code"
                    type="text"
                    className="input-field"
                    style={{ textTransform: 'uppercase' }}
                    value={couponForm.code}
                    onChange={(e) => setCouponForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    placeholder="e.g. ALTHAF20"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="cp-name" className="form-label">2. Coupon Name / Title *</label>
                  <input
                    id="cp-name"
                    type="text"
                    className="input-field"
                    value={couponForm.name}
                    onChange={(e) => setCouponForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Flat 20% Festive Offer"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cp-desc" className="form-label">Description (Optional)</label>
                <input
                  id="cp-desc"
                  type="text"
                  className="input-field"
                  value={couponForm.description}
                  onChange={(e) => setCouponForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Optional customer-facing note..."
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="cp-type" className="form-label">3. Discount Type *</label>
                  <select
                    id="cp-type"
                    className="select-field"
                    value={couponForm.discountType}
                    onChange={(e) => setCouponForm((p) => ({ ...p, discountType: e.target.value }))}
                  >
                    <option value={DISCOUNT_TYPES.PERCENTAGE}>Percentage Discount (%)</option>
                    <option value={DISCOUNT_TYPES.FIXED}>Fixed Amount Discount (₹)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="cp-value" className="form-label">4. Discount Value *</label>
                  <input
                    id="cp-value"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={couponForm.discountType === DISCOUNT_TYPES.PERCENTAGE ? '100' : undefined}
                    className="input-field"
                    value={couponForm.discountValue}
                    onChange={(e) => setCouponForm((p) => ({ ...p, discountValue: e.target.value }))}
                    required
                  />
                </div>

                <div>
                  <label htmlFor="cp-status" className="form-label">12. Status</label>
                  <select
                    id="cp-status"
                    className="select-field"
                    value={couponForm.status}
                    onChange={(e) => setCouponForm((p) => ({ ...p, status: e.target.value }))}
                  >
                    <option value={COUPON_STATUS.ACTIVE}>ACTIVE</option>
                    <option value={COUPON_STATUS.INACTIVE}>INACTIVE</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="cp-min" className="form-label">6. Minimum Cart Value (₹, 0 = none)</label>
                  <input
                    id="cp-min"
                    type="number"
                    min="0"
                    step="0.01"
                    className="input-field"
                    value={couponForm.minCartValue}
                    onChange={(e) => setCouponForm((p) => ({ ...p, minCartValue: e.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="cp-cap" className="form-label">7. Maximum Discount Cap (₹, 0 = no cap)</label>
                  <input
                    id="cp-cap"
                    type="number"
                    min="0"
                    step="0.01"
                    className="input-field"
                    value={couponForm.maxDiscountAmount}
                    onChange={(e) => setCouponForm((p) => ({ ...p, maxDiscountAmount: e.target.value }))}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="cp-start" className="form-label">8. Start Date &amp; Time *</label>
                  <input
                    id="cp-start"
                    type="datetime-local"
                    className="input-field"
                    value={couponForm.startDate}
                    onChange={(e) => setCouponForm((p) => ({ ...p, startDate: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="cp-expiry" className="form-label">9. Expiry Date &amp; Time *</label>
                  <input
                    id="cp-expiry"
                    type="datetime-local"
                    className="input-field"
                    value={couponForm.expiryDate}
                    onChange={(e) => setCouponForm((p) => ({ ...p, expiryDate: e.target.value }))}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="cp-max-use" className="form-label">10. Max Usage Limit (0 = unlimited)</label>
                  <input
                    id="cp-max-use"
                    type="number"
                    min="0"
                    className="input-field"
                    value={couponForm.maxUsageLimit}
                    onChange={(e) => setCouponForm((p) => ({ ...p, maxUsageLimit: e.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="cp-per-cust" className="form-label">11. Per-Customer Limit (0 = unlimited)</label>
                  <input
                    id="cp-per-cust"
                    type="number"
                    min="0"
                    className="input-field"
                    value={couponForm.perCustomerLimit}
                    onChange={(e) => setCouponForm((p) => ({ ...p, perCustomerLimit: e.target.value }))}
                  />
                </div>
              </div>

              <div>
                <span className="form-label">5. Applicable Products</span>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                  <button
                    type="button"
                    className={`filter-pill ${couponForm.applicableScope === COUPON_SCOPE.ALL ? 'filter-pill--active' : ''}`}
                    onClick={() => setCouponForm((p) => ({ ...p, applicableScope: COUPON_SCOPE.ALL }))}
                  >
                    All Products
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${couponForm.applicableScope === COUPON_SCOPE.SELECTED ? 'filter-pill--active' : ''}`}
                    onClick={() => setCouponForm((p) => ({ ...p, applicableScope: COUPON_SCOPE.SELECTED }))}
                  >
                    Selected Products ({couponForm.applicableProductIds.length})
                  </button>
                </div>

                {couponForm.applicableScope === COUPON_SCOPE.SELECTED ? (
                  <div style={{ border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)', padding: '0.65rem', background: 'var(--bg-primary)' }}>
                    <input
                      type="search"
                      className="input-field"
                      style={{ marginBottom: '0.5rem', padding: '0.4rem 0.65rem' }}
                      placeholder="Filter dishes to include..."
                      value={productPickSearch}
                      onChange={(e) => setProductPickSearch(e.target.value)}
                    />
                    <div style={{ maxHeight: 165, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '0.35rem' }}>
                      {filteredPickerProducts.map((p) => {
                        const checked = couponForm.applicableProductIds.includes(p._id);
                        return (
                          <label
                            key={p._id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.45rem',
                              fontSize: '0.82rem',
                              padding: '0.3rem 0.45rem',
                              borderRadius: 6,
                              background: checked ? 'var(--brand-navy-tint)' : '#FFFFFF',
                              border: '1px solid var(--border-default)',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleProductSelection(p._id)}
                            />
                            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p.productName}
                            </span>
                            <strong>{formatCurrency(p.price)}</strong>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', color: 'var(--brand-navy)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={couponForm.allowWithProductOffers}
                  onChange={(e) =>
                    setCouponForm((p) => ({ ...p, allowWithProductOffers: e.target.checked }))
                  }
                />
                <span>
                  Allow combining with Product Offer prices (calculates strictly on promotional selling price — uncheck to exclude offer-priced items)
                </span>
              </label>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setCouponModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingCoupon}>
                {savingCoupon ? 'Saving Coupon...' : editingCoupon ? 'Save Changes' : 'Create Coupon'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Configure Product Offer Modal */}
      {offerModalProduct ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="offer-modal-title">
          <form className="modal-card modal-card--sm" onSubmit={handleSaveProductOffer}>
            <div className="modal-header">
              <h3 id="offer-modal-title" className="modal-title">
                Product Offer — {offerModalProduct.productName}
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setOfferModalProduct(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {offerFormError ? (
                <div className="form-error" role="alert" style={{ padding: '0.6rem 0.8rem', borderRadius: 8, background: 'var(--status-unavailable-bg)', fontWeight: 600 }}>
                  {offerFormError}
                </div>
              ) : null}

              <div style={{ padding: '0.7rem 0.85rem', borderRadius: 'var(--radius-sm)', background: 'var(--bg-primary)', border: '1px solid var(--border-default)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Original Stored Price</span>
                <strong style={{ fontSize: '1.08rem', color: 'var(--brand-navy)' }}>
                  {formatCurrency(offerModalProduct.price)}
                </strong>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="of-price" className="form-label">Offer Price (₹) *</label>
                  <input
                    id="of-price"
                    type="number"
                    min="1"
                    step="0.01"
                    className="input-field"
                    value={offerForm.offerPrice}
                    onChange={(e) => setOfferForm((p) => ({ ...p, offerPrice: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="of-label" className="form-label">Offer Badge Label</label>
                  <input
                    id="of-label"
                    type="text"
                    className="input-field"
                    value={offerForm.label}
                    onChange={(e) => setOfferForm((p) => ({ ...p, label: e.target.value }))}
                    placeholder="Special Offer"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label htmlFor="of-start" className="form-label">Start Date (Optional)</label>
                  <input
                    id="of-start"
                    type="datetime-local"
                    className="input-field"
                    value={offerForm.startDate}
                    onChange={(e) => setOfferForm((p) => ({ ...p, startDate: e.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="of-expiry" className="form-label">Expiry Date (Optional)</label>
                  <input
                    id="of-expiry"
                    type="datetime-local"
                    className="input-field"
                    value={offerForm.expiryDate}
                    onChange={(e) => setOfferForm((p) => ({ ...p, expiryDate: e.target.value }))}
                  />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem', color: 'var(--brand-navy)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={offerForm.isActive}
                  onChange={(e) => setOfferForm((p) => ({ ...p, isActive: e.target.checked }))}
                />
                <strong>Offer Status: Active</strong>
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setOfferModalProduct(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingOffer}>
                {savingOffer ? 'Saving...' : 'Save Offer'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Inspect Orders Used By Coupon Modal */}
      {ordersModal ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="coupon-orders-title">
          <div className="modal-card" style={{ maxWidth: 860 }}>
            <div className="modal-header">
              <h3 id="coupon-orders-title" className="modal-title">
                Orders Using Coupon: {ordersModal.coupon?.code}
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setOrdersModal(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {ordersModal.loading ? (
                <div style={{ padding: '1rem', color: 'var(--text-secondary)' }}>Loading coupon orders...</div>
              ) : ordersModal.orders.length === 0 ? (
                <div style={{ padding: '1rem', color: 'var(--text-secondary)' }}>
                  No customer orders have redeemed <strong>{ordersModal.coupon?.code}</strong> yet.
                </div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Customer</th>
                        <th>Table</th>
                        <th>Subtotal</th>
                        <th>Coupon Discount</th>
                        <th>Final Paid/Bill</th>
                        <th>Payment</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ordersModal.orders.map((ord) => (
                        <tr key={ord._id}>
                          <td><strong>{ord.orderCode}</strong></td>
                          <td>
                            <strong>{ord.customerName || 'Guest'}</strong>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{ord.customerMobile}</div>
                          </td>
                          <td>
                            <span className="badge badge-navy">{formatTableNoBadge(ord.tableNumber, ord.orderType)}</span>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                              {formatOrderType(ord.orderType)}
                            </div>
                          </td>
                          <td>{formatCurrency(ord.subtotalAmount)}</td>
                          <td style={{ color: 'var(--status-available-text)', fontWeight: 700 }}>
                            −{formatCurrency(ord.couponDiscountAmount)}
                          </td>
                          <td><strong>{formatCurrency(ord.totalAmount)}</strong></td>
                          <td>
                            <span style={{ fontSize: '0.76rem', fontWeight: 700, marginRight: 4 }}>{ord.paymentMethod}</span>
                            <PaymentStatusBadge status={ord.paymentStatus} />
                          </td>
                          <td><OrderStatusBadge status={ord.orderStatus} paymentStatus={ord.paymentStatus} /></td>
                          <td style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{formatOrderDateTime(ord.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={() => setOrdersModal(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deletingCoupon)}
        title={`Delete Coupon ${deletingCoupon?.code}?`}
        message={
          deletingCoupon?.usedCount > 0
            ? `This archived coupon was used ${deletingCoupon.usedCount} time(s). Deleting removes the coupon configuration while keeping historical order totals intact.`
            : `Permanently delete unused coupon ${deletingCoupon?.code}?`
        }
        confirmLabel="Delete Coupon"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingCoupon(null)}
      />
    </div>
  );
}
