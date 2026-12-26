import React, { useState } from 'react';
import { Plus, Minus, Ban, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { AVAILABILITY, isOrderBlockedAvailability } from '@shared/constants/availability.js';
import { formatCurrency, resolveImageUrl } from '@shared/utils/formatters.js';
import { evaluateProductOffer } from '@shared/utils/pricing.js';
import { API_BASE_URL } from '../api/client';

const FALLBACK_DISH_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#eef2f8"/><circle cx="200" cy="145" r="64" fill="#c7d2e2"/><circle cx="200" cy="145" r="46" fill="#ffffff"/><text x="200" y="246" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#172947">ALTHAF FOOD COURT</text></svg>'
  );

export function AvailabilityBadge({ availability }) {
  if (availability === AVAILABILITY.OUT_OF_STOCK) {
    return (
      <span className="badge badge-unavailable">
        <XCircle size={11} /> Out of Stock
      </span>
    );
  }
  if (availability === AVAILABILITY.UNAVAILABLE) {
    return (
      <span className="badge badge-unavailable">
        <XCircle size={11} /> Unavailable
      </span>
    );
  }
  if (availability === AVAILABILITY.LIMITED) {
    return (
      <span className="badge badge-limited">
        <AlertTriangle size={11} /> Limited
      </span>
    );
  }
  return (
    <span className="badge badge-available">
      <CheckCircle2 size={11} /> Available
    </span>
  );
}

const ProductCard = React.memo(function ProductCard({
  product,
  quantityInCart = 0,
  priorityImage = false,
  onAdd,
  onIncrement,
  onDecrement,
  onInspect,
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isUnavailable = isOrderBlockedAvailability(product.availability);
  const isOutOfStockStatus = product.availability === AVAILABILITY.OUT_OF_STOCK;
  const offerEval = evaluateProductOffer(product);
  const imageSrc =
    !imgFailed && product.imageUrl
      ? resolveImageUrl(product.imageUrl, API_BASE_URL)
      : FALLBACK_DISH_SVG;

  return (
    <article className={`menu-card ${isUnavailable ? 'menu-card--unavailable' : ''}`}>
      <div
        className="menu-card__media"
        onClick={() => (onInspect ? onInspect(product) : undefined)}
      >
        <img
          src={imageSrc}
          alt={product.productName}
          loading={priorityImage ? 'eager' : 'lazy'}
          fetchPriority={priorityImage ? 'high' : 'auto'}
          decoding="async"
          onError={() => setImgFailed(true)}
          className="menu-card__image"
        />
        <div className="menu-card__media-top">
          <span
            className={`diet-dot ${product.isVeg ? 'diet-dot--veg' : 'diet-dot--nonveg'}`}
            title={product.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
          />
          <div className="menu-card__badges">
            {offerEval.hasActiveOffer ? (
              <span className="badge badge-navy" style={{ fontSize: '0.68rem' }}>
                {offerEval.offerLabel || `SAVE ${formatCurrency(offerEval.offerSavings)}`}
              </span>
            ) : null}
            <AvailabilityBadge availability={product.availability} />
          </div>
        </div>
        {isUnavailable ? (
          <div className="menu-card__soldout-overlay">
            <span>{isOutOfStockStatus ? 'Out of Stock' : 'Currently Unavailable'}</span>
          </div>
        ) : null}
      </div>

      <div className="menu-card__body">
        <div className="menu-card__meta-cat">{product.categoryId?.name || 'Special'}</div>
        <h3
          className="menu-card__title"
          title={product.productName}
          onClick={() => (onInspect ? onInspect(product) : undefined)}
        >
          {product.productName}
        </h3>
        {product.description ? (
          <p className="menu-card__desc">{product.description}</p>
        ) : null}

        <div className="menu-card__footer">
          <div className="menu-card__price">
            {offerEval.hasActiveOffer ? (
              <div className="menu-card__price-offer">
                <span>{formatCurrency(offerEval.effectivePrice)}</span>
                <s>{formatCurrency(offerEval.originalPrice)}</s>
              </div>
            ) : (
              formatCurrency(offerEval.originalPrice)
            )}
          </div>

          {isUnavailable ? (
            <button type="button" className="btn btn-outline btn-sm menu-card__btn" disabled>
              <Ban size={13} /> {isOutOfStockStatus ? 'Sold Out' : 'Unavailable'}
            </button>
          ) : quantityInCart > 0 ? (
            <div className="qty-stepper" aria-label={`Quantity of ${product.productName}`}>
              <button
                type="button"
                className="qty-stepper__btn"
                onClick={() => onDecrement(product._id)}
                aria-label={`Decrease ${product.productName}`}
              >
                <Minus size={14} />
              </button>
              <span className="qty-stepper__val">{quantityInCart}</span>
              <button
                type="button"
                className="qty-stepper__btn"
                onClick={() => onIncrement(product._id)}
                aria-label={`Increase ${product.productName}`}
              >
                <Plus size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm menu-card__btn"
              onClick={() => onAdd(product)}
            >
              <Plus size={14} /> Add
            </button>
          )}
        </div>
      </div>
    </article>
  );
});

export default ProductCard;
