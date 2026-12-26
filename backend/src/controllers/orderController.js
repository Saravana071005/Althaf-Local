import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  CHEF_VISIBLE_STATUSES,
  deriveOrderItemStatus,
  deriveParentOrderStatusFromItems,
  isKitchenVisibleStatus,
  ITEM_STATUS,
  normalizeOrderStatus,
  ORDER_STATUS,
  ORDER_STATUS_LIST,
} from '../constants/orderStatus.js';
import { ORDER_PAYMENT_METHOD_VALUES, PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';
import { TABLE_COUNT, TABLE_OCCUPANCY } from '../constants/tables.js';
import { env } from '../config/env.js';
import { withMongoTransaction } from '../config/db.js';
import {
  acquireIdempotencyLock,
  cacheGetJson,
  cacheSetJson,
  releaseIdempotencyLock,
} from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { BillGroup } from '../models/BillGroup.js';
import { Order } from '../models/Order.js';
import { Table } from '../models/Table.js';
import { TableSession } from '../models/TableSession.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import { invalidateOperationalCaches } from '../services/catalogCacheService.js';
import {
  claimCouponUsageInTx,
  releaseCouponUsageForOrderInTx,
  validateCouponAndCalculateOrder,
} from '../services/couponService.js';
import { recalculateCustomerTotals, upsertCustomerOnOrderCreate } from '../services/customerService.js';
import {
  emitNotificationRealtime,
  evaluateDelayAndPaymentNotifications,
  evaluateOrderSessionPaymentPending,
  getServingDelayThresholdMinutes,
  getStableOrderItemKey,
  resolveItemDelayNotifications,
  resolvePaymentPendingNotifications,
  scheduleBackgroundDelaySweep,
} from '../services/notificationService.js';
import {
  emitOrderRoomEvent,
  emitRealtimeEvent,
  emitRoleEvent,
  emitWaiterEvent,
  hasConnectedRoleSockets,
  markLocalOrderEmit,
} from '../services/socketService.js';
import {
  getRestaurantBusinessContext,
  resolveCustomerDiningBaseUrl,
  syncTableStateDoc,
  validateCustomerDiningQr,
} from '../services/tableQrService.js';
import {
  getOrCreateActiveTableSession,
  recalculateTableSessionTotals,
} from '../services/tableSessionService.js';
import {
  formatSeatId,
  parseSeatNumber,
  recalculateBillGroupTotals,
  resolveOrCreateBillGroupForOrder,
} from '../services/billGroupService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import {
  generateCancellationToken,
  hashCancellationToken,
  verifyCancellationToken,
} from '../utils/cancellationToken.js';
import { generateUniqueOrderCode } from '../utils/orderCode.js';
import {
  maskMobileNumber,
  normalizeIndianMobile,
  validateCustomerName,
} from '../utils/phoneValidation.js';

const ADMIN_UPDATABLE_STATUSES = [
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY,
  ORDER_STATUS.SERVED,
  ORDER_STATUS.COMPLETED,
  ORDER_STATUS.REJECTED,
  ORDER_STATUS.CANCELLED,
];

const CHEF_UPDATABLE_STATUSES = [ORDER_STATUS.PREPARING, ORDER_STATUS.READY];

export function normalizeStoredOrderType(rawType) {
  return rawType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINING';
}

function buildOrderIdentificationQr({ orderId, orderCode, diningBaseUrl }) {
  const ref = crypto
    .createHmac('sha256', String(env.jwtSecret || 'altaf-order-qr-secret'))
    .update(`${String(orderId)}:${String(orderCode)}`)
    .digest('base64url')
    .slice(0, 16);
  const cleanBase = String(diningBaseUrl || 'https://altaf-food-court-ordering.vercel.app')
    .trim()
    .replace(/\/+$/, '');
  const qrValue = `${cleanBase}/order-success?orderId=${encodeURIComponent(orderCode)}&ref=${encodeURIComponent(ref)}`;
  return { orderQrRef: ref, orderQrValue: qrValue };
}

export async function findOrderDocByParam(
  idParam,
  session = null,
  { includeCancelToken = false } = {}
) {
  const key = String(idParam || '').trim();
  if (!key) return null;
  const applySelect = (q) => (includeCancelToken ? q.select('+cancellationTokenHash') : q);
  if (mongoose.Types.ObjectId.isValid(key)) {
    return applySelect(Order.findById(key)).session(session);
  }
  const normalizedCode = key.startsWith('#') ? key : `#${key}`;
  return applySelect(Order.findOne({ orderCode: normalizedCode })).session(session);
}

export function sanitizeOrderForResponse(doc) {
  if (!doc) return null;
  const copy = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  copy._id = String(copy._id);
  if (copy.customer) {
    copy.customer = String(copy.customer._id || copy.customer);
  }
  if (copy.assignedWaiter) {
    copy.assignedWaiter = String(copy.assignedWaiter._id || copy.assignedWaiter);
  }
  if (copy.tableSession) {
    copy.tableSession = String(copy.tableSession._id || copy.tableSession);
  }
  copy.tableSessionCode = copy.tableSessionCode || '';
  if (copy.billGroup) {
    copy.billGroup = String(copy.billGroup._id || copy.billGroup);
  }
  copy.billGroupId = copy.billGroupId || '';
  copy.billGroupName = copy.billGroupName || '';
  copy.seatIds = Array.isArray(copy.seatIds) ? copy.seatIds : [];
  if (copy.appliedCoupon?.couponId) {
    copy.appliedCoupon = {
      ...copy.appliedCoupon,
      couponId: String(copy.appliedCoupon.couponId._id || copy.appliedCoupon.couponId),
    };
  }
  const rawOrderTypeUpper = String(copy.orderType || '').toUpperCase();
  const rawOrderSourceUpper = String(copy.orderSource || '').toUpperCase();
  const isCustomerOnline =
    copy.submittedByRole === 'CUSTOMER' ||
    rawOrderSourceUpper === 'CUSTOMER_ONLINE' ||
    rawOrderTypeUpper === 'ONLINE' ||
    rawOrderTypeUpper === 'CUSTOMER_ONLINE';
  copy.orderSource = isCustomerOnline
    ? 'CUSTOMER_ONLINE'
    : rawOrderTypeUpper === 'TAKEAWAY'
      ? 'TAKEAWAY'
      : 'DINING';
  copy.orderType = normalizeStoredOrderType(copy.orderType);
  copy.orderStatus = normalizeOrderStatus(copy.orderStatus, copy.paymentStatus);
  copy.paymentReference = String(
    copy.paymentReference ||
      copy.transactionId ||
      copy.upiTransactionId ||
      copy.razorpayPaymentId ||
      copy.utrNumber ||
      ''
  ).trim();
  copy.submittedAt = copy.submittedAt || copy.createdAt || null;
  copy.adminReceivedAt = copy.adminReceivedAt || null;
  copy.chefReceivedAt = copy.chefReceivedAt || null;
  copy.serverNow = new Date().toISOString();
  copy.items = (copy.items || []).map((it, idx) => {
    const qty = Math.max(1, Number(it.quantity || 1));
    const itemStatus = deriveOrderItemStatus(it, copy.orderStatus);
    const servedQty = Number.isFinite(Number(it.servedQuantity))
      ? Math.min(qty, Math.max(0, Number(it.servedQuantity)))
      : itemStatus === ITEM_STATUS.SERVED
        ? qty
        : 0;
    const readyAt =
      it.kitchenReadyAt ||
      (itemStatus === ITEM_STATUS.READY || itemStatus === ITEM_STATUS.SERVED ? copy.readyAt || null : null);
    const servedAt =
      it.servedAt || (itemStatus === ITEM_STATUS.SERVED ? copy.servedAt || copy.completedAt || null : null);
    const prepToServeMs =
      it.prepToServeDurationMs ??
      (readyAt && servedAt ? Math.max(0, new Date(servedAt).getTime() - new Date(readyAt).getTime()) : null);
    return {
      ...it,
      itemId: it.itemId || String(it.productId || it.product || `idx-${idx}`),
      itemIndex: idx,
      product: it.product ? String(it.product._id || it.product) : null,
      itemStatus,
      servedQuantity: servedQty,
      confirmedAt:
        it.confirmedAt ||
        (itemStatus !== ITEM_STATUS.PENDING && itemStatus !== ITEM_STATUS.CANCELLED
          ? copy.acceptedAt || null
          : null),
      confirmedBy: it.confirmedBy || '',
      preparingAt:
        it.preparingAt ||
        ([ITEM_STATUS.PREPARING, ITEM_STATUS.READY, ITEM_STATUS.SERVED].includes(itemStatus)
          ? copy.preparingAt || null
          : null),
      preparingBy: it.preparingBy || '',
      kitchenReadyAt: readyAt,
      readyBy: it.readyBy || '',
      servedAt,
      servedByWaiterId: it.servedByWaiterId || '',
      servedByWaiterName: it.servedByWaiterName || '',
      delayAlertTriggeredAt: it.delayAlertTriggeredAt || null,
      delayExceeded: Boolean(it.delayExceeded),
      delayDurationMs: it.delayDurationMs ?? null,
      prepToServeDurationMs: prepToServeMs,
    };
  });
  delete copy.cancellationTokenHash;
  delete copy.cancellationToken;
  copy.customerName = copy.customerName || null;
  copy.customerMobile = copy.customerMobile || null;
  copy.originalSubtotalAmount = Number(
    copy.originalSubtotalAmount ?? copy.subtotalAmount ?? copy.totalAmount ?? 0
  );
  copy.productOfferDiscountAmount = Number(copy.productOfferDiscountAmount ?? 0);
  copy.eligibleSubtotalAmount = Number(copy.eligibleSubtotalAmount ?? 0);
  copy.subtotalAmount = Number(copy.subtotalAmount ?? copy.totalAmount ?? 0);
  copy.couponDiscountAmount = Number(copy.couponDiscountAmount ?? 0);
  copy.totalSavingsAmount = Number(
    copy.totalSavingsAmount ??
      copy.productOfferDiscountAmount + copy.couponDiscountAmount
  );
  copy.taxAmount = Number(copy.taxAmount ?? 0);
  copy.billNumber = copy.billNumber || '';
  copy.billSequence = copy.billSequence ?? null;
  if (copy.taxBreakdown) {
    copy.taxBreakdown = {
      gstEnabled: Boolean(copy.taxBreakdown.gstEnabled),
      gstMode: copy.taxBreakdown.gstMode || 'NONE',
      gstRatePercent: Number(copy.taxBreakdown.gstRatePercent || 0),
      cgstRatePercent: Number(copy.taxBreakdown.cgstRatePercent || 0),
      cgstAmount: Number(copy.taxBreakdown.cgstAmount || 0),
      sgstRatePercent: Number(copy.taxBreakdown.sgstRatePercent || 0),
      sgstAmount: Number(copy.taxBreakdown.sgstAmount || 0),
      igstRatePercent: Number(copy.taxBreakdown.igstRatePercent || 0),
      igstAmount: Number(copy.taxBreakdown.igstAmount || 0),
      totalTaxAmount: Number(copy.taxBreakdown.totalTaxAmount || 0),
      gstin: copy.taxBreakdown.gstin || '',
    };
  }
  if (copy.storeSnapshot) {
    copy.storeSnapshot = {
      restaurantName: copy.storeSnapshot.restaurantName || '',
      phone: copy.storeSnapshot.phone || '',
      address: copy.storeSnapshot.address || '',
      gstin: copy.storeSnapshot.gstin || '',
    };
  }
  if (copy.billedBy) {
    copy.billedBy = {
      userId: copy.billedBy.userId ? String(copy.billedBy.userId) : '',
      adminId: copy.billedBy.adminId || '',
      name: copy.billedBy.name || '',
      role: copy.billedBy.role || '',
    };
  }
  copy.paidByAdminId = copy.paidByAdminId || '';
  copy.paidByName = copy.paidByName || '';
  copy.paymentMethod = copy.paymentMethod || '';
  copy.orderQrRef = copy.orderQrRef || '';
  copy.orderQrValue = copy.orderQrValue || '';
  copy.orderQrGeneratedAt = copy.orderQrGeneratedAt || null;
  copy.printCount = Number(copy.printCount || 0);
  copy.lastPrintedAt = copy.lastPrintedAt || null;
  copy.lastPrinterName = copy.lastPrinterName || '';
  copy.lastPrintStatus = copy.lastPrintStatus || '';
  copy.lastPrintError = copy.lastPrintError || '';
  return copy;
}

