import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Globe,
  Minus,
  Phone,
  Plus,
  ShoppingBag,
  Trash2,
  User,
  Utensils,
} from 'lucide-react';
import {
  formatCurrency,
  formatTableNoBadge,
  ORDER_SOURCE,
  resolveImageUrl,
} from '@shared/utils/formatters.js';
import {
  normalizeIndianMobile,
  validateCustomerName,
} from '@shared/utils/phoneValidation.js';
import { API_BASE_URL } from '../api/client';
import CouponSection from '../components/CouponSection';
import CustomerLayout from '../components/CustomerLayout';
import { AvailabilityBadge } from '../components/ProductCard';
import { useOrdering } from '../context/OrderingContext';

export default function CartPage() {
  const navigate = useNavigate();
  const {
    activeTable,
    lockedTable,
    optionalTable,
    setOptionalTable,
    publicTables,
    cartItems,
    pricing,
    compiledNote,
    getItemPreference,
    updateCartQuantity,
    removeFromCart,
    applyCoupon,
    removeCoupon,
    placeOrder,
    showToast,
  } = useOrdering();

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerNote, setCustomerNote] = useState(() => compiledNote || '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const submitGuardRef = useRef(false);

  const nameValidation = useMemo(
    () => validateCustomerName(customerName, { allowEmpty: true, minLength: 1 }),
    [customerName]
  );
  const mobileValidation = useMemo(
    () => normalizeIndianMobile(customerMobile, { allowEmpty: true }),
    [customerMobile]
  );

  const hasUnavailable = cartItems.some((i) => i.isUnavailable);
  const targetTable = lockedTable || optionalTable || null;

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    setErrorMsg('');

    if (hasUnavailable) {
      setErrorMsg('Please remove unavailable items before placing your order.');
      return;
    }
    if (!nameValidation.valid) {
      setErrorMsg(nameValidation.error);
      return;
    }
    if (!mobileValidation.valid) {
      setErrorMsg(mobileValidation.error);
      return;
    }

    // Synchronous duplicate-click guard before React disables button
    if (submitGuardRef.current || submitting) return;
    submitGuardRef.current = true;
    setSubmitting(true);

    try {
      const order = await placeOrder({
        tableNumber: targetTable,
        customerName: nameValidation.name,
        customerMobile: mobileValidation.normalized,
        customerNote,
        couponCode: pricing.appliedCoupon?.code || '',
      });
      showToast(`Order ${order.orderCode} placed!`, 'success');
      navigate(`/order-success?orderId=${encodeURIComponent(order.orderCode)}`, {
        replace: true,
        state: { order },
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to place your order right now.');
    } finally {
      submitGuardRef.current = false;
      setSubmitting(false);
    }
  };

  if (submitting && cartItems.length === 0) {
    return (
      <CustomerLayout activeTable={activeTable} cartCount={0} showCartLink={false}>
        <div className="container" style={{ padding: '3rem 1rem', textAlign: 'center' }}>
          <div className="card" style={{ padding: '2rem', maxWidth: 460, margin: '0 auto' }}>
            Confirming your order...
          </div>
        </div>
      </CustomerLayout>
    );
  }

  return (
    <CustomerLayout activeTable={activeTable} cartCount={pricing.totalItems} showCartLink={false}>
      <div className="container cart-page-wrap">
        <div className="cart-page-head">
          <div>
            <h1 className="cart-page-head__title">Review &amp; Place Order</h1>
            <p className="cart-page-head__sub">
              Confirm your dishes and submit your order directly to our kitchen.
            </p>
          </div>
          <Link to="/" className="btn btn-outline btn-sm">
            <ArrowLeft size={15} /> Add More Items
          </Link>
        </div>

        {cartItems.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state__icon">
              <ShoppingBag size={26} />
            </div>
            <h2 className="empty-state__title">Your cart is empty</h2>
            <p className="empty-state__desc">
              Explore our menu and add dishes to place your dining order.
            </p>
            <Link to="/" className="btn btn-primary">
              Browse Menu
            </Link>
          </div>
        ) : (
          <form onSubmit={handlePlaceOrder} className="two-col-layout" noValidate>
            {/* LEFT: CART ITEMS LIST */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {hasUnavailable ? (
                <div className="cart-alert-banner" role="alert">
                  <AlertTriangle size={18} /> An item in your cart is currently unavailable. Please remove it to place your order.
                </div>
              ) : null}

              {cartItems.map((item) => {
                const pref = getItemPreference(item.productMongoId);
                return (
                  <div key={item.productMongoId} className="card cart-row">
                    <img
                      src={resolveImageUrl(item.imageUrl, API_BASE_URL)}
                      alt={item.productName}
                      className="cart-row__img"
                      loading="lazy"
                    />
                    <div className="cart-row__info">
                      <strong className="cart-row__title">{item.productName}</strong>
                      <div className="cart-row__meta">
                        {item.hasActiveOffer ? (
                          <>
                            <s>{formatCurrency(item.originalPrice)}</s>
                            <span>→</span>
                            <strong style={{ color: 'var(--status-available-text)' }}>
                              {formatCurrency(item.price)}
                            </strong>
                          </>
                        ) : (
                          <span>{formatCurrency(item.price)}</span>
                        )}
                        {item.categoryName ? <span> • {item.categoryName}</span> : null}
                      </div>
                      {pref ? (
                        <div className="cart-row__pref">
                          Preference: {[pref.spiceLevel, pref.note].filter(Boolean).join(' • ')}
                        </div>
                      ) : null}
                      {item.isUnavailable ? (
                        <div style={{ marginTop: 4 }}>
                          <AvailabilityBadge availability={item.availability} />
                        </div>
                      ) : null}
                    </div>

                    <div className="cart-row__actions">
                      <div className="qty-stepper">
                        <button
                          type="button"
                          className="qty-stepper__btn"
                          onClick={() => updateCartQuantity(item.productMongoId, -1)}
                          aria-label={`Decrease ${item.productName}`}
                        >
                          <Minus size={14} />
                        </button>
                        <span className="qty-stepper__val">{item.quantity}</span>
                        <button
                          type="button"
                          className="qty-stepper__btn"
                          disabled={item.isUnavailable}
                          onClick={() => updateCartQuantity(item.productMongoId, 1)}
                          aria-label={`Increase ${item.productName}`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <strong className="cart-row__line-total">
                        {formatCurrency(item.subtotal)}
                      </strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm cart-row__del-btn"
                        onClick={() => removeFromCart(item.productMongoId)}
                        aria-label={`Remove ${item.productName}`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* OPTIONAL CUSTOMER DETAILS ON SAME FINAL SCREEN */}
              <div className="card checkout-details-card">
                <div className="checkout-details-card__head">
                  <h2 className="checkout-details-card__title">
                    Customer Details <span className="optional-chip">Optional</span>
                  </h2>
                  <p className="checkout-details-card__sub">
                    You may leave both fields blank and place your order immediately.
                  </p>
                </div>

                {!lockedTable && publicTables.length > 0 ? (
                  <div style={{ marginBottom: '0.85rem' }}>
                    <label htmlFor="cart-table-select" className="form-label">
                      Dining Table <span className="optional-chip">Optional</span>
                    </label>
                    <select
                      id="cart-table-select"
                      className="select-field"
                      value={optionalTable ? String(optionalTable) : ''}
                      onChange={(e) =>
                        setOptionalTable(e.target.value ? Number(e.target.value) : null)
                      }
                    >
                      <option value="">Online Dining Order (No specific table)</option>
                      {publicTables.map((t) => (
                        <option key={t.tableNumber} value={String(t.tableNumber)}>
                          Table {String(t.tableNumber).padStart(2, '0')}
                          {t.tableName ? ` — ${t.tableName}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="checkout-optional-grid">
                  <div>
                    <label htmlFor="ck-customer-name" className="form-label">
                      Your Name (Optional)
                    </label>
                    <div style={{ position: 'relative' }}>
                      <User
                        size={16}
                        style={{
                          position: 'absolute',
                          left: '0.85rem',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-secondary)',
                        }}
                        aria-hidden="true"
                      />
                      <input
                        id="ck-customer-name"
                        type="text"
                        className="input-field"
                        style={{ paddingLeft: '2.4rem' }}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Optional name"
                        autoComplete="name"
                        aria-invalid={attemptedSubmit && !nameValidation.valid}
                      />
                    </div>
                    {attemptedSubmit && !nameValidation.valid ? (
                      <div className="form-error" role="alert">
                        {nameValidation.error}
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <label htmlFor="ck-customer-mobile" className="form-label">
                      Mobile Number (Optional)
                    </label>
                    <div className="mobile-input-group">
                      <span className="mobile-input-group__prefix">
                        <Phone size={13} aria-hidden="true" /> +91
                      </span>
                      <input
                        id="ck-customer-mobile"
                        type="tel"
                        inputMode="tel"
                        className="input-field mobile-input-group__input"
                        value={customerMobile}
                        onChange={(e) => setCustomerMobile(e.target.value)}
                        placeholder="Optional 10-digit mobile"
                        autoComplete="tel"
                        aria-invalid={attemptedSubmit && !mobileValidation.valid}
                      />
                    </div>
                    {attemptedSubmit && !mobileValidation.valid ? (
                      <div className="form-error" role="alert">
                        {mobileValidation.error}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div style={{ marginTop: '0.85rem' }}>
                  <label htmlFor="ck-note" className="form-label">
                    Kitchen Note / Special Instructions (Optional)
                  </label>
                  <textarea
                    id="ck-note"
                    rows={2}
                    className="textarea-field"
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Spice preference, allergies, or preparation notes..."
                  />
                </div>
              </div>
            </div>

            {/* RIGHT: ORDER SUMMARY & FINAL PLACE ORDER BUTTON */}
            <aside className="card cart-summary-card">
              <h2 className="cart-summary-card__title">Order Summary</h2>

              <div className="summary-line">
                <span>Order Source</span>
                <span className="badge badge-navy">
                  {targetTable ? <Utensils size={11} /> : <Globe size={11} />}
                  {targetTable
                    ? formatTableNoBadge(targetTable, 'DINING', ORDER_SOURCE.CUSTOMER_ONLINE)
                    : 'ONLINE ORDER'}
                </span>
              </div>

              {pricing.productOfferDiscountAmount > 0 ? (
                <>
                  <div className="summary-line">
                    <span>Original Price ({pricing.totalItems})</span>
                    <span>{formatCurrency(pricing.originalSubtotalAmount)}</span>
                  </div>
                  <div className="summary-line" style={{ color: 'var(--status-available-text)', fontWeight: 600 }}>
                    <span>Offer Savings</span>
                    <span>−{formatCurrency(pricing.productOfferDiscountAmount)}</span>
                  </div>
                </>
              ) : null}

              <div className="summary-line">
                <span>Items Subtotal ({pricing.totalItems})</span>
                <span>{formatCurrency(pricing.subtotalAmount)}</span>
              </div>

              <CouponSection
                appliedCoupon={pricing.appliedCoupon}
                couponDiscountAmount={pricing.couponDiscountAmount}
                couponError={pricing.couponError}
                validating={pricing.couponValidating}
                onApply={(code) =>
                  applyCoupon(code, mobileValidation.valid ? mobileValidation.normalized : '')
                }
                onRemove={() => removeCoupon()}
              />

              {pricing.couponDiscountAmount > 0 ? (
                <div className="summary-line" style={{ color: 'var(--status-available-text)', fontWeight: 600 }}>
                  <span>Coupon ({pricing.appliedCoupon?.code})</span>
                  <span>−{formatCurrency(pricing.couponDiscountAmount)}</span>
                </div>
              ) : null}

              <div className="summary-line summary-line--total">
                <span>Order Total</span>
                <span>{formatCurrency(pricing.totalAmount)}</span>
              </div>

              {errorMsg ? (
                <div role="alert" className="cart-alert-banner" style={{ marginTop: '0.75rem' }}>
                  <AlertCircle size={16} /> {errorMsg}
                </div>
              ) : null}

              <button
                type="submit"
                className="btn btn-primary btn-lg cart-place-btn"
                disabled={submitting || hasUnavailable}
              >
                <CheckCircle2 size={18} />
                {submitting ? 'Placing Order...' : 'Place Order'}
              </button>
            </aside>
          </form>
        )}
      </div>
    </CustomerLayout>
  );
}
