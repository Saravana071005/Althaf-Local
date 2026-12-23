import mongoose from 'mongoose';
import {
  deriveOrderItemStatus,
  ITEM_STATUS,
  ORDER_STATUS,
} from '../constants/orderStatus.js';
import { PAYMENT_STATUS } from '../constants/payment.js';
import { TABLE_COUNT } from '../constants/tables.js';
import { withMongoTransaction } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Order } from '../models/Order.js';
import { BillGroup } from '../models/BillGroup.js';
import { Product } from '../models/Product.js';
import { Table } from '../models/Table.js';
import { TableSession } from '../models/TableSession.js';
import { TABLE_SESSION_STATUS } from '../constants/tables.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import {
  getCachedWaiterMenu,
  invalidateOperationalCaches,
} from '../services/catalogCacheService.js';
import { releaseCouponUsageForOrderInTx } from '../services/couponService.js';
import { recalculateCustomerTotals } from '../services/customerService.js';
import {
  emitNotificationRealtime,
  evaluateDelayAndPaymentNotifications,
  evaluateOrderSessionPaymentPending,
  getServingDelayThresholdMinutes,
  getStableOrderItemKey,
  listScopedNotifications,
  resolveItemDelayNotifications,
  resolvePaymentPendingNotifications,
  scheduleBackgroundDelaySweep,
} from '../services/notificationService.js';
import { emitRealtimeEvent, emitRoleEvent, emitWaiterEvent } from '../services/socketService.js';
import {
  buildMonitoringPayload,
  closeWaiterTableSession,
  computeTableCurrentStatus,
  ensureWaiterTableDailyAccess,
  getRestaurantBusinessContext,
  listAuthorizedTablesTodayMap,
  lookupPublicQrNotice,
  scanWaiterQrAndAssignTable,
  syncTableStateDoc,
} from '../services/tableQrService.js';
import {
  formatTableSessionSummary,
  releaseTableWithPendingPayment,
} from '../services/tableSessionService.js';
import {
  buildSeatsMap,
  createBillGroupForTable,
  formatBillGroupSummary,
  moveSeatBetweenBillGroups,
  recalculateBillGroupTotals,
} from '../services/billGroupService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { evaluateProductOffer } from '../utils/pricing.js';
import {
  executeCreateOrderCore,
  findOrderDocByParam,
  sanitizeOrderForKitchen,
  sanitizeOrderForResponse,
  serveOrderItemCore,
  syncOrderRealtimeEvents,
} from './orderController.js';

function buildBillGroupMetaFromList(groups = []) {
  const byObjectId = new Map();
  const byCodeId = new Map();
  const countBySessionId = new Map();
  const sessionGroupSets = new Map();

  for (const bg of groups || []) {
    if (!bg) continue;
    const objId = String(bg._id || bg.id || '');
    const bgId = String(bg.billGroupId || '');
    const sessId = String(bg.sessionId || '');
    if (objId) byObjectId.set(objId, bg);
    if (bgId) byCodeId.set(bgId, bg);
    if (sessId) {
      if (!sessionGroupSets.has(sessId)) sessionGroupSets.set(sessId, new Set());
      sessionGroupSets.get(sessId).add(objId || bgId);
    }
  }
  for (const [sessId, idSet] of sessionGroupSets.entries()) {
    countBySessionId.set(sessId, idSet.size);
  }

  return { byObjectId, byCodeId, countBySessionId };
}

async function resolveBillGroupMetaForOrders(orderDocs = [], preloadedTables = []) {
  const seedGroups = [];
  for (const tbl of preloadedTables || []) {
    for (const bg of tbl.billGroups || []) {
      seedGroups.push(bg);
    }
  }

  const seedMeta = buildBillGroupMetaFromList(seedGroups);
  const missingSessionIds = new Set();
  const missingGroupObjIds = new Set();
  const missingGroupCodeIds = new Set();

  for (const ord of orderDocs || []) {
    if (!ord) continue;
    const sessId = ord.tableSession ? String(ord.tableSession._id || ord.tableSession) : '';
    const bgObjId = ord.billGroup ? String(ord.billGroup._id || ord.billGroup) : '';
    const bgCodeId = String(ord.billGroupId || '');
    if (sessId && !seedMeta.countBySessionId.has(sessId) && mongoose.Types.ObjectId.isValid(sessId)) {
      missingSessionIds.add(sessId);
    }
    if (bgObjId && !seedMeta.byObjectId.has(bgObjId) && mongoose.Types.ObjectId.isValid(bgObjId)) {
      missingGroupObjIds.add(bgObjId);
    } else if (bgCodeId && !seedMeta.byCodeId.has(bgCodeId)) {
      missingGroupCodeIds.add(bgCodeId);
    }
  }

  if (missingSessionIds.size === 0 && missingGroupObjIds.size === 0 && missingGroupCodeIds.size === 0) {
    return seedMeta;
  }

  const orClauses = [];
  if (missingSessionIds.size > 0) {
    orClauses.push({
      sessionId: { $in: Array.from(missingSessionIds).map((id) => new mongoose.Types.ObjectId(id)) },
    });
  }
  if (missingGroupObjIds.size > 0) {
    orClauses.push({
      _id: { $in: Array.from(missingGroupObjIds).map((id) => new mongoose.Types.ObjectId(id)) },
    });
  }
  if (missingGroupCodeIds.size > 0) {
    orClauses.push({
      billGroupId: { $in: Array.from(missingGroupCodeIds) },
    });
  }

  const extraGroups = await BillGroup.find({ $or: orClauses })
    .select('_id billGroupId groupCode groupName sessionId seatIds status paymentStatus')
    .lean();

  const extraSessIds = Array.from(
    new Set(
      extraGroups
        .map((g) => (g.sessionId ? String(g.sessionId) : ''))
        .filter((sid) => sid && !missingSessionIds.has(sid) && !seedMeta.countBySessionId.has(sid) && mongoose.Types.ObjectId.isValid(sid))
    )
  );
  let siblingGroups = [];
  if (extraSessIds.length > 0) {
    siblingGroups = await BillGroup.find({
      sessionId: { $in: extraSessIds.map((id) => new mongoose.Types.ObjectId(id)) },
    })
      .select('_id billGroupId groupCode groupName sessionId seatIds status paymentStatus')
      .lean();
  }

  return buildBillGroupMetaFromList([...seedGroups, ...extraGroups, ...siblingGroups]);
}