export function sanitizeOrderForKitchen(doc) {
  const base = sanitizeOrderForResponse(doc);
  if (!base) return null;
  // Strict least-privilege whitelist: Chef sees ONLY Waiter identity, dish names, quantities, status, and timer timestamps.
  // NEVER expose tableNumber, customer details, pricing/totals, payment info, or internal product codes.
  return {
    _id: base._id,
    orderCode: base.orderCode,
    orderType: base.orderType,
    orderStatus: base.orderStatus,
    assignedWaiterId: base.assignedWaiterId || '',
    assignedWaiterName: base.assignedWaiterName || '',
    submittedByRole: base.submittedByRole || 'CUSTOMER',
    submittedAt: base.submittedAt || base.createdAt || null,
    adminReceivedAt: base.adminReceivedAt || null,
    acceptedAt: base.acceptedAt || null,
    kitchenSentAt: base.kitchenSentAt || base.acceptedAt || null,
    chefReceivedAt: base.chefReceivedAt || null,
    preparingAt: base.preparingAt || null,
    readyAt: base.readyAt || null,
    createdAt: base.createdAt || null,
    updatedAt: base.updatedAt || null,
    serverNow: new Date().toISOString(),
    items: (base.items || []).map((it, idx) => {
      const safeItemId = it._id
        ? String(it._id)
        : (it.itemId &&
            String(it.itemId) !== String(it.productId || '') &&
            !/^AFC-/i.test(String(it.itemId)))
          ? String(it.itemId)
          : `idx-${idx}`;
      return {
        itemId: safeItemId,
        itemIndex: idx,
        productName: it.productName,
        quantity: Number(it.quantity || 1),
        itemStatus: it.itemStatus,
        servedQuantity: Number(it.servedQuantity || 0),
        confirmedAt: it.confirmedAt || null,
        preparingAt: it.preparingAt || null,
        kitchenReadyAt: it.kitchenReadyAt || null,
        servedAt: it.servedAt || null,
      };
    }),
  };
}

export function sanitizeOrderForPublic(doc) {
  const base = sanitizeOrderForResponse(doc);
  if (!base) return null;
  delete base.customer;
  delete base.cancellationTokenHash;
  base.customerMobile = maskMobileNumber(base.customerMobile);
  base.paymentMethod = base.paymentMethod || '';
  base.orderQrRef = base.orderQrRef || '';
  base.orderQrValue = base.orderQrValue || '';
  return base;
}

export async function refreshTableOccupancy(
  tableNumber,
  session = null,
  actor = null,
  { skipSessionRecalc = false } = {}
) {
  return syncTableStateDoc(tableNumber, { actor, session, skipSessionRecalc });
}

export function syncOrderRealtimeEvents(rawOrder) {
  const adminOrder = sanitizeOrderForResponse(rawOrder);
  const publicOrder = sanitizeOrderForPublic(rawOrder);
  const kitchenOrder = sanitizeOrderForKitchen(rawOrder);

  if (adminOrder?._id) {
    markLocalOrderEmit(adminOrder._id, 'updated');
  }

  emitRoleEvent(['ADMIN'], 'order_updated', { order: adminOrder });
  emitRoleEvent(['ADMIN'], 'order:updated', { order: adminOrder });

  emitOrderRoomEvent(publicOrder, 'order_updated', { order: publicOrder });
  emitOrderRoomEvent(publicOrder, 'order:updated', { order: publicOrder });

  if (isKitchenVisibleStatus(kitchenOrder.orderStatus)) {
    emitRoleEvent(['CHEF'], 'kitchen:order:updated', { order: kitchenOrder });
  } else {
    emitRoleEvent(['CHEF'], 'kitchen:order:removed', {
      orderId: String(kitchenOrder._id),
      orderCode: kitchenOrder.orderCode,
    });
  }

  if (adminOrder?.tableNumber) {
    emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
      tableNumber: adminOrder.tableNumber,
      order: adminOrder.submittedByRole ? { _id: adminOrder._id, orderCode: adminOrder.orderCode } : undefined,
    });
  }

  if (adminOrder?.assignedWaiter) {
    emitWaiterEvent(adminOrder.assignedWaiter, 'waiter:order:updated', {
      orderId: adminOrder._id,
      orderCode: adminOrder.orderCode,
      tableNumber: adminOrder.tableNumber,
      orderStatus: adminOrder.orderStatus,
      acceptedAt: adminOrder.acceptedAt || null,
      kitchenSentAt: adminOrder.kitchenSentAt || null,
      chefReceivedAt: adminOrder.chefReceivedAt || null,
      readyAt: adminOrder.readyAt || null,
      rejectedAt: adminOrder.rejectedAt || null,
      rejectedReason: adminOrder.rejectedReason || '',
      servedAt: adminOrder.servedAt || null,
    });
  }
}

