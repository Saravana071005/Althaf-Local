import mongoose from 'mongoose';
import {
  deriveOrderItemStatus,
  ITEM_STATUS,
  NOTIFICATION_TYPES,
  ORDER_STATUS,
} from '../constants/orderStatus.js';
import { PAYMENT_STATUS } from '../constants/payment.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { Notification } from '../models/Notification.js';
import { Order } from '../models/Order.js';
import { Setting } from '../models/Setting.js';
import { Table } from '../models/Table.js';
import { getCachedRestaurantSettings } from './catalogCacheService.js';
import { emitRoleEvent, emitWaiterEvent } from './socketService.js';

export const DEFAULT_SERVING_DELAY_MINUTES = 8;

let lastSweepMs = 0;
let sweepInFlight = null;

export function formatNotificationForClient(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    ...plain,
    _id: String(plain._id),
    order: plain.order ? String(plain.order) : null,
    tableSessionId: plain.tableSessionId ? String(plain.tableSessionId) : null,
    assignedWaiter: plain.assignedWaiter ? String(plain.assignedWaiter) : null,
  };
}

export async function getServingDelayThresholdMinutes(session = null) {
  if (!session) {
    const cachedSett = await getCachedRestaurantSettings().catch(() => null);
    const parsedCached = Number(cachedSett?.servingDelayThresholdMinutes);
    if (Number.isFinite(parsedCached) && parsedCached >= 1 && parsedCached <= 120) {
      return parsedCached;
    }
    return DEFAULT_SERVING_DELAY_MINUTES;
  }
  const sett = await Setting.findOne({ key: 'restaurant' })
    .select('servingDelayThresholdMinutes')
    .session(session)
    .lean();
  const parsed = Number(sett?.servingDelayThresholdMinutes);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 120
    ? parsed
    : DEFAULT_SERVING_DELAY_MINUTES;
}

export function scheduleBackgroundDelaySweep() {
  const nowMs = Date.now();
  if (sweepInFlight || nowMs - lastSweepMs < 6000) return;
  setImmediate(() => {
    evaluateDelayAndPaymentNotifications().catch(() => {});
  });
}

export function emitNotificationRealtime(notificationDoc, eventName = 'notification:created') {
  const payload = { notification: formatNotificationForClient(notificationDoc) };
  if (!payload.notification) return;

  emitRoleEvent(['ADMIN'], eventName, payload);
  if (payload.notification.assignedWaiter) {
    emitWaiterEvent(payload.notification.assignedWaiter, eventName, payload);
  }
}

export async function createUniqueNotification(docData, session = null) {
  const qOpts = {
    upsert: true,
    returnDocument: 'after',
    includeResultMetadata: true,
    setDefaultsOnInsert: true,
  };
  if (session) qOpts.session = session;

  const raw = await Notification.findOneAndUpdate(
    { eventKey: docData.eventKey },
    { $setOnInsert: docData },
    qOpts
  );

  const notification = raw?.value || raw;
  const isNewlyCreated = Boolean(raw?.lastErrorObject && raw.lastErrorObject.updatedExisting === false);
  return { notification, isNewlyCreated };
}

export function getStableOrderItemKey(item, index = 0) {
  return String(item?.itemId || item?.productId || item?.product || `idx-${index}`);
}

