import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, QrCode, UtensilsCrossed } from 'lucide-react';

export default function MobileBottomNav() {
  const location = useLocation();

  const isScanActive =
    location.pathname.startsWith('/scan') || location.pathname.startsWith('/tables');
  const isOrderActive =
    location.pathname.startsWith('/order') || location.pathname.startsWith('/table/');

  return (
    <nav className="waiter-bottom-nav" aria-label="Mobile Waiter Navigation" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
      <NavLink
        to="/home"
        className={({ isActive }) => `waiter-bottom-nav__item ${isActive ? 'is-active' : ''}`}
      >
        <Home size={20} />
        <span className="waiter-bottom-nav__label">Home</span>
      </NavLink>

      <NavLink
        to="/scan"
        className={() => `waiter-bottom-nav__item ${isScanActive ? 'is-active' : ''}`}
      >
        <QrCode size={20} />
        <span className="waiter-bottom-nav__label">Scan QR</span>
      </NavLink>

      <NavLink
        to="/order"
        aria-label="New Order"
        className={() => `waiter-bottom-nav__item ${isOrderActive ? 'is-active' : ''}`}
      >
        <UtensilsCrossed size={20} />
        <span className="waiter-bottom-nav__label">Order</span>
      </NavLink>
    </nav>
  );
}
