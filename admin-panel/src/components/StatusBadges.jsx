import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { normalizeOrderStatus, ORDER_STATUS } from '../../../../shared/constants/orderStatus.js';

export function AvailabilityBadge({ availability }) {
  if (availability === AVAILABILITY.OUT_OF_STOCK) {
    return (
      <span className="badge badge-unavailable">
        <XCircle size={12} /> Out of Stock
      </span>
    );
  }
  if (availability === AVAILABILITY.UNAVAILABLE) {
    return (
      <span className="badge badge-unavailable">
        <XCircle size={12} /> Unavailable
      </span>
    );
  }
  if (availability === AVAILABILITY.LIMITED) {
    return (
      <span className="badge badge-limited">
        <AlertTriangle size={12} /> Limited Stock
      </span>
    );
  }
  return (
    <span className="badge badge-available">
      <CheckCircle2 size={12} /> Available
    </span>
  );
}

export function DietIndicator({ isVeg = false }) {
  return (
    <span
      className={`diet-dot ${isVeg ? 'diet-dot--veg' : 'diet-dot--nonveg'}`}
      title={isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
    />
  );
}

export function OrderStatusBadge({ status, paymentStatus }) {
  const normalized = normalizeOrderStatus(status, paymentStatus);

  if (normalized === ORDER_STATUS.NEW) {
    return <span className="badge badge-limited">NEW</span>;
  }
  if (normalized === ORDER_STATUS.PENDING) {
    return <span className="badge badge-unavailable">PENDING</span>;
  }
  if (normalized === ORDER_STATUS.ACCEPTED) {
    return <span className="badge badge-silver">ACCEPTED</span>;
  }
  if (normalized === ORDER_STATUS.PREPARING) {
    return <span className="badge badge-limited">PREPARING</span>;
  }
  if (normalized === ORDER_STATUS.READY) {
    return <span className="badge badge-available">READY</span>;
  }
  if (normalized === ORDER_STATUS.SERVED || normalized === ORDER_STATUS.COMPLETED) {
    return <span className="badge badge-available">COMPLETED</span>;
  }
  if (normalized === ORDER_STATUS.REJECTED) {
    return <span className="badge badge-unavailable">REJECTED</span>;
  }
  if (normalized === ORDER_STATUS.CANCELLED) {
    return <span className="badge badge-unavailable">CANCELLED</span>;
  }
  return null;
}

export function PaymentStatusBadge({ status }) {
  const isPaid = status === 'PAID';
  return (
    <span className={`badge ${isPaid ? 'badge-available' : 'badge-unavailable'}`}>
      {isPaid ? 'PAID' : 'NOT PAID'}
    </span>
  );
}