function sanitizeOrderForWaiter(doc, meta = null) {
  const base = sanitizeOrderForResponse(doc);
  if (!base) return null;

  const bgDoc =
    meta?.byObjectId?.get(String(base.billGroup || '')) ||
    meta?.byCodeId?.get(String(base.billGroupId || '')) ||
    null;

  if (bgDoc) {
    base.billGroup = String(bgDoc._id || bgDoc.id || base.billGroup || '');
    base.billGroupId = bgDoc.billGroupId || base.billGroupId || '';
    base.billGroupName = bgDoc.groupName || base.billGroupName || '';
    base.billGroupCode = bgDoc.groupCode || '';
    if (Array.isArray(bgDoc.seatIds) && bgDoc.seatIds.length > 0) {
      base.seatIds = bgDoc.seatIds;
    }
  } else {
    base.billGroupCode = base.billGroupCode || '';
  }

  const sessId = String(base.tableSession || bgDoc?.sessionId || '');
  const countFromMeta = sessId ? Number(meta?.countBySessionId?.get(sessId) || 0) : 0;
  const fallbackCount = Number(meta?.sessionBillGroupCount || 0);
  const resolvedGroupCount =
    countFromMeta || fallbackCount || (bgDoc || base.billGroup || base.billGroupId ? 1 : 0);

  base.sessionBillGroupCount = resolvedGroupCount;
  base.isSplitBill = Boolean(
    base.tableNumber &&
      (resolvedGroupCount > 1 ||
        (base.billGroupCode && String(base.billGroupCode).toUpperCase() !== 'A'))
  );

  const isUnpaid = doc?.paymentStatus !== PAYMENT_STATUS.PAID;
  const activeItems = (base.items || []).filter((it) => it.itemStatus !== ITEM_STATUS.CANCELLED);
  const allItemsServed =
    activeItems.length > 0 && activeItems.every((it) => it.itemStatus === ITEM_STATUS.SERVED);
  base.awaitingPayment = Boolean(
    isUnpaid && (allItemsServed || base.orderStatus === ORDER_STATUS.SERVED) && !base.sessionClosedAt
  );
  // Waiters never access customer phone/PII or payment method/status collection data
  delete base.customer;
  delete base.customerMobile;
  delete base.paymentMethod;
  delete base.paymentStatus;
  return base;
}

export const getPublicQrNotice = asyncHandler(async (req, res) => {
  const tokenParam = req.query?.t || req.query?.token || req.params?.token || '';
  const notice = await lookupPublicQrNotice(tokenParam);
  return sendSuccess(res, notice, notice.message);
});

