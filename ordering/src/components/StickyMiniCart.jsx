import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { formatCurrency } from '@shared/utils/formatters.js';

export default function StickyMiniCart({ itemCount, totalAmount, to = '/cart' }) {
  if (!itemCount || itemCount <= 0) return null;
  return (
    <div className="sticky-mini-cart" role="region" aria-label="Cart summary">
      <Link to={to} className="sticky-mini-cart__bar" style={{ textDecoration: 'none' }}>
        <div>
          <div className="sticky-mini-cart__meta">
            {itemCount} {itemCount === 1 ? 'Item' : 'Items'} Added
          </div>
          <div className="sticky-mini-cart__total">{formatCurrency(totalAmount)}</div>
        </div>
        <span className="btn btn-secondary btn-sm">
          <ShoppingBag size={16} /> Review Order <ArrowRight size={15} />
        </span>
      </Link>
    </div>
  );
}
