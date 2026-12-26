import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Tag, X } from 'lucide-react';
import { formatCurrency } from '@shared/utils/formatters.js';

export default function CouponSection({
  appliedCoupon = null,
  couponDiscountAmount = 0,
  couponError = '',
  validating = false,
  onApply,
  onRemove,
}) {
  const [codeInput, setCodeInput] = useState('');
  const [localError, setLocalError] = useState('');

  const displayError = localError || couponError;

  const handleApplyClick = async () => {
    const trimmed = codeInput.trim().toUpperCase();
    if (!trimmed) {
      setLocalError('Please enter a coupon code.');
      return;
    }
    setLocalError('');
    try {
      await onApply(trimmed);
      setCodeInput('');
    } catch (err) {
      setLocalError(err?.message || 'Unable to apply coupon.');
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleApplyClick();
    }
  };

  return (
    <div className="coupon-box">
      <div className="coupon-box__label">
        <Tag size={13} aria-hidden="true" /> Promo / Coupon Code (Optional)
      </div>

      {appliedCoupon ? (
        <div className="coupon-box__applied">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: '0.86rem' }}>
              <CheckCircle2 size={15} />
              <span>{appliedCoupon.code}</span>
            </div>
            <div style={{ fontSize: '0.76rem', opacity: 0.92 }}>
              {appliedCoupon.name} • Saved {formatCurrency(couponDiscountAmount)}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm coupon-box__remove-btn"
            onClick={() => {
              setLocalError('');
              onRemove();
            }}
          >
            <X size={13} /> Remove
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '0.45rem' }}>
          <input
            type="text"
            className="input-field coupon-box__input"
            placeholder="Enter Coupon Code"
            aria-label="Enter Coupon Code"
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value.toUpperCase());
              if (localError) setLocalError('');
            }}
            onKeyDown={handleKeyDown}
            disabled={validating}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={validating}
            onClick={handleApplyClick}
          >
            {validating ? 'Checking...' : 'Apply'}
          </button>
        </div>
      )}

      {displayError ? (
        <div role="alert" className="coupon-box__error">
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span>{displayError}</span>
        </div>
      ) : null}
    </div>
  );
}
