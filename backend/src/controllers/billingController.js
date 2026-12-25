import {
  deriveOrderItemStatus,
  ITEM_STATUS,
  normalizeOrderStatus,
  ORDER_STATUS,
} from '../constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';
import { withMongoTransaction } from '../config/db.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { Order } from '../models/Order.js';
import { TableSession } from '../models/TableSession.js';
import { TABLE_SESSION_STATUS } from '../constants/tables.js';
import { recordAuditLog } from '../services/auditService.js';
import { invalidateOperationalCaches } from '../services/catalogCacheService.js';
import { recalculateBillGroupTotals } from '../services/billGroupService.js';
import { recalculateTableSessionTotals } from '../services/tableSessionService.js';
import {
  emitNotificationRealtime,
  resolvePaymentPendingNotifications,
} from '../services/notificationService.js';
import { emitRealtimeEvent, emitRoleEvent, emitWaiterEvent } from '../services/socketService.js';
import { asyncHandler, sendSuccess } from '../utils/apiResponse.js';
import { roundCurrency } from '../utils/pricing.js';
import {
  findOrderDocByParam,
  refreshTableOccupancy,
  sanitizeOrderForResponse,
  syncOrderRealtimeEvents,
} from './orderController.js';

export const getBilling = asyncHandler(async (req, res) => {
  const safeLimit = Math.min(500, Math.max(25, Number(req.query?.limit) || 250));
  const rawOrders = await measureDbCall(() =>
    Order.find()
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit)
      .lean()
  );
  const orders = rawOrders.map(sanitizeOrderForResponse);

  let pendingCashTotal = 0;
  let pendingUpiTotal = 0;
  let paidTotal = 0;

  for (const o of orders) {
    if (o.orderStatus === ORDER_STATUS.CANCELLED || o.orderStatus === ORDER_STATUS.REJECTED) {
      continue;
    }
    const amt = Number(o.totalAmount || 0);
    if (o.paymentStatus === PAYMENT_STATUS.PAID) {
      paidTotal += amt;
    } else if (o.paymentStatus === PAYMENT_STATUS.PENDING) {
      if (o.paymentMethod === PAYMENT_METHODS.CASH) pendingCashTotal += amt;
      else if (o.paymentMethod === PAYMENT_METHODS.UPI) pendingUpiTotal += amt;
    }
  }
  pendingCashTotal = roundCurrency(pendingCashTotal);
  pendingUpiTotal = roundCurrency(pendingUpiTotal);
  paidTotal = roundCurrency(paidTotal);

  return sendSuccess(res, {
    orders,
    summary: {
      pendingCashTotal,
      pendingUpiTotal,
      paidTotal,
      settledCount: nonCancelled.filter((o) => o.paymentStatus === PAYMENT_STATUS.PAID).length,
    },
  });
});

