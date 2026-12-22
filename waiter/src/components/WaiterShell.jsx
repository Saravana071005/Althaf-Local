import React from 'react';
import WaiterHeader from './WaiterHeader';
import MobileBottomNav from './MobileBottomNav';

export default function WaiterShell({ children, hasCartBar = false }) {
  return (
    <div className="waiter-shell">
      <WaiterHeader />
      <main className={`waiter-main ${hasCartBar ? 'waiter-main--with-cart-bar' : ''}`}>
        {children}
      </main>
      <MobileBottomNav />
    </div>
  );
}