export const scanWaiterTableQr = asyncHandler(async (req, res) => {
  const { token, qrValue, url, overrideAssignment } = req.body || {};
  const rawInput = token || qrValue || url || '';

  const scanRes = await scanWaiterQrAndAssignTable({
    rawQrInput: rawInput,
    waiterUser: req.user,
    overrideAssignment: Boolean(overrideAssignment),
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  emitRealtimeEvent('table:updated', { tableNumber: scanRes.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: scanRes.tableNumber,
  });

  return sendSuccess(
    res,
    {
      tableNumber: scanRes.tableNumber,
      reentry: scanRes.reentry,
      redirectPath: `/table/${scanRes.tableNumber}`,
      assignment: scanRes.assignment,
    },
    scanRes.reentry
      ? `Table 0${scanRes.tableNumber} verified.`
      : `Assigned to Table 0${scanRes.tableNumber}.`
  );
});

export const selectWaiterTable = asyncHandler(async (req, res) => {
  const tableNumber = Number(req.params.tableNumber);
  const includeMenu =
    String(req.query?.includeMenu || '') === '1' ||
    String(req.query?.includeMenu || '').toLowerCase() === 'true' ||
    Boolean(req.body?.includeMenu);

  const access = await ensureWaiterTableDailyAccess({
    waiterUser: req.user,
    tableNumber,
    allowUnassignedClaim: true,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  emitRealtimeEvent('table:updated', { tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', { tableNumber });

  if (!includeMenu) {
    return sendSuccess(
      res,
      {
        tableNumber,
        businessDate: access.businessDate,
        newlyClaimed: Boolean(access.newlyClaimed),
        serverNow: new Date().toISOString(),
      },
      `Table 0${tableNumber} selected cleanly.`
    );
  }

  const [menu, activeRawOrders, openSession] = await Promise.all([
    getCachedWaiterMenu(),
    measureDbCall(() =>
      Order.find({
        tableNumber,
        sessionClosedAt: null,
        orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      })
        .sort({ createdAt: -1, _id: -1 })
        .limit(40)
        .lean()
    ),
    TableSession.findOne({
      tableNumber,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).lean(),
  ]);

  const rawBillGroups = openSession
    ? await BillGroup.find({ sessionId: openSession._id }).sort({ createdAt: 1, _id: 1 }).lean()
    : [];

  const sessionBillGroupMeta = buildBillGroupMetaFromList(rawBillGroups);
  const activeOrders = activeRawOrders
    .filter((o) => o.orderStatus !== ORDER_STATUS.SERVED || o.paymentStatus === PAYMENT_STATUS.PENDING)
    .map((o) => sanitizeOrderForWaiter(o, sessionBillGroupMeta));
  const allSessionWaiterOrders = openSession
    ? activeRawOrders
        .filter((o) => String(o.tableSession || '') === String(openSession._id))
        .map((o) => sanitizeOrderForWaiter(o, sessionBillGroupMeta))
    : activeOrders;

  const billGroups = rawBillGroups.map((bg) => {
    const idSet = new Set((bg.orderIds || []).map((id) => String(id)));
    const bgOrders = allSessionWaiterOrders.filter(
      (o) => String(o.billGroup || '') === String(bg._id) || idSet.has(String(o._id))
    );
    return formatBillGroupSummary(bg, bgOrders, { stripSensitivePaymentMeta: true });
  });

  const tableDoc = access.tableDoc;
  const seatCount = Math.max(1, Math.min(12, Number(tableDoc.capacity || openSession?.seatCount || 4)));
  const seats = buildSeatsMap(seatCount, rawBillGroups);
  const currentStatus = computeTableCurrentStatus(tableDoc, activeRawOrders, openSession);
  const currentSession = openSession
    ? formatTableSessionSummary(openSession, allSessionWaiterOrders, billGroups)
    : null;

  return sendSuccess(
    res,
    {
      tableNumber,
      businessDate: access.businessDate,
      timezone: access.timezone,
      newlyClaimed: Boolean(access.newlyClaimed),
      table: {
        _id: String(tableDoc._id),
        tableNumber,
        capacity: seatCount,
        seatCount,
        seats,
        billGroups,
        currentStatus,
        currentSessionId: openSession ? String(openSession._id) : null,
        currentSession,
        occupancyStatus: tableDoc.occupancyStatus,
        engagementStatus: tableDoc.engagementStatus,
        assignedWaiter: tableDoc.assignedWaiter
          ? {
              _id: String(tableDoc.assignedWaiter),
              waiterId: tableDoc.assignedWaiterId || '',
              name: tableDoc.assignedWaiterName || '',
            }
          : null,
        waiterScannedAt: tableDoc.waiterScannedAt || null,
        engagedAt: tableDoc.engagedAt || null,
        activeOrders,
      },
      seatCount,
      seats,
      billGroups,
      currentStatus,
      currentSession,
      activeOrders,
      recentOrders: activeOrders.slice(0, 15),
      categories: menu.categories,
      products: menu.products,
      serverNow: new Date().toISOString(),
    },
    `Table 0${tableNumber} selected cleanly.`
  );
});

export const listWaiterTables = asyncHandler(async (req, res) => {
  scheduleBackgroundDelaySweep();
  const isAdmin = req.user.role === 'ADMIN';
  const dashCacheKey = `waiter:dashboard:${req.user.role}:${String(req.user.id)}`;
  const cachedDash = await cacheGetJson(dashCacheKey);
  if (cachedDash) {
    return sendSuccess(res, {
      ...cachedDash,
      serverNow: new Date().toISOString(),
    });
  }

  const myOrderFilter = isAdmin
    ? { submittedByRole: 'WAITER', createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } }
    : {
        assignedWaiter: req.user.id,
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      };

  const { businessDate, timezone } = await getRestaurantBusinessContext();
  // Start of today's restaurant day (approx UTC window fallback adjusted by timezone offset)
  const tzOffsetNow = new Date(
    new Date().toLocaleString('en-US', { timeZone: timezone || 'Asia/Kolkata' })
  );
  const offsetDeltaMs = Date.now() - tzOffsetNow.getTime();
  const midnightLocal = new Date(tzOffsetNow);
  midnightLocal.setHours(0, 0, 0, 0);
  const todayStartUtc = new Date(midnightLocal.getTime() + offsetDeltaMs);

  const [
    servingDelayThresholdMinutes,
    authorizedTodaySet,
    payload,
    completedOrdersCount,
    notifications,
    myRecentOrders,
  ] = await Promise.all([
    getServingDelayThresholdMinutes(),
    isAdmin ? Promise.resolve(new Set()) : listAuthorizedTablesTodayMap(req.user.id),
    buildMonitoringPayload({
      includeWaiters: false,
      includeQrTokens: false,
      waiterUserId: null,
    }),
    measureDbCall(() =>
      Order.countDocuments({
        orderStatus: { $in: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] },
        createdAt: { $gte: todayStartUtc },
      })
    ),
    listScopedNotifications({ user: req.user, includeResolved: false, runSweep: false }).catch(
      () => []
    ),
    measureDbCall(() =>
      Order.find(myOrderFilter)
        .select(
          '_id orderCode orderType orderStatus paymentStatus paymentMethod tableNumber tableSessionId tableSession tableSessionCode billGroup billGroupId billGroupName seatIds items subtotal discountAmount totalAmount assignedWaiter assignedWaiterId assignedWaiterName customerName customerMobile submittedByRole submittedAt adminReceivedAt acceptedAt kitchenSentAt chefReceivedAt preparingAt readyAt servedAt rejectedAt rejectedReason cancelledReason cancelledBy sessionClosedAt createdAt updatedAt'
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(40)
        .lean()
    ),
  ]);

  const myOrdersBillGroupMeta = await resolveBillGroupMetaForOrders(myRecentOrders, payload.tables);

  const tables = payload.tables
    .filter((tbl) => tbl.isActive !== false)
    .map((tbl) => {
      const isDirectlyAssigned =
        tbl.assignedWaiter && String(tbl.assignedWaiter._id) === String(req.user.id);
      const isUnlockedIdle =
        isAdmin || (!tbl.assignedWaiter && authorizedTodaySet.has(Number(tbl.tableNumber)));
    const isMine = Boolean(isDirectlyAssigned || isUnlockedIdle);
    const isAuthorizedToday = Boolean(isAdmin || isDirectlyAssigned || authorizedTodaySet.has(Number(tbl.tableNumber)));

    if (isAdmin || isMine) {
      const tblGroupMeta = buildBillGroupMetaFromList(tbl.billGroups || []);
      const waiterOrders = tbl.activeOrders.map((o) => sanitizeOrderForWaiter(o, tblGroupMeta));
      const sanitizedGroups = (tbl.billGroups || []).map((bg) => ({
        ...bg,
        paymentMethod: undefined,
        settledById: undefined,
        settledByName: undefined,
        orders: (bg.orders || []).map((o) => sanitizeOrderForWaiter(o, tblGroupMeta)),
      }));
      return {
        ...tbl,
        isAssignedToMe: isMine,
        isAuthorizedToday,
        activeOrders: waiterOrders,
        billGroups: sanitizedGroups,
        currentSession: tbl.currentSession
          ? {
              ...tbl.currentSession,
              orders: waiterOrders,
              billGroups: sanitizedGroups,
            }
          : null,
      };
    }

    // Non-PII operational summary for all 6 Waiter Home cards (no customer phone/address exposed)
    const primaryOrder = (tbl.activeOrders || [])[0] || null;
    const activeGroupLabels = (tbl.billGroups || [])
      .filter((bg) => bg.status === 'ACTIVE' || bg.status === 'PAYMENT_PENDING')
      .map((bg) => bg.groupName)
      .filter(Boolean);
    return {
      _id: tbl._id,
      tableNumber: tbl.tableNumber,
      tableName: tbl.tableName || '',
      description: tbl.description || '',
      isActive: tbl.isActive !== false,
      capacity: tbl.capacity,
      seatCount: tbl.seatCount || tbl.capacity || 4,
      occupiedSeatsCount: (tbl.seats || []).filter((s) => s.status === 'OCCUPIED').length,
      currentStatus: tbl.currentStatus || 'AVAILABLE',
      releasedPendingCount: Number(tbl.releasedPendingCount || 0),
      occupancyStatus: tbl.occupancyStatus,
      engagementStatus: tbl.engagementStatus,
      assignedWaiter: tbl.assignedWaiter
        ? {
            waiterId: tbl.assignedWaiter.waiterId,
            name: tbl.assignedWaiter.name,
          }
        : null,
      sessionStartedAt: tbl.sessionStartedAt || null,
      engagedAt: tbl.engagedAt || null,
      orderCount: tbl.orderCount,
      activeOrders: [],
      primaryOrderCode: primaryOrder?.orderCode || '',
      primaryGroupLabel:
        activeGroupLabels[0] || primaryOrder?.billGroupName || '',
      isAssignedToMe: false,
      isAuthorizedToday,
    };
  });

  const dashPayload = {
    tables,
    myOrders: (myRecentOrders || []).map((o) => sanitizeOrderForWaiter(o, myOrdersBillGroupMeta)),
    businessDate,
    timezone,
    servingDelayThresholdMinutes,
    completedOrdersCount: Number(completedOrdersCount || 0),
    notifications,
    generatedAt: payload.generatedAt,
  };
  await cacheSetJson(dashCacheKey, dashPayload, 12);

  return sendSuccess(res, {
    ...dashPayload,
    serverNow: new Date().toISOString(),
  });
});

export const getWaiterTableDetails = asyncHandler(async (req, res) => {
  scheduleBackgroundDelaySweep();
  const tableNumber = Number(req.params.tableNumber);
  const directSelectFlag =
    String(req.query?.directSelect || '') === '1' ||
    String(req.query?.directSelect || '').toLowerCase() === 'true';
  const access = await ensureWaiterTableDailyAccess({
    waiterUser: req.user,
    tableNumber,
    allowUnassignedClaim: directSelectFlag,
  });
  const tableDoc = access.tableDoc;

  const [menu, activeRawOrders, openSession] = await Promise.all([
    getCachedWaiterMenu(),
    measureDbCall(() =>
      Order.find({
        tableNumber,
        sessionClosedAt: null,
        orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      })
        .sort({ createdAt: -1, _id: -1 })
        .limit(40)
        .lean()
    ),
    TableSession.findOne({
      tableNumber,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).lean(),
  ]);

  const rawBillGroups = openSession
    ? await BillGroup.find({ sessionId: openSession._id }).sort({ createdAt: 1, _id: 1 }).lean()
    : [];

  const sessionBillGroupMeta = buildBillGroupMetaFromList(rawBillGroups);
  const activeOrders = activeRawOrders
    .filter((o) => o.orderStatus !== ORDER_STATUS.SERVED || o.paymentStatus === PAYMENT_STATUS.PENDING)
    .map((o) => sanitizeOrderForWaiter(o, sessionBillGroupMeta));
  const allSessionWaiterOrders = openSession
    ? activeRawOrders
        .filter((o) => String(o.tableSession || '') === String(openSession._id))
        .map((o) => sanitizeOrderForWaiter(o, sessionBillGroupMeta))
    : activeOrders;

  const billGroups = rawBillGroups.map((bg) => {
    const idSet = new Set((bg.orderIds || []).map((id) => String(id)));
    const bgOrders = allSessionWaiterOrders.filter(
      (o) => String(o.billGroup || '') === String(bg._id) || idSet.has(String(o._id))
    );
    return formatBillGroupSummary(bg, bgOrders, { stripSensitivePaymentMeta: true });
  });

  const recentOrders = activeOrders.slice(0, 15);
  const totalActiveAmount = allSessionWaiterOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const pendingPaymentAmount = activeRawOrders
    .filter((o) => o.paymentStatus === PAYMENT_STATUS.PENDING)
    .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const seatCount = Math.max(1, Math.min(12, Number(tableDoc.capacity || openSession?.seatCount || 4)));
  const seats = buildSeatsMap(seatCount, rawBillGroups);
  const currentStatus = computeTableCurrentStatus(tableDoc, activeRawOrders, openSession);
  const currentSession = openSession
    ? formatTableSessionSummary(openSession, allSessionWaiterOrders, billGroups)
    : null;

  return sendSuccess(res, {
    businessDate: access.businessDate,
    timezone: access.timezone,
    table: {
      _id: String(tableDoc._id),
      tableNumber,
      capacity: seatCount,
      seatCount,
      seats,
      billGroups,
      currentStatus,
      currentSessionId: openSession ? String(openSession._id) : null,
      currentSession,
      occupancyStatus:
        activeOrders.length > 0 ? 'HAS_ACTIVE_ORDER' : tableDoc.occupancyStatus,
      engagementStatus: tableDoc.engagementStatus,
      assignedWaiter: tableDoc.assignedWaiter
        ? {
            _id: String(tableDoc.assignedWaiter),
            waiterId: tableDoc.assignedWaiterId || '',
            name: tableDoc.assignedWaiterName || '',
          }
        : null,
      waiterScannedAt: tableDoc.waiterScannedAt || null,
      engagedAt: tableDoc.engagedAt || null,
      orderCount: activeOrders.length,
      totalActiveAmount,
      pendingPaymentAmount,
      activeOrders,
    },
    seatCount,
    seats,
    billGroups,
    currentStatus,
    currentSession,
    activeOrders,
    recentOrders,
    categories: menu.categories,
    products: menu.products,
    serverNow: new Date().toISOString(),
  });
});

export const createWaiterTableOrder = asyncHandler(async (req, res) => {
  const tableNumber = Number(req.params.tableNumber);
  await ensureWaiterTableDailyAccess({
    waiterUser: req.user,
    tableNumber,
    allowUnassignedClaim: Boolean(req.body?.directSelect),
  });

  const result = await executeCreateOrderCore({
    body: {
      ...req.body,
      tableNumber,
      orderType: 'DINING',
    },
    actorUser: req.user,
    isWaiterOrder: true,
  });

  const waiterOrderMeta = await resolveBillGroupMetaForOrders([result.createdOrder]);
  const waiterOrder = sanitizeOrderForWaiter(result.createdOrder, waiterOrderMeta);

  return sendSuccess(
    res,
    {
      ...waiterOrder,
      deduplicated: Boolean(result.deduplicated),
    },
    result.deduplicated
      ? `Existing order ${waiterOrder.orderCode} returned safely.`
      : `Order ${waiterOrder.orderCode} sent for Table 0${tableNumber}.`,
    result.deduplicated ? 200 : 201
  );
});

export const markWaiterOrderItemServed = asyncHandler(async (req, res) => {
  const { updatedDoc, itemServed } = await serveOrderItemCore({
    orderIdParam: req.params.id,
    itemParam: req.params.itemId,
    quantity: req.body?.quantity ?? null,
    actorUser: req.user,
    enforceWaiterOwnership: true,
  });

  const itemServedMeta = await resolveBillGroupMetaForOrders([updatedDoc]);
  const waiterOrderPayload = sanitizeOrderForWaiter(updatedDoc, itemServedMeta);
  if (updatedDoc.assignedWaiter) {
    emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:order:served', {
      order: waiterOrderPayload,
      item: itemServed,
    });
  }

  return sendSuccess(
    res,
    {
      order: waiterOrderPayload,
      item: itemServed,
    },
    `${itemServed.productName} marked Served (${itemServed.servedQuantity}/${itemServed.quantity}).`
  );
});

export const markWaiterOrderServed = asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === 'ADMIN';

  const { updatedDoc, rawTable, txCreatedAlerts = [], txResolvedAlerts = [], releasedTable = false } =
    await withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      const orderDoc = await findOrderDocByParam(req.params.id, session);
      if (!orderDoc) {
        throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      }

      if (!orderDoc.tableNumber) {
        throw Object.assign(new Error('Only dining table orders can be marked served here.'), {
          statusCode: 400,
        });
      }

      const tableDoc = await Table.findOne({ tableNumber: orderDoc.tableNumber })
        .select('assignedWaiter assignedWaiterName')
        .session(session)
        .lean();

      const isAssignedWaiter =
        tableDoc?.assignedWaiter && String(tableDoc.assignedWaiter) === String(req.user.id);
      const isOrderOwnerWaiter =
        orderDoc.assignedWaiter && String(orderDoc.assignedWaiter) === String(req.user.id);

      if (!isAdmin && !isAssignedWaiter && !isOrderOwnerWaiter) {
        throw Object.assign(
          new Error('Forbidden: You are not assigned to this table.'),
          { statusCode: 403 }
        );
      }

      if (
        orderDoc.orderStatus === ORDER_STATUS.CANCELLED ||
        orderDoc.orderStatus === ORDER_STATUS.REJECTED
      ) {
        throw Object.assign(new Error(`Cannot serve a ${orderDoc.orderStatus} order.`), {
          statusCode: 409,
        });
      }

      if (
        orderDoc.orderStatus === ORDER_STATUS.SERVED ||
        orderDoc.orderStatus === ORDER_STATUS.COMPLETED
      ) {
        return { updatedDoc: orderDoc.toObject(), rawTable: orderDoc.tableNumber };
      }

      if (orderDoc.orderStatus !== ORDER_STATUS.READY && !isAdmin) {
        throw Object.assign(
          new Error('Order must be marked READY by the Kitchen before serving.'),
          { statusCode: 409 }
        );
      }

      const now = new Date();
      const thresholdMinutes = await getServingDelayThresholdMinutes(null);
      const resolvedAlerts = [];
      if (Array.isArray(orderDoc.items)) {
        const delayPromises = [];
        for (let i = 0; i < orderDoc.items.length; i += 1) {
          const it = orderDoc.items[i];
          const curSt = deriveOrderItemStatus(it, orderDoc.orderStatus);
          if (curSt !== ITEM_STATUS.CANCELLED && curSt !== ITEM_STATUS.SERVED) {
            it.itemStatus = ITEM_STATUS.SERVED;
            it.servedQuantity = Number(it.quantity || 1);
            it.preparingAt = it.preparingAt || orderDoc.preparingAt || now;
            it.kitchenReadyAt = it.kitchenReadyAt || orderDoc.readyAt || now;
            it.servedAt = now;
            it.servedByWaiterId = req.user.adminId;
            it.servedByWaiterName = req.user.name || '';
            const waitMs = Math.max(0, now.getTime() - new Date(it.kitchenReadyAt).getTime());
            it.prepToServeDurationMs = waitMs;
            if (waitMs >= thresholdMinutes * 60 * 1000) {
              it.delayExceeded = true;
              it.delayDurationMs = waitMs;
            }
            delayPromises.push(
              resolveItemDelayNotifications(
                { orderId: orderDoc._id, itemKey: getStableOrderItemKey(it, i), servedAt: now },
                null
              )
            );
          }
        }
        orderDoc.markModified('items');
        if (delayPromises.length > 0) {
          const batches = await Promise.all(delayPromises);
          for (const b of batches) resolvedAlerts.push(...b);
        }
      }

      orderDoc.orderStatus = ORDER_STATUS.SERVED;
      orderDoc.servedAt = orderDoc.servedAt || now;
      orderDoc.completedAt = orderDoc.completedAt || now;
      orderDoc.servedByWaiterId = req.user.adminId;
      await orderDoc.save(opts);

      const tblRes = await syncTableStateDoc(orderDoc.tableNumber, { actor: req.user, session });
      const createdAlerts = [];
      if (!tblRes?.releasedAssignment) {
        const payRes = await evaluateOrderSessionPaymentPending(orderDoc, { now, session });
        if (payRes?.isNewlyCreated && payRes.notification) {
          createdAlerts.push(payRes.notification);
        }
      }

      return {
        updatedDoc: orderDoc.toObject(),
        rawTable: orderDoc.tableNumber,
        txCreatedAlerts: createdAlerts,
        txResolvedAlerts: resolvedAlerts,
        releasedTable: Boolean(tblRes?.releasedAssignment),
      };
    });

  recordAuditLogAsync({
    actor: req.user,
    action: 'ORDER_SERVED',
    entityType: 'ORDER',
    entityId: String(updatedDoc._id),
    summary: `Waiter "${req.user.adminId}" marked ${updatedDoc.orderCode} SERVED at Table ${updatedDoc.tableNumber}`,
  });

  await invalidateOperationalCaches();
  syncOrderRealtimeEvents(updatedDoc);
  for (const al of txResolvedAlerts) {
    emitNotificationRealtime(al, 'notification:updated');
  }
  for (const al of txCreatedAlerts) {
    emitNotificationRealtime(al, 'notification:created');
  }
  emitRealtimeEvent('table:updated', { tableNumber: rawTable });
  const servedOrderMeta = await resolveBillGroupMetaForOrders([updatedDoc]);
  const waiterServedOrder = sanitizeOrderForWaiter(updatedDoc, servedOrderMeta);
  if (updatedDoc.assignedWaiter) {
    emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:order:served', {
      order: waiterServedOrder,
    });
    if (releasedTable) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:table:closed', {
        tableNumber: rawTable,
      });
    }
  }

  const sanitized = isAdmin
    ? sanitizeOrderForResponse(updatedDoc)
    : waiterServedOrder;

  return sendSuccess(
    res,
    sanitized,
    `Order ${updatedDoc.orderCode} marked as SERVED.`
  );
});