export async function executeCreateOrderCore({
  body = {},
  actorUser = null,
  isWaiterOrder = false,
} = {}) {
  const {
    tableNumber,
    orderType = 'DINING',
    items,
    paymentMethod = '',
    customerNote,
    customerName,
    customerMobile,
    mobileNumber,
    couponCode,
    customerQrToken,
    orderUpdatesConsent,
    marketingConsent,
    privacyAccepted,
    preferences,
    clientRequestId,
    billGroupId,
    seatIds,
    seatId,
    createBillGroup,
    groupName,
  } = body || {};

  const normalizedType = orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINING';
  let parsedTable = null;
  let preloadedTableDoc = null;

  const hasTableInput =
    tableNumber !== undefined && tableNumber !== null && String(tableNumber).trim() !== '';

  if (normalizedType === 'DINING') {
    if (hasTableInput) {
      parsedTable = Number(tableNumber);
      if (!Number.isInteger(parsedTable) || parsedTable < 1 || parsedTable > 999) {
        throw Object.assign(new Error('Valid dining tableNumber is required.'), {
          statusCode: 400,
        });
      }
      preloadedTableDoc = await measureDbCall(() =>
        Table.findOne({ tableNumber: parsedTable })
          .select(
            '_id tableNumber isActive activeAssignmentId assignedWaiter assignedWaiterId assignedWaiterName customerQrStatus customerQrEnabled'
          )
          .lean()
      );
      if (!preloadedTableDoc) {
        throw Object.assign(new Error(`Dining table ${parsedTable} does not exist.`), {
          statusCode: 404,
        });
      }
      if (preloadedTableDoc.isActive === false) {
        throw Object.assign(new Error(`Dining table ${parsedTable} is currently inactive.`), {
          statusCode: 409,
        });
      }
    } else if (isWaiterOrder) {
      throw Object.assign(new Error('Valid dining tableNumber is required.'), {
        statusCode: 400,
      });
    }
  }

  const rawNameInput = String(customerName ?? '').trim();
  const rawMobileInput = String((customerMobile ?? mobileNumber) ?? '').trim();

  let finalCustomerName = null;
  let finalCustomerMobile = null;

  if (rawNameInput) {
    const nameValidation = validateCustomerName(rawNameInput, { allowEmpty: true, minLength: 1 });
    if (!nameValidation.valid) {
      throw Object.assign(new Error(nameValidation.error), { statusCode: 400 });
    }
    finalCustomerName = nameValidation.name;
  }
  if (rawMobileInput) {
    const mobileValidation = normalizeIndianMobile(rawMobileInput);
    if (!mobileValidation.valid) {
      throw Object.assign(new Error(mobileValidation.error), { statusCode: 400 });
    }
    finalCustomerMobile = mobileValidation.normalized;
  }

  const rawPaymentUpper = String(paymentMethod ?? '').trim().toUpperCase();
  let cleanPaymentMethod = '';
  if (isWaiterOrder) {
    cleanPaymentMethod = [PAYMENT_METHODS.CASH, PAYMENT_METHODS.UPI].includes(rawPaymentUpper)
      ? rawPaymentUpper
      : PAYMENT_METHODS.CASH;
  } else if ([PAYMENT_METHODS.CASH, PAYMENT_METHODS.UPI].includes(rawPaymentUpper)) {
    cleanPaymentMethod = rawPaymentUpper;
  } else if (rawPaymentUpper === '' || rawPaymentUpper === 'NONE') {
    cleanPaymentMethod = '';
  } else if (!ORDER_PAYMENT_METHOD_VALUES.includes(rawPaymentUpper)) {
    throw Object.assign(new Error('Unsupported payment method value.'), {
      statusCode: 400,
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw Object.assign(new Error('Order must contain at least one menu item.'), {
      statusCode: 400,
    });
  }

  const normalizedPricingItems = items.map((entry) => ({
    productId: entry.product || entry._id || entry.productId,
    quantity: entry.quantity,
    seatId: entry.seatId || '',
  }));

  const cleanClientRequestId = String(clientRequestId || '').trim().slice(0, 80);
  if (cleanClientRequestId) {
    const existingDuplicate = await Order.findOne({ clientRequestId: cleanClientRequestId }).lean();
    if (existingDuplicate) {
      return {
        createdOrder: existingDuplicate,
        customerId: existingDuplicate.customer ? String(existingDuplicate.customer) : null,
        couponApplied: null,
        parsedTable: existingDuplicate.tableNumber,
        cancellationToken: '',
        deduplicated: true,
      };
    }
    const lock = await acquireIdempotencyLock(`order-create:${cleanClientRequestId}`, 15);
    if (!lock.acquired) {
      await new Promise((r) => setTimeout(r, 250));
      const raceDoc = await Order.findOne({ clientRequestId: cleanClientRequestId }).lean();
      if (raceDoc) {
        return {
          createdOrder: raceDoc,
          customerId: raceDoc.customer ? String(raceDoc.customer) : null,
          couponApplied: null,
          parsedTable: raceDoc.tableNumber,
          cancellationToken: '',
          deduplicated: true,
        };
      }
      throw Object.assign(new Error('Duplicate order submission is already in progress.'), {
        statusCode: 409,
      });
    }
  }

  const cancellationToken = generateCancellationToken();
  const cancellationTokenHash = hashCancellationToken(cancellationToken);
  const orderTimestamp = new Date();

  try {
    const txRes = await withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      let assignedWaiterRef = null;
      let assignedWaiterIdStr = '';
      let assignedWaiterNameStr = '';
      let activeTableSessionId = null;

      if (normalizedType === 'DINING' && parsedTable) {
        if (!preloadedTableDoc) {
          throw Object.assign(new Error('Scanned dining table record was not found.'), {
            statusCode: 400,
          });
        }
        if (!isWaiterOrder) {
          await validateCustomerDiningQr({
            rawQrInput: customerQrToken || '',
            tableNumberParam: parsedTable,
            recordScan: false,
          });
        }
        activeTableSessionId = preloadedTableDoc.activeAssignmentId || null;
        assignedWaiterRef = preloadedTableDoc.assignedWaiter || null;
        assignedWaiterIdStr = preloadedTableDoc.assignedWaiterId || '';
        assignedWaiterNameStr = preloadedTableDoc.assignedWaiterName || '';
      }

      if (isWaiterOrder && actorUser) {
        assignedWaiterRef = mongoose.Types.ObjectId.isValid(String(actorUser.id))
          ? new mongoose.Types.ObjectId(String(actorUser.id))
          : assignedWaiterRef;
        assignedWaiterIdStr = actorUser.adminId || assignedWaiterIdStr;
        assignedWaiterNameStr = actorUser.name || assignedWaiterNameStr;
      }

      const pricing = await validateCouponAndCalculateOrder(
        {
          couponCode: couponCode || '',
          rawItems: normalizedPricingItems,
          customerMobile: finalCustomerMobile || null,
          rejectUnavailable: true,
          isWaiterOrder,
        },
        session
      );

      if (pricing.coupon) {
        const claimed = await claimCouponUsageInTx(
          pricing.coupon,
          pricing.couponDiscountAmount,
          session
        );
        if (!claimed) {
          throw Object.assign(
            new Error(
              `Coupon "${pricing.coupon.code}" has reached its maximum usage limit or is no longer active.`
            ),
            { statusCode: 409 }
          );
        }
      }

      const orderCode = await generateUniqueOrderCode(session);
      let customerDoc = null;
      if (finalCustomerMobile) {
        customerDoc = await upsertCustomerOnOrderCreate(
          {
            name: finalCustomerName,
            mobileNumber: finalCustomerMobile,
            orderTotal: pricing.totalAmount,
            orderDate: orderTimestamp,
            orderUpdatesConsent,
            marketingConsent,
            privacyAccepted: Boolean(privacyAccepted),
            preferences,
          },
          session
        );
      }

      const { businessDate } = await getRestaurantBusinessContext(null, orderTimestamp);

      const requestedSeatList = Array.isArray(seatIds) && seatIds.length > 0
        ? seatIds
        : seatId
          ? [seatId]
          : [];

      let resolvedSessionDoc = null;
      let resolvedBillGroupDoc = null;
      let effectiveSeatIds = [];

      if (normalizedType === 'DINING' && parsedTable) {
        const sessRes = await getOrCreateActiveTableSession({
          tableNumber: parsedTable,
          actorUser,
          openedByRole: isWaiterOrder ? (actorUser?.role || 'WAITER') : 'CUSTOMER',
          session,
          now: orderTimestamp,
        });
        resolvedSessionDoc = sessRes.sessionDoc;

        const bgRes = await resolveOrCreateBillGroupForOrder({
          tableNumber: parsedTable,
          sessionDoc: resolvedSessionDoc,
          billGroupIdParam: billGroupId || '',
          seatIdsParam: requestedSeatList,
          groupName: groupName || '',
          createBillGroup: Boolean(createBillGroup),
          actorUser,
          isWaiterOrder,
          session,
          now: orderTimestamp,
        });
        resolvedBillGroupDoc = bgRes.billGroupDoc;
        effectiveSeatIds = bgRes.effectiveSeatIds || [];
      }

      const snap = pricing.appliedCouponSnapshot;
      const defaultOrderSeatId = effectiveSeatIds[0] || '';
      const [inserted] = await Order.create(
        [
          {
            orderCode,
            orderType: normalizedType,
            tableNumber: parsedTable,
            tableSessionId: activeTableSessionId,
            tableSession: resolvedSessionDoc?._id || null,
            tableSessionCode: resolvedSessionDoc?.sessionCode || '',
            billGroup: resolvedBillGroupDoc?._id || null,
            billGroupId: resolvedBillGroupDoc?.billGroupId || '',
            billGroupName: resolvedBillGroupDoc?.groupName || '',
            seatIds: effectiveSeatIds,
            businessDate,
            customer: customerDoc?._id || null,
            customerName: finalCustomerName,
            customerMobile: finalCustomerMobile,
            items: pricing.items.map((it, idx) => {
              const rawItemSeat = normalizedPricingItems[idx]?.seatId || seatId || defaultOrderSeatId;
              const parsedItemSeatNum = parseSeatNumber(rawItemSeat);
              const canonicalItemSeat = Number.isInteger(parsedItemSeatNum) && parsedItemSeatNum >= 1
                ? formatSeatId(parsedItemSeatNum)
                : defaultOrderSeatId;
              return {
                itemId: new mongoose.Types.ObjectId().toString(),
                product: mongoose.Types.ObjectId.isValid(String(it.product))
                  ? new mongoose.Types.ObjectId(String(it.product))
                  : null,
                productId: it.productId,
                productName: it.productName,
                categoryName: it.categoryName || '',
                originalUnitPrice: it.originalUnitPrice ?? null,
                unitPrice: it.unitPrice,
                hasOffer: Boolean(it.hasOffer),
                offerLabel: it.offerLabel || '',
                offerSavingsPerUnit: it.offerSavingsPerUnit || 0,
                offerSavingsTotal: it.offerSavingsTotal || 0,
                couponDiscountShare: it.couponDiscountShare || 0,
                quantity: it.quantity,
                lineTotal: it.lineTotal,
                finalLineTotal: it.finalLineTotal ?? it.lineTotal,
                itemStatus: ITEM_STATUS.PENDING,
                servedQuantity: 0,
                seatId: canonicalItemSeat,
                billGroupId: resolvedBillGroupDoc?.billGroupId || '',
              };
            }),
            originalSubtotalAmount: pricing.originalSubtotalAmount,
            productOfferDiscountAmount: pricing.productOfferDiscountAmount,
            eligibleSubtotalAmount: pricing.eligibleSubtotal,
            subtotalAmount: pricing.subtotalAmount,
            couponDiscountAmount: pricing.couponDiscountAmount,
            totalSavingsAmount: pricing.totalSavingsAmount,
            appliedCoupon: snap
              ? {
                  couponId: mongoose.Types.ObjectId.isValid(String(snap.couponId))
                    ? new mongoose.Types.ObjectId(String(snap.couponId))
                    : null,
                  code: snap.code,
                  name: snap.name,
                  discountType: snap.discountType,
                  discountValue: snap.discountValue,
                  applicableScope: snap.applicableScope,
                  eligibleSubtotal: snap.eligibleSubtotal,
                  discountAmount: snap.discountAmount,
                }
              : undefined,
            couponUsageReleased: false,
            taxAmount: pricing.taxAmount,
            totalAmount: pricing.totalAmount,
            paymentMethod: cleanPaymentMethod,
            paymentStatus: PAYMENT_STATUS.PENDING,
            orderStatus: ORDER_STATUS.NEW,
            submittedAt: orderTimestamp,
            adminReceivedAt: hasConnectedRoleSockets('ADMIN') ? orderTimestamp : null,
            acceptedAt: null,
            kitchenSentAt: null,
            chefReceivedAt: null,
            acceptedByAdminId: '',
            customerNote: String(customerNote || '').trim().slice(0, 200),
            cancellationTokenHash,
            submittedByRole: isWaiterOrder ? (actorUser?.role || 'WAITER') : 'CUSTOMER',
            assignedWaiter: assignedWaiterRef,
            assignedWaiterId: assignedWaiterIdStr,
            assignedWaiterName: assignedWaiterNameStr,
            clientRequestId: cleanClientRequestId || undefined,
            createdAt: orderTimestamp,
          },
        ],
        opts
      );

      if (normalizedType === 'DINING' && parsedTable && resolvedSessionDoc) {
        if (resolvedBillGroupDoc) {
          await BillGroup.updateOne(
            { _id: resolvedBillGroupDoc._id },
            { $addToSet: { orderIds: inserted._id } },
            opts
          );
          await recalculateBillGroupTotals(resolvedBillGroupDoc._id, {
            session,
            now: orderTimestamp,
          });
        }
        await TableSession.updateOne(
          { _id: resolvedSessionDoc._id },
          {
            $addToSet: {
              orderIds: inserted._id,
              ...(resolvedBillGroupDoc ? { billGroupIds: resolvedBillGroupDoc._id } : {}),
            },
          },
          opts
        );
        await recalculateTableSessionTotals(resolvedSessionDoc._id, {
          session,
          now: orderTimestamp,
        });
        await refreshTableOccupancy(parsedTable, session, actorUser, { skipSessionRecalc: true });
      }

      return {
        createdOrder: inserted.toObject(),
        customerId: customerDoc ? String(customerDoc._id) : null,
        couponApplied: pricing.coupon,
        parsedTable,
        cancellationToken,
        deduplicated: false,
      };
    });

    // Generate & persist Order Identification QR strictly AFTER order creation succeeds in MongoDB
    if (txRes?.createdOrder?._id && txRes?.createdOrder?.orderCode && !txRes.createdOrder.orderQrValue) {
      const diningBaseUrl = await resolveCustomerDiningBaseUrl().catch(
        () => 'https://altaf-food-court-ordering.vercel.app'
      );
      const { orderQrRef, orderQrValue } = buildOrderIdentificationQr({
        orderId: txRes.createdOrder._id,
        orderCode: txRes.createdOrder.orderCode,
        diningBaseUrl,
      });
      const qrGeneratedAt = new Date();
      await Order.updateOne(
        { _id: txRes.createdOrder._id },
        { $set: { orderQrRef, orderQrValue, orderQrGeneratedAt: qrGeneratedAt } }
      );
      txRes.createdOrder.orderQrRef = orderQrRef;
      txRes.createdOrder.orderQrValue = orderQrValue;
      txRes.createdOrder.orderQrGeneratedAt = qrGeneratedAt;
    }

    recordAuditLogAsync({
      actor: actorUser,
      action: 'ORDER_CREATED',
      entityType: 'ORDER',
      entityId: String(txRes.createdOrder._id),
      summary: `New ${normalizedType} order ${txRes.createdOrder.orderCode} (₹${txRes.createdOrder.totalAmount}${
        cleanPaymentMethod ? `, ${cleanPaymentMethod}` : ', ORDER_ONLY'
      })${isWaiterOrder && actorUser ? ` by ${actorUser.adminId}` : ''}`,
    });

    await invalidateOperationalCaches();
    const sanitizedAdminOrder = sanitizeOrderForResponse(txRes.createdOrder);
    markLocalOrderEmit(txRes.createdOrder._id, 'created');
    emitRoleEvent(['ADMIN'], 'new_order', { order: sanitizedAdminOrder });
    emitRoleEvent(['ADMIN'], 'order:created', { order: sanitizedAdminOrder });
    if (isKitchenVisibleStatus(sanitizedAdminOrder.orderStatus)) {
      emitRoleEvent(['CHEF'], 'kitchen:order:updated', {
        order: sanitizeOrderForKitchen(txRes.createdOrder),
      });
    }
    if (txRes.customerId) {
      emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: txRes.customerId });
    }
    if (txRes.couponApplied) {
      emitRoleEvent(['ADMIN'], 'coupon:updated', {
        action: 'redeemed',
        couponId: String(txRes.couponApplied._id),
      });
    }
    if (txRes.parsedTable) {
      emitRealtimeEvent('table:updated', { tableNumber: txRes.parsedTable });
      emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
        tableNumber: txRes.parsedTable,
      });
      if (txRes.createdOrder.billGroupId) {
        emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
          tableNumber: txRes.parsedTable,
          billGroupId: txRes.createdOrder.billGroupId,
          orderId: String(txRes.createdOrder._id),
        });
      }
    }
    if (txRes.createdOrder.assignedWaiter) {
      emitWaiterEvent(txRes.createdOrder.assignedWaiter, 'waiter:order:submitted', {
        orderId: String(txRes.createdOrder._id),
        orderCode: txRes.createdOrder.orderCode,
        tableNumber: txRes.createdOrder.tableNumber,
        orderStatus: ORDER_STATUS.NEW,
      });
    }

    return txRes;
  } catch (err) {
    if (err?.code === 11000 && cleanClientRequestId) {
      const raceExisting = await Order.findOne({ clientRequestId: cleanClientRequestId }).lean();
      if (raceExisting) {
        return {
          createdOrder: raceExisting,
          customerId: raceExisting.customer ? String(raceExisting.customer) : null,
          couponApplied: null,
          parsedTable: raceExisting.tableNumber,
          cancellationToken: '',
          deduplicated: true,
        };
      }
    }
    throw err;
  } finally {
    if (cleanClientRequestId) {
      releaseIdempotencyLock(`order-create:${cleanClientRequestId}`).catch(() => {});
    }
  }
}