export async function triggerFoodServingDelayAlert(
  {
    orderDoc,
    item,
    itemIndex = 0,
    thresholdMinutes = DEFAULT_SERVING_DELAY_MINUTES,
    now = new Date(),
  },
  session = null
) {
  if (!orderDoc || !item) return null;
  const itemKey = getStableOrderItemKey(item, itemIndex);
  const readyMs = item.kitchenReadyAt ? new Date(item.kitchenReadyAt).getTime() : now.getTime();
  const eventKey = `FOOD_SERVING_DELAY:${String(orderDoc._id)}:${itemKey}:${readyMs}`;

  const tableLabel = orderDoc.tableNumber
    ? `Table ${String(orderDoc.tableNumber).padStart(2, '0')}`
    : 'Takeaway';
  const unitLabel = thresholdMinutes === 1 ? 'minute' : 'minutes';

  const result = await createUniqueNotification(
    {
      type: NOTIFICATION_TYPES.FOOD_SERVING_DELAY,
      eventKey,
      title: 'FOOD SERVING DELAY',
      message: `${tableLabel} – ${item.productName} has been Ready for more than ${thresholdMinutes} ${unitLabel} but has not been marked as Served.`,
      tableNumber: orderDoc.tableNumber || null,
      order: orderDoc._id,
      orderCode: orderDoc.orderCode || '',
      tableSessionId: orderDoc.tableSessionId || null,
      itemId: itemKey,
      productName: item.productName || '',
      quantity: Number(item.quantity || 1),
      kitchenReadyAt: item.kitchenReadyAt || now,
      thresholdMinutes,
      assignedWaiter: orderDoc.assignedWaiter || null,
      assignedWaiterId: orderDoc.assignedWaiterId || '',
      assignedWaiterName: orderDoc.assignedWaiterName || '',
      targetRoles: ['ADMIN', 'WAITER'],
      status: 'ACTIVE',
    },
    session
  );

  return result;
}

export async function triggerPaymentPendingAlert(
  { orderDoc, tableNumber = null, tableSessionId = null, now = new Date() },
  session = null
) {
  if (!orderDoc) return null;
  if (orderDoc.paymentStatus === PAYMENT_STATUS.PAID) return null;

  const effectiveTable = tableNumber ?? orderDoc.tableNumber ?? null;
  const effectiveSessionId = tableSessionId || orderDoc.tableSessionId || null;
  const eventKey = effectiveSessionId
    ? `PAYMENT_PENDING:SESSION:${String(effectiveSessionId)}`
    : `PAYMENT_PENDING:ORDER:${String(orderDoc._id)}`;

  const tableLabel = effectiveTable
    ? `Table ${String(effectiveTable).padStart(2, '0')}`
    : `Order ${orderDoc.orderCode}`;

  return createUniqueNotification(
    {
      type: NOTIFICATION_TYPES.PAYMENT_PENDING,
      eventKey,
      title: 'PAYMENT PENDING',
      message: `${tableLabel} – All food items have been served, but payment is not yet verified.`,
      tableNumber: effectiveTable,
      order: orderDoc._id,
      orderCode: orderDoc.orderCode || '',
      tableSessionId: effectiveSessionId,
      assignedWaiter: orderDoc.assignedWaiter || null,
      assignedWaiterId: orderDoc.assignedWaiterId || '',
      assignedWaiterName: orderDoc.assignedWaiterName || '',
      targetRoles: ['ADMIN', 'WAITER'],
      status: 'ACTIVE',
    },
    session
  );
}

export async function resolveItemDelayNotifications(
  { orderId, itemKey, servedAt = new Date() },
  session = null
) {
  if (!orderId || !itemKey) return [];
  const filter = {
    type: NOTIFICATION_TYPES.FOOD_SERVING_DELAY,
    order: new mongoose.Types.ObjectId(String(orderId)),
    itemId: String(itemKey),
    status: 'ACTIVE',
  };
  const findQ = Notification.find(filter);
  if (session) findQ.session(session);
  const docs = await findQ;
  if (docs.length === 0) return [];

  const updateOpts = session ? { session } : {};
  await Notification.updateMany(
    { _id: { $in: docs.map((d) => d._id) } },
    {
      $set: {
        status: 'RESOLVED',
        resolvedAt: servedAt,
        servedAt,
        resolvedReason: 'ITEM_SERVED',
      },
    },
    updateOpts
  );

  return docs.map((d) => ({
    ...d.toObject(),
    status: 'RESOLVED',
    resolvedAt: servedAt,
    servedAt,
    resolvedReason: 'ITEM_SERVED',
  }));
}

