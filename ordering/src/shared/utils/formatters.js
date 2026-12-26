const INR_FORMATTER_INT = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const INR_FORMATTER_DEC = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const TIME_FORMATTER_IN = new Intl.DateTimeFormat('en-IN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const DATE_FORMATTER_IN = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const DATETIME_FORMATTER_IN = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

export function formatCurrency(amount) {
  const numeric = Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100;
  const hasFraction = Math.abs(numeric - Math.round(numeric)) > 1e-6;
  return (hasFraction ? INR_FORMATTER_DEC : INR_FORMATTER_INT).format(numeric);
}

export const ORDER_SOURCE = Object.freeze({
  DINING: 'DINING',
  TAKEAWAY: 'TAKEAWAY',
  CUSTOMER_ONLINE: 'CUSTOMER_ONLINE',
});

export function resolveOrderSource(order) {
  if (!order || typeof order !== 'object') return ORDER_SOURCE.DINING;
  const rawSource = String(order.orderSource || '').toUpperCase();
  const rawType = String(order.orderType || '').toUpperCase();
  const submittedRole = String(order.submittedByRole || '').toUpperCase();
  if (
    submittedRole === 'CUSTOMER' ||
    rawSource === ORDER_SOURCE.CUSTOMER_ONLINE ||
    rawType === 'ONLINE' ||
    rawType === ORDER_SOURCE.CUSTOMER_ONLINE
  ) {
    return ORDER_SOURCE.CUSTOMER_ONLINE;
  }
  if (rawType === ORDER_SOURCE.TAKEAWAY || rawSource === ORDER_SOURCE.TAKEAWAY) {
    return ORDER_SOURCE.TAKEAWAY;
  }
  return ORDER_SOURCE.DINING;
}

export function formatOrderSourceLabel(order) {
  const source = resolveOrderSource(order);
  if (source === ORDER_SOURCE.CUSTOMER_ONLINE) return 'CUSTOMER ONLINE';
  if (source === ORDER_SOURCE.TAKEAWAY) return 'TAKEAWAY';
  return 'DINING';
}

export function formatOrderType(orderType = 'DINING') {
  const upper = String(orderType || '').toUpperCase();
  if (upper === 'CUSTOMER_ONLINE' || upper === 'ONLINE') return 'CUSTOMER ONLINE';
  if (upper === 'TAKEAWAY') return 'TAKEAWAY';
  return 'DINING';
}

export function formatTableLabel(tableNumber, orderType = 'DINING', orderSource = '') {
  if (orderType === 'TAKEAWAY') {
    return String(orderSource || '').toUpperCase() === ORDER_SOURCE.CUSTOMER_ONLINE
      ? 'Online Order'
      : 'Takeaway';
  }
  const n = Number(tableNumber);
  if (!Number.isInteger(n) || n < 1) {
    return String(orderSource || '').toUpperCase() === ORDER_SOURCE.CUSTOMER_ONLINE
      ? 'Online Order'
      : 'Dining';
  }
  return `Table ${String(n).padStart(2, '0')}`;
}

export function formatTableNoBadge(tableNumber, orderType = 'DINING', orderSource = '') {
  if (orderType === 'TAKEAWAY') {
    return String(orderSource || '').toUpperCase() === ORDER_SOURCE.CUSTOMER_ONLINE
      ? 'ONLINE'
      : 'TAKEAWAY';
  }
  const n = Number(tableNumber);
  if (!Number.isInteger(n) || n < 1) {
    return String(orderSource || '').toUpperCase() === ORDER_SOURCE.CUSTOMER_ONLINE
      ? 'ONLINE'
      : 'DINING';
  }
  return `TABLE NO: ${String(n).padStart(2, '0')}`;
}

export function formatOrderTime(isoString) {
  if (!isoString) return 'Just now';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Just now';
  return TIME_FORMATTER_IN.format(date);
}

export function formatOrderDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return DATE_FORMATTER_IN.format(date);
}

export function formatOrderDateTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return DATETIME_FORMATTER_IN.format(date);
}

export function formatRelativeTime(isoString) {
  if (!isoString) return 'Just now';
  const diffMs = Date.now() - new Date(isoString).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function resolveImageUrl(imageUrl, apiBaseUrl = '') {
  if (!imageUrl) return '';
  if (/^(https?:|data:|blob:)/i.test(imageUrl)) {
    return imageUrl;
  }
  const cleanBase = String(apiBaseUrl || '').replace(/\/+$/, '');
  const cleanPath = imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`;
  return cleanBase ? `${cleanBase}${cleanPath}` : cleanPath;
}