export const createOrder = asyncHandler(async (req, res) => {
  const { createdOrder, cancellationToken } = await executeCreateOrderCore({
    body: req.body,
    actorUser: null,
    isWaiterOrder: false,
  });
  const sanitizedPublicOrder = sanitizeOrderForPublic(createdOrder);

  return sendSuccess(
    res,
    { ...sanitizedPublicOrder, cancellationToken },
    'Dining order placed successfully.',
    201
  );
});

export const listOrders = asyncHandler(async (req, res) => {
  scheduleBackgroundDelaySweep();
  const { status, tableNumber, search, limit, page, all } = req.query;
  const isDefaultUnfiltered =
    !status && !tableNumber && !search && !limit && !page && String(all || '') !== '1';

  if (isDefaultUnfiltered) {
    const cached = await cacheGetJson('orders:admin:list:default');
    if (cached) {
      return sendSuccess(res, cached);
    }
  }

  const filter = {};
  if (tableNumber && Number.isInteger(Number(tableNumber))) {
    filter.tableNumber = Number(tableNumber);
  }
  if (search && String(search).trim()) {
    const regex = new RegExp(
      String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
    filter.$or = [
      { orderCode: regex },
      { customerName: regex },
      { customerMobile: regex },
      { 'items.productName': regex },
    ];
  }

  let query = Order.find(filter).sort({ createdAt: -1, _id: -1 });
  const parsedLimit = Number(limit);
  const parsedPage = Number(page);
  if (Number.isInteger(parsedLimit) && parsedLimit > 0 && parsedLimit <= 500) {
    const safePage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    query = query.skip((safePage - 1) * parsedLimit).limit(parsedLimit);
  } else if (String(all || '') !== '1') {
    query = query.limit(250);
  }

  const rawOrders = await measureDbCall(() => query.lean());
  const now = new Date();
  const unreceivedAdminIds = rawOrders
    .filter((o) => !o.adminReceivedAt && [ORDER_STATUS.NEW, ORDER_STATUS.PENDING].includes(o.orderStatus))
    .map((o) => o._id);

  if (unreceivedAdminIds.length > 0) {
    const idSet = new Set(unreceivedAdminIds.map(String));
    for (const o of rawOrders) {
      if (idSet.has(String(o._id))) {
        o.adminReceivedAt = now;
      }
    }
    Order.updateMany(
      { _id: { $in: unreceivedAdminIds }, adminReceivedAt: null },
      { $set: { adminReceivedAt: now } }
    ).catch(() => {});
  }

  let sanitized = rawOrders.map(sanitizeOrderForResponse);
  if (status && ORDER_STATUS_LIST.includes(status)) {
    const normalizedFilter = normalizeOrderStatus(status);
    sanitized = sanitized.filter((o) => o.orderStatus === normalizedFilter);
  }

  if (isDefaultUnfiltered) {
    await cacheSetJson('orders:admin:list:default', sanitized, 20);
  }

  return sendSuccess(res, sanitized);
});

export const listKitchenOrders = asyncHandler(async (req, res) => {
  const { status, tableNumber } = req.query;
  const isDefaultQueue = !status && !tableNumber;
  if (isDefaultQueue) {
    const cached = await cacheGetJson('orders:kitchen:queue:all');
    if (cached) {
      const nowIso = new Date().toISOString();
      return sendSuccess(
        res,
        cached.map((o) => ({ ...o, serverNow: nowIso }))
      );
    }
  }

  const filter = {
    orderStatus: { $in: CHEF_VISIBLE_STATUSES },
  };

  if (status && CHEF_VISIBLE_STATUSES.includes(status)) {
    filter.orderStatus = status;
  }
  if (tableNumber && Number.isInteger(Number(tableNumber))) {
    filter.tableNumber = Number(tableNumber);
  }

  const rawOrders = await measureDbCall(() =>
    Order.find(filter)
      .select(
        '_id orderCode orderType orderStatus items assignedWaiter assignedWaiterId assignedWaiterName submittedByRole submittedAt acceptedAt kitchenSentAt chefReceivedAt preparingAt readyAt servedAt createdAt updatedAt'
      )
      .sort({ acceptedAt: 1, createdAt: 1 })
      .limit(200)
      .lean()
  );

  const now = new Date();
  const unreceivedChefIds = rawOrders
    .filter((o) => !o.chefReceivedAt && isKitchenVisibleStatus(normalizeOrderStatus(o.orderStatus, o.paymentStatus)))
    .map((o) => o._id);

  if (unreceivedChefIds.length > 0) {
    const idSet = new Set(unreceivedChefIds.map(String));
    for (const o of rawOrders) {
      if (idSet.has(String(o._id))) {
        o.chefReceivedAt = now;
      }
    }
    Order.updateMany(
      { _id: { $in: unreceivedChefIds }, chefReceivedAt: null },
      { $set: { chefReceivedAt: now } }
    ).catch(() => {});
  }

  const sanitized = rawOrders
    .map(sanitizeOrderForKitchen)
    .filter((ord) => isKitchenVisibleStatus(ord.orderStatus));

  if (isDefaultQueue) {
    await cacheSetJson('orders:kitchen:queue:all', sanitized, 15);
  }

  return sendSuccess(res, sanitized);
});

export const markKitchenOrdersReceived = asyncHandler(async (req, res) => {
  const { orderIds } = req.body || {};
  const validIds = (Array.isArray(orderIds) ? orderIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  const now = new Date();
  let modifiedCount = 0;
  if (validIds.length > 0) {
    const updateRes = await Order.updateMany(
      {
        _id: { $in: validIds },
        orderStatus: { $in: CHEF_VISIBLE_STATUSES },
        chefReceivedAt: null,
      },
      { $set: { chefReceivedAt: now } }
    );
    modifiedCount = Number(updateRes.modifiedCount || 0);
  }

  return sendSuccess(res, {
    updatedCount: modifiedCount,
    serverNow: now.toISOString(),
  });
});

export const markOrderAdminReceived = asyncHandler(async (req, res) => {
  const orderDoc = await findOrderDocByParam(req.params.id);
  if (!orderDoc) {
    return sendError(res, 'Order not found.', 404);
  }
  const now = new Date();
  if (!orderDoc.adminReceivedAt) {
    orderDoc.adminReceivedAt = now;
    await orderDoc.save();
  }
  return sendSuccess(res, {
    orderId: String(orderDoc._id),
    adminReceivedAt: orderDoc.adminReceivedAt,
    serverNow: now.toISOString(),
  });
});

export const getOrderById = asyncHandler(async (req, res) => {
  const orderDoc = await findOrderDocByParam(req.params.id);
  if (!orderDoc) {
    return sendError(res, 'Order not found.', 404);
  }
  return sendSuccess(res, sanitizeOrderForPublic(orderDoc));
});

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { orderStatus, reason } = req.body || {};
  if (!ADMIN_UPDATABLE_STATUSES.includes(orderStatus)) {
    return sendError(res, 'Invalid orderStatus for Admin update.', 400);
  }

  const targetStatus =
    orderStatus === ORDER_STATUS.COMPLETED ? ORDER_STATUS.SERVED : orderStatus;

  const thresholdMinutes =
    targetStatus === ORDER_STATUS.SERVED
      ? await getServingDelayThresholdMinutes(null)
      : 8;

  const { updatedDoc, releasedCoupon, rawTable, rawCustomerId, releasedTable = false, txCreatedAlerts = [], txResolvedAlerts = [], prevOrderStatus } = await withMongoTransaction(
    async (session) => {
      const opts = session ? { session } : {};
      const orderDoc = await findOrderDocByParam(req.params.id, session);
      if (!orderDoc) {
        throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      }

      const currentStatus = normalizeOrderStatus(orderDoc.orderStatus, orderDoc.paymentStatus);

      if (currentStatus === ORDER_STATUS.CANCELLED || currentStatus === ORDER_STATUS.REJECTED) {
        throw Object.assign(new Error(`${currentStatus} orders cannot be modified.`), {
          statusCode: 409,
        });
      }
      if (currentStatus === ORDER_STATUS.SERVED) {
        throw Object.assign(new Error('Completed/Served orders cannot change status.'), {
          statusCode: 409,
        });
      }

      const now = new Date();

      if (targetStatus === ORDER_STATUS.ACCEPTED) {
        if (![ORDER_STATUS.NEW, ORDER_STATUS.PENDING].includes(currentStatus)) {
          throw Object.assign(
            new Error(`Order ${orderDoc.orderCode} is already ${currentStatus}.`),
            { statusCode: 409 }
          );
        }
        orderDoc.adminReceivedAt = orderDoc.adminReceivedAt || now;
        orderDoc.acceptedAt = orderDoc.acceptedAt || now;
        orderDoc.kitchenSentAt = orderDoc.kitchenSentAt || orderDoc.acceptedAt || now;
        orderDoc.acceptedByAdminId =
          orderDoc.acceptedByAdminId || req.user?.adminId || 'ADMIN';
        if (Array.isArray(orderDoc.items)) {
          for (const it of orderDoc.items) {
            if (!it.itemStatus || it.itemStatus === ITEM_STATUS.PENDING) {
              it.itemStatus = ITEM_STATUS.CONFIRMED;
              it.confirmedAt = it.confirmedAt || now;
              it.confirmedBy = it.confirmedBy || req.user?.adminId || 'ADMIN';
            }
          }
          orderDoc.markModified('items');
        }
      }

      if (targetStatus === ORDER_STATUS.PREPARING) {
        if (currentStatus !== ORDER_STATUS.ACCEPTED) {
          throw Object.assign(new Error('Only ACCEPTED orders can move to PREPARING.'), {
            statusCode: 409,
          });
        }
        orderDoc.preparingAt = orderDoc.preparingAt || now;
        if (Array.isArray(orderDoc.items)) {
          for (const it of orderDoc.items) {
            const st = deriveOrderItemStatus(it, currentStatus);
            if (st === ITEM_STATUS.PENDING || st === ITEM_STATUS.CONFIRMED) {
              it.itemStatus = ITEM_STATUS.PREPARING;
              it.confirmedAt = it.confirmedAt || orderDoc.acceptedAt || now;
              it.preparingAt = it.preparingAt || now;
              it.preparingBy = it.preparingBy || req.user?.adminId || '';
            }
          }
          orderDoc.markModified('items');
        }
      }

      if (targetStatus === ORDER_STATUS.READY) {
        if (![ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING].includes(currentStatus)) {
          throw Object.assign(new Error('Only ACCEPTED or PREPARING orders can move to READY.'), {
            statusCode: 409,
          });
        }
        orderDoc.readyAt = orderDoc.readyAt || now;
        if (Array.isArray(orderDoc.items)) {
          for (const it of orderDoc.items) {
            const st = deriveOrderItemStatus(it, currentStatus);
            if (st === ITEM_STATUS.PENDING || st === ITEM_STATUS.CONFIRMED || st === ITEM_STATUS.PREPARING) {
              it.itemStatus = ITEM_STATUS.READY;
              it.confirmedAt = it.confirmedAt || orderDoc.acceptedAt || now;
              it.preparingAt = it.preparingAt || now;
              it.kitchenReadyAt = it.kitchenReadyAt || now;
              it.readyBy = it.readyBy || req.user?.adminId || '';
            }
          }
          orderDoc.markModified('items');
        }
      }

      const txCreatedAlerts = [];
      const txResolvedAlerts = [];

      if (targetStatus === ORDER_STATUS.SERVED) {
        if (!CHEF_VISIBLE_STATUSES.includes(currentStatus)) {
          throw Object.assign(
            new Error('Order must be accepted by Admin before it can be marked served/completed.'),
            { statusCode: 409 }
          );
        }
        orderDoc.servedAt = orderDoc.servedAt || now;
        orderDoc.completedAt = orderDoc.completedAt || now;
        orderDoc.servedByWaiterId = orderDoc.servedByWaiterId || req.user?.adminId || '';
        if (Array.isArray(orderDoc.items)) {
          const itemDelayPromises = [];
          for (let i = 0; i < orderDoc.items.length; i += 1) {
            const it = orderDoc.items[i];
            const st = deriveOrderItemStatus(it, currentStatus);
            if (st !== ITEM_STATUS.CANCELLED && st !== ITEM_STATUS.SERVED) {
              it.itemStatus = ITEM_STATUS.SERVED;
              it.servedQuantity = Number(it.quantity || 1);
              it.preparingAt = it.preparingAt || now;
              it.kitchenReadyAt = it.kitchenReadyAt || now;
              it.servedAt = now;
              it.servedByWaiterId = it.servedByWaiterId || req.user?.adminId || '';
              it.servedByWaiterName = it.servedByWaiterName || req.user?.name || '';
              const waitMs = Math.max(0, now.getTime() - new Date(it.kitchenReadyAt).getTime());
              it.prepToServeDurationMs = waitMs;
              if (waitMs >= thresholdMinutes * 60 * 1000) {
                it.delayExceeded = true;
                it.delayDurationMs = waitMs;
              }
              itemDelayPromises.push(
                resolveItemDelayNotifications(
                  { orderId: orderDoc._id, itemKey: getStableOrderItemKey(it, i), servedAt: now },
                  null
                )
              );
            }
          }
          orderDoc.markModified('items');
          if (itemDelayPromises.length > 0) {
            const resolvedBatches = await Promise.all(itemDelayPromises);
            for (const batch of resolvedBatches) txResolvedAlerts.push(...batch);
          }
        }
      }

      if (targetStatus === ORDER_STATUS.REJECTED) {
        orderDoc.adminReceivedAt = orderDoc.adminReceivedAt || now;
        orderDoc.rejectedAt = now;
        orderDoc.rejectedReason = String(reason || '').trim().slice(0, 200);
        orderDoc.cancelledBy = 'ADMIN';
        if (Array.isArray(orderDoc.items)) {
          for (const it of orderDoc.items) {
            it.itemStatus = ITEM_STATUS.CANCELLED;
          }
          orderDoc.markModified('items');
        }
      }

      if (targetStatus === ORDER_STATUS.CANCELLED) {
        orderDoc.cancelledAt = now;
        orderDoc.cancelledBy = 'ADMIN';
        if (reason) {
          orderDoc.cancelledReason = String(reason).trim().slice(0, 200);
        }
        if (Array.isArray(orderDoc.items)) {
          for (const it of orderDoc.items) {
            it.itemStatus = ITEM_STATUS.CANCELLED;
          }
          orderDoc.markModified('items');
        }
      }

      orderDoc.orderStatus = targetStatus;
      await orderDoc.save(opts);

      if (targetStatus === ORDER_STATUS.SERVED) {
        const payAlertRes = await evaluateOrderSessionPaymentPending(orderDoc, { now, session });
        if (payAlertRes?.isNewlyCreated && payAlertRes.notification) {
          txCreatedAlerts.push(payAlertRes.notification);
        }
      } else if (targetStatus === ORDER_STATUS.REJECTED || targetStatus === ORDER_STATUS.CANCELLED) {
        const resolvedPay = await resolvePaymentPendingNotifications(
          { orderId: orderDoc._id, tableSessionId: orderDoc.tableSessionId, resolvedAt: now, reason: 'ORDER_CANCELLED' },
          session
        );
        txResolvedAlerts.push(...resolvedPay);
      }

      let released = false;
      if (targetStatus === ORDER_STATUS.REJECTED || targetStatus === ORDER_STATUS.CANCELLED) {
        released = await releaseCouponUsageForOrderInTx(orderDoc, session);
        if (orderDoc.customer) {
          await recalculateCustomerTotals(orderDoc.customer, session);
        }
        if (orderDoc.billGroup) {
          await recalculateBillGroupTotals(orderDoc.billGroup, { session });
        }
        if (orderDoc.tableSession) {
          await recalculateTableSessionTotals(orderDoc.tableSession, { session });
        }
      }

      let syncRes = null;
      const didRecalcSession =
        (targetStatus === ORDER_STATUS.REJECTED || targetStatus === ORDER_STATUS.CANCELLED) &&
        Boolean(orderDoc.tableSession);
      if (orderDoc.tableNumber) {
        syncRes = await refreshTableOccupancy(orderDoc.tableNumber, session, req.user, {
          skipSessionRecalc: didRecalcSession,
        });
      }

      return {
        updatedDoc: orderDoc.toObject(),
        releasedCoupon: released,
        rawTable: orderDoc.tableNumber,
        rawCustomerId: orderDoc.customer ? String(orderDoc.customer) : null,
        releasedTable: Boolean(syncRes?.releasedAssignment),
        txCreatedAlerts,
        txResolvedAlerts,
        prevOrderStatus: currentStatus,
      };
    }
  );

  recordAuditLogAsync({
    actor: req.user,
    action: 'ORDER_STATUS_UPDATED',
    entityType: 'ORDER',
    entityId: String(updatedDoc._id),
    summary: `Order ${updatedDoc.orderCode} transitioned ${prevOrderStatus} -> ${targetStatus}`,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: Boolean(releasedTable) });

  for (const al of txCreatedAlerts) {
    emitNotificationRealtime(al, 'notification:created');
  }
  for (const al of txResolvedAlerts) {
    emitNotificationRealtime(al, 'notification:updated');
  }

  if (releasedCoupon) {
    emitRoleEvent(['ADMIN'], 'coupon:updated', {
      action: 'released',
      orderId: String(updatedDoc._id),
    });
  }
  if (rawCustomerId && [ORDER_STATUS.REJECTED, ORDER_STATUS.CANCELLED].includes(targetStatus)) {
    emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: rawCustomerId });
  }

  const sanitized = sanitizeOrderForResponse(updatedDoc);
  syncOrderRealtimeEvents(updatedDoc);
  if (rawTable) {
    emitRealtimeEvent('table:updated', { tableNumber: rawTable });
    emitRoleEvent(['ADMIN', 'WAITER'], 'table:session:updated', {
      tableNumber: rawTable,
      sessionClosed: Boolean(releasedTable),
    });
    if (releasedTable && updatedDoc.assignedWaiter) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:table:closed', {
        tableNumber: rawTable,
        orderCode: updatedDoc.orderCode,
      });
    }
  }
  if (updatedDoc.assignedWaiter) {
    if (targetStatus === ORDER_STATUS.ACCEPTED) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:order:confirmed', {
        orderId: String(updatedDoc._id),
        orderCode: updatedDoc.orderCode,
        tableNumber: updatedDoc.tableNumber,
        acceptedAt: updatedDoc.acceptedAt,
        kitchenSentAt: updatedDoc.kitchenSentAt,
      });
    } else if (targetStatus === ORDER_STATUS.REJECTED) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:order:rejected', {
        orderId: String(updatedDoc._id),
        orderCode: updatedDoc.orderCode,
        tableNumber: updatedDoc.tableNumber,
        rejectedAt: updatedDoc.rejectedAt,
        rejectedReason: updatedDoc.rejectedReason || '',
      });
    }
  }

  return sendSuccess(
    res,
    sanitized,
    `Order ${sanitized.orderCode} updated to ${sanitized.orderStatus}.`
  );
});