export const cancelWaiterOrder = asyncHandler(async (req, res) => {
  const cleanReason = String(req.body?.reason || '').trim().slice(0, 200);
  if (cleanReason.length < 3) {
    return sendError(res, 'Cancellation reason is required (at least 3 characters).', 400);
  }

  const isAdmin = req.user.role === 'ADMIN';

  const { updatedDoc, releasedCoupon, rawTable, rawCustomerId, releasedTable = false, txResolvedAlerts = [] } = await withMongoTransaction(
    async (session) => {
      const opts = session ? { session } : {};
      const orderDoc = await findOrderDocByParam(req.params.id, session);
      if (!orderDoc) {
        throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      }
      if (!orderDoc.tableNumber) {
        throw Object.assign(new Error('Only dining table orders can be cancelled here.'), {
          statusCode: 400,
        });
      }

      const tableDoc = await Table.findOne({ tableNumber: orderDoc.tableNumber })
        .select('assignedWaiter assignedWaiterName')
        .session(session)
        .lean();

      const isAssignedWaiter =
        tableDoc?.assignedWaiter && String(tableDoc.assignedWaiter) === String(req.user.id);
      const isOrderOwnerWaiter =
        orderDoc.assignedWaiter &&
        String(orderDoc.assignedWaiter) === String(req.user.id) &&
        !tableDoc?.assignedWaiter;

      if (!isAdmin && !isAssignedWaiter && !isOrderOwnerWaiter) {
        throw Object.assign(new Error('Forbidden: You are not assigned to this table.'), {
          statusCode: 403,
        });
      }

      if (
        orderDoc.orderStatus === ORDER_STATUS.CANCELLED ||
        orderDoc.orderStatus === ORDER_STATUS.REJECTED
      ) {
        throw Object.assign(new Error(`Order ${orderDoc.orderCode} is already cancelled.`), {
          statusCode: 409,
        });
      }

      if (
        orderDoc.orderStatus === ORDER_STATUS.SERVED ||
        orderDoc.orderStatus === ORDER_STATUS.COMPLETED ||
        orderDoc.sessionClosedAt
      ) {
        throw Object.assign(
          new Error(`Completed or closed order ${orderDoc.orderCode} cannot be cancelled.`),
          { statusCode: 409 }
        );
      }

      if (orderDoc.paymentStatus === PAYMENT_STATUS.PAID && !isAdmin) {
        throw Object.assign(
          new Error('Paid orders cannot be cancelled by waiter. Ask Admin to handle refunds.'),
          { statusCode: 409 }
        );
      }

      const now = new Date();
      orderDoc.orderStatus = ORDER_STATUS.CANCELLED;
      orderDoc.cancelledAt = now;
      orderDoc.cancelledBy = isAdmin ? 'ADMIN' : 'WAITER';
      orderDoc.cancelledReason = cleanReason;
      orderDoc.cancelledByWaiterId = req.user.adminId || '';
      orderDoc.cancelledByWaiterName = req.user.name || '';
      const resolvedAlerts = [];
      if (Array.isArray(orderDoc.items)) {
        for (let i = 0; i < orderDoc.items.length; i += 1) {
          orderDoc.items[i].itemStatus = ITEM_STATUS.CANCELLED;
          const resolvedItem = await resolveItemDelayNotifications(
            { orderId: orderDoc._id, itemKey: getStableOrderItemKey(orderDoc.items[i], i), servedAt: now },
            session
          );
          resolvedAlerts.push(...resolvedItem);
        }
        orderDoc.markModified('items');
      }
      await orderDoc.save(opts);

      const resolvedPay = await resolvePaymentPendingNotifications(
        { orderId: orderDoc._id, tableSessionId: orderDoc.tableSessionId, resolvedAt: now, reason: 'ORDER_CANCELLED' },
        session
      );
      resolvedAlerts.push(...resolvedPay);

      const released = await releaseCouponUsageForOrderInTx(orderDoc, session);
      if (orderDoc.customer) {
        await recalculateCustomerTotals(orderDoc.customer, session);
      }
      if (orderDoc.billGroup) {
        await recalculateBillGroupTotals(orderDoc.billGroup, { session });
      }
      const syncRes = await syncTableStateDoc(orderDoc.tableNumber, { actor: req.user, session });

      await recordAuditLog(
        {
          actor: req.user,
          action: 'ORDER_CANCELLED',
          entityType: 'ORDER',
          entityId: String(orderDoc._id),
          summary: `${isAdmin ? 'Admin' : 'Waiter'} "${req.user.adminId}" cancelled ${orderDoc.orderCode} at Table 0${orderDoc.tableNumber} (${cleanReason})`,
          metadata: {
            tableNumber: orderDoc.tableNumber,
            orderCode: orderDoc.orderCode,
            reason: cleanReason,
          },
        },
        session
      );

      return {
        updatedDoc: orderDoc.toObject(),
        releasedCoupon: released,
        rawTable: orderDoc.tableNumber,
        rawCustomerId: orderDoc.customer ? String(orderDoc.customer) : null,
        releasedTable: Boolean(syncRes?.releasedAssignment),
        txResolvedAlerts: resolvedAlerts,
      };
    }
  );

  for (const al of txResolvedAlerts) {
    emitNotificationRealtime(al, 'notification:updated');
  }

  if (releasedCoupon) {
    emitRoleEvent(['ADMIN'], 'coupon:updated', {
      action: 'released',
      orderId: String(updatedDoc._id),
    });
  }
  if (rawCustomerId) {
    emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: rawCustomerId });
  }

  await invalidateOperationalCaches({ includeWaiterAccess: Boolean(releasedTable) });
  syncOrderRealtimeEvents(updatedDoc);
  emitRealtimeEvent('table:updated', { tableNumber: rawTable });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: rawTable,
    sessionClosed: Boolean(releasedTable),
  });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:session:updated', {
    tableNumber: rawTable,
    sessionClosed: Boolean(releasedTable),
  });
  const cancelOrderMeta = await resolveBillGroupMetaForOrders([updatedDoc]);
  const waiterCancelledOrder = sanitizeOrderForWaiter(updatedDoc, cancelOrderMeta);
  if (updatedDoc.assignedWaiter) {
    emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:order:cancelled', {
      order: waiterCancelledOrder,
    });
    if (releasedTable) {
      emitWaiterEvent(updatedDoc.assignedWaiter, 'waiter:table:closed', {
        tableNumber: rawTable,
        orderCode: updatedDoc.orderCode,
      });
    }
  }

  return sendSuccess(
    res,
    waiterCancelledOrder,
    `Order ${updatedDoc.orderCode} cancelled cleanly.`
  );
});