export async function resolvePaymentPendingNotifications(
  { orderId = null, tableSessionId = null, tableNumber = null, resolvedAt = new Date(), reason = 'PAYMENT_VERIFIED' },
  session = null
) {
  const orConds = [];
  if (tableSessionId && mongoose.Types.ObjectId.isValid(String(tableSessionId))) {
    orConds.push({ tableSessionId: new mongoose.Types.ObjectId(String(tableSessionId)) });
  }
  if (orderId && mongoose.Types.ObjectId.isValid(String(orderId))) {
    orConds.push({ order: new mongoose.Types.ObjectId(String(orderId)) });
  }
  if (orConds.length === 0 && Number.isInteger(Number(tableNumber)) && Number(tableNumber) >= 1) {
    orConds.push({ tableNumber: Number(tableNumber) });
  }
  if (orConds.length === 0) return [];

  const filter = {
    type: NOTIFICATION_TYPES.PAYMENT_PENDING,
    status: 'ACTIVE',
    $or: orConds,
  };
  const findQ = Notification.find(filter);
  if (session) findQ.session(session);
  const docs = await findQ;
  if (docs.length === 0) return [];

  await Notification.updateMany(
    { _id: { $in: docs.map((d) => d._id) } },
    {
      $set: {
        status: 'RESOLVED',
        resolvedAt,
        resolvedReason: reason,
      },
    },
    session ? { session } : {}
  );

  return docs.map((d) => ({
    ...d.toObject(),
    status: 'RESOLVED',
    resolvedAt,
    resolvedReason: reason,
  }));
}

export async function evaluateOrderSessionPaymentPending(
  orderDoc,
  { now = new Date(), session = null } = {}
) {
  if (!orderDoc || orderDoc.sessionClosedAt) return null;
  if (
    orderDoc.submittedByRole === 'CUSTOMER' &&
    (!orderDoc.paymentMethod || orderDoc.paymentMethod === 'NONE')
  ) {
    return null;
  }
  if (
    orderDoc.orderStatus === ORDER_STATUS.CANCELLED ||
    orderDoc.orderStatus === ORDER_STATUS.REJECTED
  ) {
    return null;
  }

  let scopeOrders = [orderDoc];
  if (orderDoc.tableSessionId) {
    const q = Order.find({
      tableSessionId: orderDoc.tableSessionId,
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
    });
    if (session) q.session(session);
    scopeOrders = await q;
  }

  if (scopeOrders.length === 0) return null;

  const allItemsServed = scopeOrders.every((ord) => {
    const activeItems = (ord.items || []).filter(
      (it) => deriveOrderItemStatus(it, ord.orderStatus) !== ITEM_STATUS.CANCELLED
    );
    return (
      activeItems.length > 0 &&
      activeItems.every((it) => deriveOrderItemStatus(it, ord.orderStatus) === ITEM_STATUS.SERVED)
    );
  });

  if (!allItemsServed) return null;

  const hasUnverifiedPayment = scopeOrders.some(
    (ord) => ord.paymentStatus !== PAYMENT_STATUS.PAID
  );
  if (!hasUnverifiedPayment) return null;

  const alertRes = await triggerPaymentPendingAlert(
    {
      orderDoc,
      tableNumber: orderDoc.tableNumber,
      tableSessionId: orderDoc.tableSessionId,
      now,
    },
    session
  );

  await Order.updateMany(
    { _id: { $in: scopeOrders.map((o) => o._id) }, paymentPendingNotifiedAt: null },
    { $set: { paymentPendingNotifiedAt: now } },
    session ? { session } : {}
  );

  return alertRes;
}