export function resolveOrderItemIndex(orderDoc, itemParam) {
  const key = String(itemParam || '').trim();
  const items = orderDoc?.items || [];
  if (!key || items.length === 0) return -1;

  let idx = items.findIndex((it) => it.itemId && String(it.itemId) === key);
  if (idx >= 0) return idx;

  idx = items.findIndex((it) => it._id && String(it._id) === key);
  if (idx >= 0) return idx;

  const idxMatch = /^idx-(\d+)$/.exec(key);
  if (idxMatch) {
    const num = Number(idxMatch[1]);
    if (Number.isInteger(num) && num >= 0 && num < items.length) return num;
  }

  idx = items.findIndex(
    (it) => String(it.productId || '') === key || String(it.product || '') === key
  );
  if (idx >= 0) return idx;

  if (/^\d+$/.test(key)) {
    const num = Number(key);
    if (Number.isInteger(num) && num >= 0 && num < items.length) return num;
  }
  return -1;
}

export async function serveOrderItemCore({
  orderIdParam,
  itemParam,
  quantity = null,
  actorUser,
  enforceWaiterOwnership = false,
}) {
  const thresholdMinutes = await getServingDelayThresholdMinutes(null);
  const { updatedDoc, itemServed, txCreatedAlerts, txResolvedAlerts, releasedTable, auditSummary } =
    await withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      const orderDoc = await findOrderDocByParam(orderIdParam, session);
      if (!orderDoc) {
        throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      }

      const currentStatus = normalizeOrderStatus(orderDoc.orderStatus, orderDoc.paymentStatus);
      if (
        currentStatus === ORDER_STATUS.CANCELLED ||
        currentStatus === ORDER_STATUS.REJECTED ||
        orderDoc.sessionClosedAt
      ) {
        throw Object.assign(new Error(`Cannot modify items on closed/cancelled order ${orderDoc.orderCode}.`), {
          statusCode: 409,
        });
      }

      if (enforceWaiterOwnership && actorUser?.role !== 'ADMIN') {
        if (!orderDoc.tableNumber) {
          throw Object.assign(new Error('Only dining table items can be served by waiter.'), {
            statusCode: 400,
          });
        }
        const tableDoc = await Table.findOne({ tableNumber: orderDoc.tableNumber })
          .select('assignedWaiter assignedWaiterName')
          .session(session)
          .lean();

        const isAssignedWaiter =
          tableDoc?.assignedWaiter && String(tableDoc.assignedWaiter) === String(actorUser.id);
        const isOrderOwnerWaiter =
          orderDoc.assignedWaiter && String(orderDoc.assignedWaiter) === String(actorUser.id);

        if (!isAssignedWaiter && !isOrderOwnerWaiter) {
          throw Object.assign(
            new Error('Forbidden: You are not assigned to this table.'),
            { statusCode: 403 }
          );
        }
      }

      const itemIndex = resolveOrderItemIndex(orderDoc, itemParam);
      if (itemIndex < 0) {
        throw Object.assign(new Error('Food item not found on this order.'), { statusCode: 404 });
      }

      const item = orderDoc.items[itemIndex];
      const itemStatus = deriveOrderItemStatus(item, currentStatus);
      if (itemStatus === ITEM_STATUS.CANCELLED) {
        throw Object.assign(new Error(`${item.productName} is cancelled.`), { statusCode: 409 });
      }
      if (itemStatus === ITEM_STATUS.SERVED) {
        throw Object.assign(new Error(`${item.productName} has already been marked Served.`), {
          statusCode: 409,
        });
      }
      if (itemStatus !== ITEM_STATUS.READY && actorUser?.role !== 'ADMIN') {
        throw Object.assign(
          new Error(`${item.productName} must be marked Ready by Kitchen before serving.`),
          { statusCode: 409 }
        );
      }

      const totalQty = Math.max(1, Number(item.quantity || 1));
      const alreadyServed = Math.min(totalQty, Math.max(0, Number(item.servedQuantity || 0)));
      const remainingQty = totalQty - alreadyServed;
      if (remainingQty <= 0) {
        throw Object.assign(new Error(`${item.productName} has already been fully served.`), {
          statusCode: 409,
        });
      }

      const requestedQty = quantity === null || quantity === undefined ? remainingQty : Number(quantity);
      if (!Number.isInteger(requestedQty) || requestedQty < 1 || requestedQty > remainingQty) {
        throw Object.assign(
          new Error(`Serve quantity must be between 1 and ${remainingQty}.`),
          { statusCode: 400 }
        );
      }

      const now = new Date();
      const nextServedQty = alreadyServed + requestedQty;

      item.preparingAt = item.preparingAt || orderDoc.preparingAt || now;
      item.kitchenReadyAt = item.kitchenReadyAt || orderDoc.readyAt || now;
      item.servedQuantity = nextServedQty;
      item.servedByWaiterId = actorUser?.adminId || '';
      item.servedByWaiterName = actorUser?.name || '';

      const txResolvedAlerts = [];
      const txCreatedAlerts = [];

      if (nextServedQty >= totalQty) {
        item.itemStatus = ITEM_STATUS.SERVED;
        item.servedAt = now;
        const readyMs = new Date(item.kitchenReadyAt).getTime();
        const waitMs = Number.isFinite(readyMs) ? Math.max(0, now.getTime() - readyMs) : 0;
        item.prepToServeDurationMs = waitMs;
        if (waitMs >= thresholdMinutes * 60 * 1000) {
          item.delayExceeded = true;
          item.delayDurationMs = waitMs;
        }

        const resolvedDelay = await resolveItemDelayNotifications(
          {
            orderId: orderDoc._id,
            itemKey: getStableOrderItemKey(item, itemIndex),
            servedAt: now,
          },
          session
        );
        txResolvedAlerts.push(...resolvedDelay);
      }

      const nextParentStatus = deriveParentOrderStatusFromItems(orderDoc.items, currentStatus);
      orderDoc.orderStatus = nextParentStatus;
      if (nextParentStatus === ORDER_STATUS.SERVED) {
        orderDoc.servedAt = orderDoc.servedAt || now;
        orderDoc.completedAt = orderDoc.completedAt || now;
        orderDoc.servedByWaiterId = orderDoc.servedByWaiterId || actorUser?.adminId || '';
      }

      orderDoc.markModified('items');
      await orderDoc.save(opts);

      let releasedTable = false;
      if (orderDoc.tableNumber) {
        const tblRes = await refreshTableOccupancy(orderDoc.tableNumber, session, actorUser);
        releasedTable = Boolean(tblRes?.releasedAssignment);
      }

      if (nextParentStatus === ORDER_STATUS.SERVED && !releasedTable) {
        const payAlertRes = await evaluateOrderSessionPaymentPending(orderDoc, { now, session });
        if (payAlertRes?.isNewlyCreated && payAlertRes.notification) {
          txCreatedAlerts.push(payAlertRes.notification);
        }
      }

      return {
        updatedDoc: orderDoc.toObject(),
        itemServed: sanitizeOrderForResponse(orderDoc).items[itemIndex],
        txCreatedAlerts,
        txResolvedAlerts,
        releasedTable,
        auditSummary: `${actorUser?.role === 'ADMIN' ? 'Admin' : 'Waiter'} "${actorUser?.adminId}" served ${item.productName} (${nextServedQty}/${totalQty}) on ${orderDoc.orderCode}`,
      };
    });

  recordAuditLogAsync({
    actor: actorUser,
    action: 'ITEM_SERVED',
    entityType: 'ORDER',
    entityId: String(updatedDoc._id),
    summary: auditSummary,
  });

  await invalidateOperationalCaches();
  syncOrderRealtimeEvents(updatedDoc);
  for (const al of txResolvedAlerts) {
    emitNotificationRealtime(al, 'notification:updated');
  }
  for (const al of txCreatedAlerts) {
    emitNotificationRealtime(al, 'notification:created');
  }
  if (updatedDoc.tableNumber) {
    emitRealtimeEvent('table:updated', { tableNumber: updatedDoc.tableNumber });
    if (releasedTable && updatedDoc.assignedWaiter) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:table:closed', {
        tableNumber: updatedDoc.tableNumber,
      });
    }
  }

  return { updatedDoc, itemServed, releasedTable };
}