export const closeWaiterTable = asyncHandler(async (req, res) => {
  const tableNumber = Number(req.params.tableNumber);
  const closeResult = await closeWaiterTableSession({
    tableNumber,
    actorUser: req.user,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  for (const ord of closeResult.closedOrders) {
    syncOrderRealtimeEvents(ord);
  }
  emitRealtimeEvent('table:updated', { tableNumber: closeResult.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: closeResult.tableNumber,
    sessionClosed: true,
  });

  const closeMeta = await resolveBillGroupMetaForOrders(closeResult.closedOrders);
  return sendSuccess(
    res,
    {
      tableNumber: closeResult.tableNumber,
      closedAt: closeResult.closedAt,
      closedCount: closeResult.closedOrders.length,
      paidCount: closeResult.paidCount,
      unpaidCount: closeResult.unpaidCount,
      closedOrders: closeResult.closedOrders.map((o) => sanitizeOrderForWaiter(o, closeMeta)),
    },
    closeResult.closedOrders.length > 0
      ? `Closed Table 0${closeResult.tableNumber} (${closeResult.closedOrders.length} order(s) finalized; payment status preserved).`
      : `Closed Table 0${closeResult.tableNumber} session.`
  );
});

export const releaseWaiterTableWithPendingPayment = asyncHandler(async (req, res) => {
  const tableNumber = Number(req.params.tableNumber);
  const releasePassword = req.body?.releasePassword ?? req.body?.password ?? '';
  const reason = req.body?.reason || '';

  const releaseRes = await releaseTableWithPendingPayment({
    tableNumber,
    actorUser: req.user,
    releasePassword,
    reason,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  for (const ord of releaseRes.releasedOrders || []) {
    syncOrderRealtimeEvents(ord);
  }
  if (releaseRes.notification) {
    emitNotificationRealtime(releaseRes.notification, 'notification:created');
  }
  emitRealtimeEvent('table:updated', { tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber,
    releasedPendingPayment: true,
    sessionCode: releaseRes.releasedSession?.sessionCode || '',
  });
  emitRoleEvent(['ADMIN'], 'table:released_pending_payment', {
    tableNumber,
    session: releaseRes.releasedSession,
  });
  if (req.user?.id) {
    emitWaiterEvent(req.user.id, 'waiter:table:closed', {
      tableNumber,
      releasedPendingPayment: true,
      sessionCode: releaseRes.releasedSession?.sessionCode || '',
    });
  }

  return sendSuccess(
    res,
    {
      tableNumber,
      releasedSession: releaseRes.releasedSession,
      table: {
        tableNumber,
        currentStatus: releaseRes.table?.currentStatus || 'AVAILABLE',
      },
    },
    `Table 0${tableNumber} released for new customers. Unpaid session ${releaseRes.releasedSession?.sessionCode || ''} preserved in Admin Pending Payment.`
  );
});

export const createWaiterBillGroup = asyncHandler(async (req, res) => {
  const rawParam = String(req.params.tableNumber || '').trim();
  let tableNumber = Number(rawParam);
  if (!Number.isInteger(tableNumber) || tableNumber < 1) {
    const m = /^table\s*0?(\d+)$/i.exec(rawParam);
    if (m) {
      tableNumber = Number(m[1]);
    } else if (/^[a-f\d]{24}$/i.test(rawParam)) {
      const tblDoc = await Table.findById(rawParam).select('tableNumber').lean();
      if (tblDoc) tableNumber = Number(tblDoc.tableNumber);
    }
  }
  if (!Number.isInteger(tableNumber) || tableNumber < 1) {
    return sendError(res, 'Valid table number or tableId is required.', 400);
  }

  const {
    tableId = '',
    sessionId = '',
    seatIds,
    seats,
    groupName = '',
    label = '',
    billGroupLabel = '',
    clientRequestId = '',
  } = req.body || {};

  if (tableId && String(tableId).trim()) {
    const cleanTblBody = String(tableId).trim();
    const numericBody = Number(cleanTblBody);
    if (Number.isInteger(numericBody) && numericBody !== tableNumber) {
      return sendError(res, 'Mismatched tableId in request body.', 400);
    }
  }

  await ensureWaiterTableDailyAccess({
    waiterUser: req.user,
    tableNumber,
    allowUnassignedClaim: true,
  });

  const resolvedGroupName = String(groupName || label || billGroupLabel || '').trim();
  const result = await createBillGroupForTable({
    tableNumber,
    sessionId,
    seatIds: seatIds ?? seats,
    groupName: resolvedGroupName,
    clientRequestId,
    actorUser: req.user,
  });

  if (!result.deduplicated) {
    await invalidateOperationalCaches({ includeWaiterAccess: true });
    emitRealtimeEvent('table:updated', { tableNumber });
    emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', { tableNumber });
    emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
      tableNumber,
      billGroupId: result.billGroup.billGroupId,
      action: 'created',
    });
  }

  return sendSuccess(
    res,
    result,
    `Created ${result.billGroup.groupName} (${result.billGroup.seatLabels.join(', ')}) on Table 0${tableNumber}.`,
    result.deduplicated ? 200 : 201
  );
});

export const moveWaiterTableSeat = asyncHandler(async (req, res) => {
  const tableNumber = Number(req.params.tableNumber);
  await ensureWaiterTableDailyAccess({
    waiterUser: req.user,
    tableNumber,
    allowUnassignedClaim: false,
  });

  const { seatId, fromBillGroupId = '', toBillGroupId, confirmed = false } = req.body || {};
  const result = await moveSeatBetweenBillGroups({
    tableNumber,
    seatId,
    fromBillGroupId,
    toBillGroupId,
    confirmed: Boolean(confirmed),
    actorUser: req.user,
  });

  await invalidateOperationalCaches();
  emitRealtimeEvent('table:updated', { tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', { tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
    tableNumber,
    seatId: result.seatId,
    action: 'seat_moved',
  });

  return sendSuccess(
    res,
    result,
    result.moved
      ? `Moved Seat ${result.seatId.replace(/^S/, '')} to ${result.toBillGroup?.groupName}.`
      : `Seat is already in ${result.toBillGroup?.groupName}.`
  );
});
