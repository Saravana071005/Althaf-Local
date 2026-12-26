import React from 'react';
import { Link } from 'react-router-dom';
import { Globe, ShoppingBag, Utensils } from 'lucide-react';
import { formatTableNoBadge, ORDER_SOURCE } from '@shared/utils/formatters.js';
import BrandLogo from './BrandLogo';

export default function CustomerLayout({
  activeTable = null,
  cartCount = 0,
  showCartLink = true,
  showSessionBadge = true,
  brandSubtitle = 'Online Dining Order',
  children,
}) {
  const hasTable = Number.isInteger(Number(activeTable)) && Number(activeTable) >= 1;
  const sessionLabel = hasTable
    ? formatTableNoBadge(activeTable, 'DINING', ORDER_SOURCE.CUSTOMER_ONLINE)
    : 'ONLINE ORDER';

  return (
    <div className="customer-shell">
      <header className="customer-header">
        <div className="container customer-header__inner">
          <Link to="/" aria-label="ALTHAF FOOD COURT Home" className="customer-header__logo-link">
            <BrandLogo size="sm" subtitle={brandSubtitle} />
          </Link>

          <div className="customer-header__right">
            {showSessionBadge ? (
              <div
                className={`table-lock-pill ${hasTable ? '' : 'table-lock-pill--online'}`}
                aria-label={`Order mode ${sessionLabel}`}
              >
                {hasTable ? <Utensils size={13} aria-hidden="true" /> : <Globe size={13} aria-hidden="true" />}
                <span>{sessionLabel}</span>
              </div>
            ) : null}

            {showCartLink ? (
              <Link to="/cart" className="header-cart-btn" aria-label="Open Cart">
                <ShoppingBag size={18} />
                {cartCount > 0 ? <span className="header-cart-btn__badge">{cartCount}</span> : null}
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <main className="customer-main">{children}</main>
    </div>
  );
}