export const markOrderItemServedByAdmin = asyncHandler(async (req, res) => {
  const { updatedDoc, itemServed } = await serveOrderItemCore({
    orderIdParam: req.params.id,
    itemParam: req.params.itemId,
    quantity: req.body?.quantity ?? null,
    actorUser: req.user,
    enforceWaiterOwnership: false,
  });
  return sendSuccess(
    res,
    { order: sanitizeOrderForResponse(updatedDoc), item: itemServed },
    `${itemServed.productName} updated (${itemServed.servedQuantity}/${itemServed.quantity} served).`
  );
});

export const updateKitchenOrderItemStatus = asyncHandler(async (req, res) => {
  const targetStatus = String(req.body?.status || req.body?.orderStatus || '')
    .trim()
    .toUpperCase();
  if (![ITEM_STATUS.PREPARING, ITEM_STATUS.READY].includes(targetStatus)) {
    return sendError(
      res,
      'Forbidden: Kitchen can only set individual items to PREPARING or READY.',
      403
    );
  }

  const rawItemIdentifier =
    req.params?.itemId ??
    req.body?.itemId ??
    (req.body?.itemIndex !== undefined && req.body?.itemIndex !== null
      ? `idx-${req.body.itemIndex}`
      : '');
  const resolvedIdentifier = String(rawItemIdentifier || '').trim();
  if (!resolvedIdentifier || resolvedIdentifier === 'null' || resolvedIdentifier === 'undefined') {
    return sendError(res, 'Food item identifier (itemId or itemIndex) is required.', 400);
  }

  const orderDoc = await measureDbCall(() => findOrderDocByParam(req.params.id));
  if (!orderDoc) {
    return sendError(res, 'Order not found.', 404);
  }

  const currentStatus = normalizeOrderStatus(orderDoc.orderStatus, orderDoc.paymentStatus);
  if (!isKitchenVisibleStatus(currentStatus)) {
    return sendError(res, 'Forbidden: Chef can only update items in accepted kitchen orders.', 403);
  }

  const itemIndex = resolveOrderItemIndex(orderDoc, resolvedIdentifier);
  if (itemIndex < 0) {
    return sendError(res, 'Food item not found on this order.', 404);
  }

  const item = orderDoc.items[itemIndex];
  const currentItemStatus = deriveOrderItemStatus(item, currentStatus);
  if (currentItemStatus === ITEM_STATUS.CANCELLED || currentItemStatus === ITEM_STATUS.SERVED) {
    return sendError(res, `${item.productName} is already ${currentItemStatus}.`, 409);
  }

  const now = new Date();
  let becameReady = false;
  orderDoc.chefReceivedAt = orderDoc.chefReceivedAt || now;

  if (targetStatus === ITEM_STATUS.PREPARING) {
    if (currentItemStatus === ITEM_STATUS.READY) {
      return sendError(res, `${item.productName} is already marked READY.`, 409);
    }
    item.itemStatus = ITEM_STATUS.PREPARING;
    item.confirmedAt = item.confirmedAt || orderDoc.acceptedAt || now;
    item.preparingAt = item.preparingAt || now;
    item.preparingBy = item.preparingBy || req.user?.adminId || '';
    orderDoc.preparingAt = orderDoc.preparingAt || now;
  } else if (targetStatus === ITEM_STATUS.READY) {
    if (currentItemStatus !== ITEM_STATUS.READY) {
      becameReady = true;
    }
    item.itemStatus = ITEM_STATUS.READY;
    item.confirmedAt = item.confirmedAt || orderDoc.acceptedAt || now;
    item.preparingAt = item.preparingAt || now;
    item.preparingBy = item.preparingBy || req.user?.adminId || '';
    item.kitchenReadyAt = item.kitchenReadyAt || now;
    item.readyBy = item.readyBy || req.user?.adminId || '';
    item.delayAlertTriggeredAt = null;
    item.delayExceeded = false;
    orderDoc.preparingAt = orderDoc.preparingAt || now;
    orderDoc.readyAt = orderDoc.readyAt || now;
  }

  orderDoc.orderStatus = deriveParentOrderStatusFromItems(orderDoc.items, currentStatus);
  orderDoc.markModified('items');
  await measureDbCall(() => orderDoc.save());

  const updatedDoc = orderDoc.toObject();
  const kitchenOrder = sanitizeOrderForKitchen(updatedDoc);
  const updatedItem = kitchenOrder.items[itemIndex];

  recordAuditLogAsync({
    actor: req.user,
    action: `KITCHEN_ITEM_${targetStatus}`,
    entityType: 'ORDER',
    entityId: String(updatedDoc._id),
    summary: `Kitchen marked ${item.productName} on ${updatedDoc.orderCode} as ${targetStatus}`,
  });

  await invalidateOperationalCaches();
  syncOrderRealtimeEvents(updatedDoc);
  if (becameReady) {
    emitRoleEvent(['ADMIN'], 'admin:item:ready', {
      orderId: String(updatedDoc._id),
      orderCode: updatedDoc.orderCode,
      tableNumber: updatedDoc.tableNumber,
      item: updatedItem,
    });
    if (updatedDoc.assignedWaiter) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:item:ready', {
        orderId: String(updatedDoc._id),
        orderCode: updatedDoc.orderCode,
        tableNumber: updatedDoc.tableNumber,
        item: updatedItem,
      });
    }
  }

  return sendSuccess(
    res,
    { order: kitchenOrder, item: updatedItem, serverNow: new Date().toISOString() },
    `Kitchen updated ${updatedItem.productName} to ${updatedItem.itemStatus}.`
  );
});

