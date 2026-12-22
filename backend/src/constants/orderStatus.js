export const ORDER_STATUS = {
  NEW: 'NEW',
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  PREPARING: 'PREPARING',
  READY: 'READY',
  SERVED: 'SERVED',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
};

export const CHEF_VISIBLE_STATUSES = [
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY,
];

export const NORMAL_ORDER_STATUSES = [
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY,
  ORDER_STATUS.SERVED,
  ORDER_STATUS.COMPLETED,
];

export const ORDER_STATUS_LIST = [
  ORDER_STATUS.NEW,
  ORDER_STATUS.PENDING,
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY,
  ORDER_STATUS.SERVED,
  ORDER_STATUS.COMPLETED,
  ORDER_STATUS.REJECTED,
  ORDER_STATUS.CANCELLED,
];

export const ORDER_PROGRESS_STEPS = [
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY,
  ORDER_STATUS.SERVED,
];

export const ITEM_STATUS = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  PREPARING: 'PREPARING',
  READY: 'READY',
  SERVED: 'SERVED',
  CANCELLED: 'CANCELLED',
};

export const ITEM_STATUS_LIST = Object.values(ITEM_STATUS);

export const ITEM_STATUS_LABELS = {
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

export const NOTIFICATION_TYPES = {
  FOOD_SERVING_DELAY: 'FOOD_SERVING_DELAY',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  TABLE_RELEASED_PENDING_PAYMENT: 'TABLE_RELEASED_PENDING_PAYMENT',
};

export function deriveOrderItemStatus(item, parentOrderStatus = '') {
  const normParent = normalizeOrderStatus(parentOrderStatus);
  if (normParent === ORDER_STATUS.CANCELLED || normParent === ORDER_STATUS.REJECTED) {
    return ITEM_STATUS.CANCELLED;
  }
  if (item?.itemStatus && ITEM_STATUS_LIST.includes(item.itemStatus)) {
    return item.itemStatus;
  }
  if (normParent === ORDER_STATUS.SERVED || normParent === ORDER_STATUS.COMPLETED) {
    return ITEM_STATUS.SERVED;
  }
  if (normParent === ORDER_STATUS.READY) return ITEM_STATUS.READY;
  if (normParent === ORDER_STATUS.PREPARING) return ITEM_STATUS.PREPARING;
  if (normParent === ORDER_STATUS.ACCEPTED) return ITEM_STATUS.CONFIRMED;
  return ITEM_STATUS.PENDING;
}

export function deriveParentOrderStatusFromItems(items = [], currentOrderStatus = ORDER_STATUS.ACCEPTED) {
  const normCurrent = normalizeOrderStatus(currentOrderStatus);
  if (
    normCurrent === ORDER_STATUS.CANCELLED ||
    normCurrent === ORDER_STATUS.REJECTED ||
    normCurrent === ORDER_STATUS.NEW ||
    normCurrent === ORDER_STATUS.PENDING
  ) {
    return normCurrent;
  }
  const activeItems = (items || []).filter(
    (it) => deriveOrderItemStatus(it, normCurrent) !== ITEM_STATUS.CANCELLED
  );
  if (activeItems.length === 0) return normCurrent;

  const statuses = activeItems.map((it) => deriveOrderItemStatus(it, normCurrent));
  if (statuses.every((s) => s === ITEM_STATUS.SERVED)) {
    return ORDER_STATUS.SERVED;
  }
  const hasReady = statuses.includes(ITEM_STATUS.READY);
  const hasUnstarted = statuses.includes(ITEM_STATUS.PENDING) || statuses.includes(ITEM_STATUS.CONFIRMED);
  const hasPreparing = statuses.includes(ITEM_STATUS.PREPARING);
  if (hasReady && !hasUnstarted && !hasPreparing) {
    return ORDER_STATUS.READY;
  }
  if (hasPreparing || hasReady || statuses.includes(ITEM_STATUS.SERVED)) {
    return ORDER_STATUS.PREPARING;
  }
  return ORDER_STATUS.ACCEPTED;
}

export const ORDER_STATUS_LABELS = {
  NEW: 'New Order',
  PENDING: 'Payment Pending',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

export function normalizeOrderStatus(status) {
  if (status === ORDER_STATUS.CANCELLED) return ORDER_STATUS.CANCELLED;
  if (status === ORDER_STATUS.REJECTED) return ORDER_STATUS.REJECTED;
  if (status === ORDER_STATUS.COMPLETED) return ORDER_STATUS.SERVED;
  if (status === ORDER_STATUS.SERVED) return ORDER_STATUS.SERVED;
  if (status === ORDER_STATUS.READY) return ORDER_STATUS.READY;
  if (status === ORDER_STATUS.PREPARING) return ORDER_STATUS.PREPARING;
  if (status === ORDER_STATUS.ACCEPTED) return ORDER_STATUS.ACCEPTED;
  if (status === ORDER_STATUS.NEW) return ORDER_STATUS.NEW;
  if (status === ORDER_STATUS.PENDING) return ORDER_STATUS.PENDING;
  return ORDER_STATUS.PENDING;
}

export function isKitchenVisibleStatus(status) {
  return CHEF_VISIBLE_STATUSES.includes(status);
}

export function toCustomerDisplayStatus(status) {
  if (status === ORDER_STATUS.CANCELLED || status === ORDER_STATUS.REJECTED) {
    return ORDER_STATUS.CANCELLED;
  }
  if (status === ORDER_STATUS.SERVED || status === ORDER_STATUS.COMPLETED) {
    return ORDER_STATUS.SERVED;
  }
  if (CHEF_VISIBLE_STATUSES.includes(status)) {
    return ORDER_STATUS.ACCEPTED;
  }
  return ORDER_STATUS.PENDING;
}