export async function evaluateDelayAndPaymentNotifications({
  now = new Date(),
  force = false,
} = {}) {
  const nowMs = now.getTime();
  if (sweepInFlight) {
    return sweepInFlight;
  }
  if (!force && nowMs - lastSweepMs < 4000) {
    return { skipped: true, createdNotifications: [], updatedOrdersCount: 0 };
  }

  const runPromise = (async () => {
    lastSweepMs = nowMs;
    const thresholdMinutes = await getServingDelayThresholdMinutes();
    const cutoffDate = new Date(nowMs - thresholdMinutes * 60 * 1000);

    const candidateOrders = await Order.find({
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      items: {
        $elemMatch: {
          itemStatus: ITEM_STATUS.READY,
          delayAlertTriggeredAt: null,
          kitchenReadyAt: { $ne: null, $lte: cutoffDate },
        },
      },
    }).lean();

    const createdNotifications = [];
    const updatedOrderIds = new Set();

    for (const orderDoc of candidateOrders) {
      for (let i = 0; i < (orderDoc.items || []).length; i += 1) {
        const item = orderDoc.items[i];
        if (
          item.itemStatus === ITEM_STATUS.READY &&
          !item.delayAlertTriggeredAt &&
          item.kitchenReadyAt &&
          new Date(item.kitchenReadyAt).getTime() <= cutoffDate.getTime()
        ) {
          const stampRes = await Order.updateOne(
            {
              _id: orderDoc._id,
              [`items.${i}.itemStatus`]: ITEM_STATUS.READY,
              [`items.${i}.delayAlertTriggeredAt`]: null,
            },
            {
              $set: {
                [`items.${i}.delayAlertTriggeredAt`]: now,
                [`items.${i}.delayExceeded`]: true,
              },
            }
          );

          if (stampRes.modifiedCount > 0) {
            updatedOrderIds.add(String(orderDoc._id));
          }

          const res = await triggerFoodServingDelayAlert({
            orderDoc,
            item,
            itemIndex: i,
            thresholdMinutes,
            now,
          });
          if (res?.isNewlyCreated && res.notification) {
            createdNotifications.push(res.notification);
          }
        }
      }
    }

    // Emit persisted delay notifications AFTER DB commits
    for (const notif of createdNotifications) {
      emitNotificationRealtime(notif, 'notification:created');
    }

    if (updatedOrderIds.size > 0) {
      emitRoleEvent(['ADMIN'], 'order_updated', { sweep: true });
      emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', { sweep: true });
    }

    return {
      skipped: false,
      thresholdMinutes,
      createdNotifications,
      updatedOrdersCount: updatedOrderIds.size,
    };
  })();

  sweepInFlight = runPromise;
  try {
    return await runPromise;
  } finally {
    if (sweepInFlight === runPromise) {
      sweepInFlight = null;
    }
  }
}

export async function listScopedNotifications({
  user,
  includeResolved = false,
  limit = 60,
  runSweep = true,
} = {}) {
  if (runSweep) {
    try {
      await evaluateDelayAndPaymentNotifications();
    } catch {
      // Keep notification reads resilient
    }
  }

  const filter = {};
  if (!includeResolved) {
    filter.status = 'ACTIVE';
  }

  if (user?.role !== 'ADMIN') {
    const waiterObjectId = mongoose.Types.ObjectId.isValid(String(user?.id))
      ? new mongoose.Types.ObjectId(String(user.id))
      : null;

    if (!waiterObjectId) {
      return [];
    }

    const assignedTables = await Table.find({ assignedWaiter: waiterObjectId })
      .select('tableNumber')
      .lean();
    const myTableNums = assignedTables.map((t) => Number(t.tableNumber));

    filter.targetRoles = 'WAITER';
    filter.$or = [
      { assignedWaiter: waiterObjectId },
      ...(myTableNums.length > 0 ? [{ tableNumber: { $in: myTableNums } }] : []),
    ];
  }

  const docs = await Notification.find(filter)
    .sort({ status: 1, createdAt: -1 })
    .limit(Math.min(120, Math.max(1, Number(limit) || 60)))
    .lean();

  return docs.map(formatNotificationForClient);
}