export const updateKitchenOrderStatus = asyncHandler(async (req, res) => {
  const orderStatus = String(req.body?.orderStatus || req.body?.status || '')
    .trim()
    .toUpperCase();
  if (!CHEF_UPDATABLE_STATUSES.includes(orderStatus)) {
    return sendError(
      res,
      'Forbidden: Chef can only transition orders to PREPARING or READY.',
      403
    );
  }

  const orderDoc = await measureDbCall(() => findOrderDocByParam(req.params.id));
  if (!orderDoc) {
    return sendError(res, 'Order not found.', 404);
  }

  const currentStatus = normalizeOrderStatus(orderDoc.orderStatus, orderDoc.paymentStatus);

  if (!isKitchenVisibleStatus(currentStatus)) {
    return sendError(
      res,
      'Forbidden: Chef can only modify Admin-accepted orders in the active kitchen queue.',
      403
    );
  }
  if (orderStatus === ORDER_STATUS.PREPARING && currentStatus !== ORDER_STATUS.ACCEPTED) {
    return sendError(res, 'Only ACCEPTED orders can be marked PREPARING.', 409);
  }
  if (orderStatus === ORDER_STATUS.READY && currentStatus !== ORDER_STATUS.PREPARING) {
    return sendError(res, 'Only PREPARING orders can be marked READY.', 409);
  }

  const now = new Date();
  let becameReady = false;
  orderDoc.orderStatus = orderStatus;
  if (orderStatus === ORDER_STATUS.PREPARING) {
    orderDoc.preparingAt = orderDoc.preparingAt || now;
    if (Array.isArray(orderDoc.items)) {
      for (const it of orderDoc.items) {
        const curItemSt = deriveOrderItemStatus(it, currentStatus);
        if (curItemSt === ITEM_STATUS.PENDING || curItemSt === ITEM_STATUS.CONFIRMED) {
          it.itemStatus = ITEM_STATUS.PREPARING;
          it.confirmedAt = it.confirmedAt || orderDoc.acceptedAt || now;
          it.preparingAt = it.preparingAt || now;
          it.preparingBy = it.preparingBy || req.user?.adminId || '';
        }
      }
      orderDoc.markModified('items');
    }
  } else if (orderStatus === ORDER_STATUS.READY) {
    orderDoc.readyAt = orderDoc.readyAt || now;
    if (Array.isArray(orderDoc.items)) {
      for (const it of orderDoc.items) {
        const curItemSt = deriveOrderItemStatus(it, currentStatus);
        if (
          curItemSt === ITEM_STATUS.PENDING ||
          curItemSt === ITEM_STATUS.CONFIRMED ||
          curItemSt === ITEM_STATUS.PREPARING
        ) {
          it.itemStatus = ITEM_STATUS.READY;
          it.confirmedAt = it.confirmedAt || orderDoc.acceptedAt || now;
          it.preparingAt = it.preparingAt || now;
          it.kitchenReadyAt = it.kitchenReadyAt || now;
          it.readyBy = it.readyBy || req.user?.adminId || '';
          it.delayAlertTriggeredAt = null;
          it.delayExceeded = false;
          becameReady = true;
        }
      }
      orderDoc.markModified('items');
    }
  }

  await measureDbCall(() => orderDoc.save());

  const updatedDoc = orderDoc.toObject();
  const sanitizedKitchen = sanitizeOrderForKitchen(updatedDoc);
  await invalidateOperationalCaches();
  syncOrderRealtimeEvents(updatedDoc);
  if (becameReady && updatedDoc.assignedWaiter) {
    emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:item:ready', {
      orderId: String(updatedDoc._id),
      orderCode: updatedDoc.orderCode,
      tableNumber: updatedDoc.tableNumber,
    });
  }

  return sendSuccess(
    res,
    sanitizedKitchen,
    `Kitchen updated ${sanitizedKitchen.orderCode} to ${sanitizedKitchen.orderStatus}.`
  );
});