export const markOrderPaymentPaid = asyncHandler(async (req, res) => {
  const { updatedDoc, rawTable, txResolvedAlerts = [], releasedTable = false } =
    await withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      const orderDoc = await findOrderDocByParam(req.params.orderId, session);
      if (!orderDoc) {
        throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      }

      const currentStatus = normalizeOrderStatus(orderDoc.orderStatus, orderDoc.paymentStatus);

      if (currentStatus === ORDER_STATUS.CANCELLED || currentStatus === ORDER_STATUS.REJECTED) {
        throw Object.assign(new Error(`${currentStatus} orders cannot be marked as paid.`), {
          statusCode: 400,
        });
      }

      if (orderDoc.paymentStatus === PAYMENT_STATUS.PAID) {
        throw Object.assign(
          new Error(`Payment for ${orderDoc.orderCode} is already marked PAID.`),
          { statusCode: 409 }
        );
      }

      const now = new Date();
      orderDoc.paymentStatus = PAYMENT_STATUS.PAID;
      orderDoc.paidAt = orderDoc.paidAt || now;
      orderDoc.paidByAdminId = req.user?.adminId || 'ADMIN';
      orderDoc.paidByName = req.user?.billingDisplayName || req.user?.name || req.user?.adminId || 'Admin';

      const activeItems = (orderDoc.items || []).filter(
        (it) => deriveOrderItemStatus(it, currentStatus) !== ITEM_STATUS.CANCELLED
      );
      const allItemsServed =
        currentStatus === ORDER_STATUS.SERVED ||
        currentStatus === ORDER_STATUS.COMPLETED ||
        (activeItems.length > 0 &&
          activeItems.every((it) => deriveOrderItemStatus(it, currentStatus) === ITEM_STATUS.SERVED));

      if (allItemsServed && !orderDoc.sessionClosedAt) {
        orderDoc.sessionClosedAt = now;
        orderDoc.closedByRole = 'ADMIN';
        orderDoc.closedByWaiterId = req.user?.adminId || 'ADMIN';
      }

      await orderDoc.save(opts);

      if (orderDoc.billGroup) {
        await recalculateBillGroupTotals(orderDoc.billGroup, { session, now });
      }

      if (orderDoc.tableSession) {
        const updatedSession = await recalculateTableSessionTotals(orderDoc.tableSession, {
          session,
          now,
        });
        if (
          updatedSession &&
          updatedSession.status === TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT &&
          Number(updatedSession.pendingAmount || 0) <= 0
        ) {
          updatedSession.status = TABLE_SESSION_STATUS.CLOSED;
          updatedSession.closedAt = updatedSession.closedAt || now;
          updatedSession.settledAt = now;
          updatedSession.settledById = req.user?.adminId || 'ADMIN';
          updatedSession.settledByName = req.user?.name || 'Admin';
          await updatedSession.save(opts);
        }
      }

      let releasedTable = false;
      if (orderDoc.tableNumber) {
        const tblRes = await refreshTableOccupancy(orderDoc.tableNumber, session, req.user);
        releasedTable = Boolean(tblRes?.releasedAssignment);
      }

      const resolvedAlerts = await resolvePaymentPendingNotifications(
        {
          orderId: orderDoc._id,
          tableSessionId: orderDoc.tableSessionId,
          resolvedAt: now,
          reason: 'PAYMENT_VERIFIED',
        },
        session
      );

      await recordAuditLog(
        {
          actor: req.user,
          action: 'PAYMENT_SETTLED',
          entityType: 'ORDER',
          entityId: String(orderDoc._id),
          summary: `Marked payment PAID for order ${orderDoc.orderCode} (₹${orderDoc.totalAmount})`,
        },
        session
      );

      return {
        updatedDoc: orderDoc.toObject(),
        rawTable: orderDoc.tableNumber,
        txResolvedAlerts: resolvedAlerts,
        releasedTable,
      };
    });

  await invalidateOperationalCaches({ includeWaiterAccess: Boolean(releasedTable) });
  const updated = sanitizeOrderForResponse(updatedDoc);
  syncOrderRealtimeEvents(updatedDoc);
  for (const al of txResolvedAlerts) {
    emitNotificationRealtime(al, 'notification:updated');
  }
  if (rawTable) {
    emitRealtimeEvent('table:updated', { tableNumber: rawTable });
    emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
      tableNumber: rawTable,
      paymentVerified: true,
      sessionClosed: releasedTable || Boolean(updated.sessionClosedAt),
    });
    if (updated.billGroupId) {
      emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
        tableNumber: rawTable,
        billGroupId: updated.billGroupId,
      });
    }
    if ((releasedTable || updated.sessionClosedAt) && updatedDoc.assignedWaiter) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:table:closed', {
        tableNumber: rawTable,
        orderCode: updated.orderCode,
      });
    }
  }

  return sendSuccess(
    res,
    updated,
    `Payment confirmed for ${updated.orderCode}. ${releasedTable || updated.sessionClosedAt ? 'Table closed cleanly.' : `Order is ${updated.orderStatus}.`}`
  );
});