export const cancelOrderByCustomer = asyncHandler(async (req, res) => {
  const submittedToken =
    req.body?.cancellationToken || req.headers['x-cancellation-token'] || '';

  const { updatedDoc, releasedCoupon, rawTable, rawCustomerId, releasedTable = false, txCreatedAlerts = [], txResolvedAlerts = [] } = await withMongoTransaction(
    async (session) => {
      const opts = session ? { session } : {};
      const orderDoc = await findOrderDocByParam(req.params.id, session, {
        includeCancelToken: true,
      });
      if (!orderDoc) {
        throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      }

      if (!verifyCancellationToken(submittedToken, orderDoc.cancellationTokenHash)) {
        throw Object.assign(
          new Error('Valid cancellation token is required to cancel this order.'),
          { statusCode: 403 }
        );
      }

      const currentStatus = normalizeOrderStatus(orderDoc.orderStatus, orderDoc.paymentStatus);
      if (currentStatus === ORDER_STATUS.CANCELLED || currentStatus === ORDER_STATUS.REJECTED) {
        throw Object.assign(new Error('This order has already been cancelled.'), {
          statusCode: 409,
        });
      }
      if (currentStatus === ORDER_STATUS.SERVED) {
        throw Object.assign(new Error('Served orders cannot be cancelled.'), { statusCode: 409 });
      }
      if (
        orderDoc.paymentStatus === PAYMENT_STATUS.PAID ||
        CHEF_VISIBLE_STATUSES.includes(currentStatus)
      ) {
        throw Object.assign(
          new Error('Please contact restaurant staff to cancel this accepted/paid order.'),
          { statusCode: 409 }
        );
      }

      orderDoc.orderStatus = ORDER_STATUS.CANCELLED;
      orderDoc.cancelledAt = new Date();
      orderDoc.cancelledBy = 'CUSTOMER';
      await orderDoc.save(opts);

      const released = await releaseCouponUsageForOrderInTx(orderDoc, session);
      if (orderDoc.customer) {
        await recalculateCustomerTotals(orderDoc.customer, session);
      }
      if (orderDoc.billGroup) {
        await recalculateBillGroupTotals(orderDoc.billGroup, { session });
      }
      if (orderDoc.tableSession) {
        await recalculateTableSessionTotals(orderDoc.tableSession, { session });
      }
      if (orderDoc.tableNumber) {
        await refreshTableOccupancy(orderDoc.tableNumber, session, req.user);
      }

      return {
        updatedDoc: orderDoc.toObject(),
        releasedCoupon: released,
        rawTable: orderDoc.tableNumber,
        rawCustomerId: orderDoc.customer ? String(orderDoc.customer) : null,
      };
    }
  );

  if (releasedCoupon) {
    emitRoleEvent(['ADMIN'], 'coupon:updated', {
      action: 'released',
      orderId: String(updatedDoc._id),
    });
  }
  if (rawCustomerId) {
    emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: rawCustomerId });
  }

  const sanitizedPublic = sanitizeOrderForPublic(updatedDoc);
  syncOrderRealtimeEvents(updatedDoc);
  await invalidateOperationalCaches();
  if (rawTable) {
    emitRealtimeEvent('table:updated', { tableNumber: rawTable });
  }

  return sendSuccess(res, sanitizedPublic, `Order ${sanitizedPublic.orderCode} has been cancelled.`);
});

export const validateDiningTableQr = asyncHandler(async (req, res) => {
  if (req.query?.t && !req.query?.ct && !req.query?.qr) {
    throw Object.assign(new Error('This QR code is available for authorized staff only.'), {
      statusCode: 403,
      qrStatus: 'WAITER_ONLY',
    });
  }
  const rawQrInput = req.query?.qr || req.query?.ct || '';
  const tableNumberParam = req.query?.table ?? null;
  const result = await validateCustomerDiningQr({
    rawQrInput,
    tableNumberParam,
    recordScan: true,
  });
  return sendSuccess(res, result, `Table 0${result.tableNumber} dining QR verified.`);
});

export const listPublicActiveTables = asyncHandler(async (_req, res) => {
  const cached = await cacheGetJson('orders:public:active-tables');
  if (cached) {
    return sendSuccess(res, cached);
  }
  const activeTables = await measureDbCall(() =>
    Table.find({ isActive: { $ne: false } })
      .select('tableNumber tableName capacity')
      .sort({ tableNumber: 1 })
      .lean()
  );
  const payload = activeTables.map((t) => ({
    tableNumber: Number(t.tableNumber),
    tableName: String(t.tableName || ''),
    capacity: Number(t.capacity || 4),
  }));
  await cacheSetJson('orders:public:active-tables', payload, 30);
  return sendSuccess(res, payload);
});
