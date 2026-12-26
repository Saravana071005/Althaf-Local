import mongoose from 'mongoose';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { PAYMENT_STATUS } from '../constants/payment.js';
import {
  BILL_GROUP_STATUS,
  TABLE_OCCUPANCY,
  TABLE_SESSION_STATUS,
} from '../constants/tables.js';
import { BillGroup } from '../models/BillGroup.js';
import { CustomerQrToken } from '../models/CustomerQrToken.js';
import { Order } from '../models/Order.js';
import { Table } from '../models/Table.js';
import { TableAssignment } from '../models/TableAssignment.js';
import { TableDailyAccess } from '../models/TableDailyAccess.js';
import { TableQrToken } from '../models/TableQrToken.js';
import { TableSession } from '../models/TableSession.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { invalidateOperationalCaches } from '../services/catalogCacheService.js';
import { emitRealtimeEvent, emitRoleEvent, emitWaiterEvent } from '../services/socketService.js';
import {
  adminReassignOrReleaseTable,
  buildCustomerQrScanUrl,
  buildMonitoringPayload,
  buildWaiterQrScanUrl,
  computeTableEngagementStatus,
  generateOrRotateTableCustomerQr,
  generateOrRotateTableWaiterQr,
  listQrRecordsForTables,
  resolveCustomerDiningBaseUrl,
  resolveWaiterBaseUrl,
  revokeTableCustomerQr,
  revokeTableWaiterQr,
  setTableCustomerQrActivation,
  setTableWaiterQrActivation,
} from '../services/tableQrService.js';
import {
  closeTableSessionNormallyByAdmin,
  listReleasedPendingPaymentSessions,
  settleReleasedSessionPayment,
} from '../services/tableSessionService.js';
import {
  createBillGroupForTable,
  moveSeatBetweenBillGroups,
  settleBillGroupPayment,
  updateTableSeatCountConfig,
} from '../services/billGroupService.js';
import { emitNotificationRealtime } from '../services/notificationService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { sanitizeOrderForResponse, syncOrderRealtimeEvents } from './orderController.js';

function formatTableDoc(doc) {
  return {
    _id: String(doc._id),
    tableNumber: Number(doc.tableNumber),
    tableName: doc.tableName || '',
    description: doc.description || '',
    isActive: doc.isActive !== false,
    capacity: Number(doc.capacity || 4),
    seatCount: Number(doc.capacity || 4),
    currentStatus: doc.currentStatus || doc.occupancyStatus || TABLE_OCCUPANCY.AVAILABLE,
    currentSessionId: doc.currentSessionId ? String(doc.currentSessionId) : null,
    occupancyStatus: doc.occupancyStatus || TABLE_OCCUPANCY.AVAILABLE,
    engagementStatus: doc.engagementStatus || doc.occupancyStatus || TABLE_OCCUPANCY.AVAILABLE,
    qrPath:
      doc.qrPath && !/^\/\?table=\d+#availability$/i.test(doc.qrPath)
        ? doc.qrPath
        : `/order?table=${doc.tableNumber}`,
    publicRefCode: doc.publicRefCode || '',
    waiterQrStatus: doc.waiterQrStatus || 'ACTIVE',
    waiterQrEnabled: doc.waiterQrEnabled !== false,
    customerQrStatus: doc.customerQrStatus || 'ACTIVE',
    customerQrEnabled: doc.customerQrEnabled !== false,
    customerQrVersion: Number(doc.customerQrVersion ?? 1),
    customerQrPublicRefCode: doc.customerQrPublicRefCode || '',
    assignedWaiter: doc.assignedWaiter
      ? {
          _id: String(doc.assignedWaiter),
          waiterId: doc.assignedWaiterId || '',
          name: doc.assignedWaiterName || '',
        }
      : null,
    waiterScannedAt: doc.waiterScannedAt || null,
    engagedAt: doc.engagedAt || null,
    lastReleasedAt: doc.lastReleasedAt || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function enrichTableRecord(tableDto, rawOrders) {
  const tableOrders = rawOrders.map((o) => sanitizeOrderForResponse(o));
  const activeOrders = tableOrders.filter(
    (o) =>
      o.orderStatus !== ORDER_STATUS.CANCELLED &&
      o.orderStatus !== ORDER_STATUS.REJECTED &&
      (o.orderStatus !== ORDER_STATUS.SERVED || o.paymentStatus === PAYMENT_STATUS.PENDING)
  );

  const totalActiveAmount = activeOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const pendingPaymentAmount = activeOrders
    .filter((o) => o.paymentStatus === PAYMENT_STATUS.PENDING)
    .reduce((s, o) => s + Number(o.totalAmount || 0), 0);

  let effectiveStatus = tableDto.occupancyStatus;
  if (activeOrders.length > 0) {
    effectiveStatus = TABLE_OCCUPANCY.HAS_ACTIVE_ORDER;
  } else if (effectiveStatus === TABLE_OCCUPANCY.HAS_ACTIVE_ORDER) {
    effectiveStatus = TABLE_OCCUPANCY.AVAILABLE;
  }

  return {
    ...tableDto,
    effectiveStatus,
    engagementStatus: computeTableEngagementStatus(tableDto, activeOrders),
    activeOrders,
    allOrders: tableOrders,
    totalActiveAmount,
    pendingPaymentAmount,
  };
}

async function findTableByParam(param) {
  const raw = String(param || '').trim();
  if (!raw) return null;
  if (mongoose.Types.ObjectId.isValid(raw)) {
    return Table.findById(raw);
  }
  const num = Number(raw);
  if (Number.isInteger(num) && num > 0) {
    return Table.findOne({ tableNumber: num });
  }
  return null;
}

export const listTables = asyncHandler(async (req, res) => {
  const cached = await cacheGetJson('tables:admin:list');
  if (cached) {
    return sendSuccess(res, cached);
  }

  const [tableDocs, orderDocs] = await measureDbCall(() =>
    Promise.all([
      Table.find().sort({ tableNumber: 1 }).lean(),
      Order.find({ tableNumber: { $ne: null } })
        .select(
          '_id orderCode orderType orderStatus paymentStatus paymentMethod tableNumber tableSessionId items subtotal discountAmount totalAmount assignedWaiter assignedWaiterId assignedWaiterName customer customerName customerMobile submittedByRole submittedAt adminReceivedAt acceptedAt kitchenSentAt chefReceivedAt preparingAt readyAt servedAt sessionClosedAt createdAt updatedAt'
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(150)
        .lean(),
    ])
  );

  const enriched = tableDocs.map((doc) => {
    const tblDto = formatTableDoc(doc);
    const matching = orderDocs.filter((o) => Number(o.tableNumber) === tblDto.tableNumber);
    return enrichTableRecord(tblDto, matching);
  });

  await cacheSetJson('tables:admin:list', enriched, 15);
  return sendSuccess(res, enriched);
});

export const getTableById = asyncHandler(async (req, res) => {
  const doc = await findTableByParam(req.params.id);
  if (!doc) {
    return sendError(res, 'Table not found.', 404);
  }
  const tblDto = formatTableDoc(doc);
  const orderDocs = await Order.find({ tableNumber: tblDto.tableNumber })
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  return sendSuccess(res, enrichTableRecord(tblDto, orderDocs));
});

export const createTable = asyncHandler(async (req, res) => {
  const {
    tableNumber,
    tableName = '',
    seatCount,
    capacity,
    description = '',
    isActive = true,
  } = req.body || {};

  const parsedNum = Number(tableNumber);
  if (!Number.isInteger(parsedNum) || parsedNum < 1 || parsedNum > 999) {
    return sendError(res, 'Table number must be a whole number between 1 and 999.', 400);
  }

  const parsedSeats = Number(seatCount ?? capacity ?? 4);
  if (!Number.isInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 20) {
    return sendError(res, 'Seat count must be a whole number between 1 and 20.', 400);
  }

  const cleanName = String(tableName || '').trim();
  const cleanDesc = String(description || '').trim();

  const existingNum = await Table.findOne({ tableNumber: parsedNum }).select('_id').lean();
  if (existingNum) {
    return sendError(res, `Table ${parsedNum} already exists.`, 409);
  }

  if (cleanName) {
    const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existingName = await Table.findOne({
      tableName: { $regex: new RegExp(`^${escaped}$`, 'i') },
    })
      .select('_id tableNumber')
      .lean();
    if (existingName) {
      return sendError(
        res,
        `Table name "${cleanName}" is already used by Table ${existingName.tableNumber}.`,
        409
      );
    }
  }

  const doc = await Table.create({
    tableNumber: parsedNum,
    tableName: cleanName,
    description: cleanDesc,
    capacity: parsedSeats,
    isActive: Boolean(isActive),
    occupancyStatus: TABLE_OCCUPANCY.AVAILABLE,
    qrPath: `/order?table=${parsedNum}`,
  });

  await invalidateOperationalCaches();
  recordAuditLogAsync({
    actor: req.user,
    action: 'TABLE_CREATED',
    entityType: 'TABLE',
    entityId: String(doc._id),
    summary: `Admin "${req.user?.adminId || 'ADMIN'}" created Table ${parsedNum}${cleanName ? ` (${cleanName})` : ''} with ${parsedSeats} seats`,
    metadata: { tableNumber: parsedNum, tableName: cleanName, seatCount: parsedSeats, isActive: doc.isActive },
  });
  emitRealtimeEvent('table:updated', { tableNumber: parsedNum });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', { tableNumber: parsedNum });

  return sendSuccess(res, formatTableDoc(doc), `Table ${parsedNum} created.`, 201);
});

export const updateTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const { tableNumber, tableName, seatCount, capacity, description, isActive } = req.body || {};
  const oldNum = Number(tableDoc.tableNumber);

  const activeSession = await TableSession.findOne({
    tableNumber: oldNum,
    status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
  });

  if (tableNumber !== undefined && tableNumber !== null && tableNumber !== '') {
    const nextNum = Number(tableNumber);
    if (!Number.isInteger(nextNum) || nextNum < 1 || nextNum > 999) {
      return sendError(res, 'Table number must be a whole number between 1 and 999.', 400);
    }
    if (nextNum !== oldNum) {
      if (activeSession) {
        return sendError(
          res,
          `Cannot change Table ${oldNum} number while it has an active session.`,
          409
        );
      }
      const dup = await Table.findOne({ tableNumber: nextNum, _id: { $ne: tableDoc._id } })
        .select('_id')
        .lean();
      if (dup) {
        return sendError(res, `Table ${nextNum} already exists.`, 409);
      }
      tableDoc.tableNumber = nextNum;
      tableDoc.qrPath = `/order?table=${nextNum}`;
    }
  }

  if (tableName !== undefined) {
    const cleanName = String(tableName || '').trim();
    if (cleanName) {
      const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const dupName = await Table.findOne({
        _id: { $ne: tableDoc._id },
        tableName: { $regex: new RegExp(`^${escaped}$`, 'i') },
      })
        .select('_id tableNumber')
        .lean();
      if (dupName) {
        return sendError(
          res,
          `Table name "${cleanName}" is already used by Table ${dupName.tableNumber}.`,
          409
        );
      }
    }
    tableDoc.tableName = cleanName;
  }

  if (description !== undefined) {
    tableDoc.description = String(description || '').trim();
  }

  if (seatCount !== undefined || capacity !== undefined) {
    const parsedSeats = Number(seatCount ?? capacity);
    if (!Number.isInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 20) {
      return sendError(res, 'Seat count must be a whole number between 1 and 20.', 400);
    }
    if (activeSession) {
      const openGroups = await BillGroup.find({
        sessionId: activeSession._id,
        status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
      })
        .select('seatIds')
        .lean();
      let highestOccupied = 0;
      for (const g of openGroups) {
        for (const s of g.seatIds || []) {
          const n = Number(String(s || '').replace(/\D+/g, ''));
          if (Number.isInteger(n) && n > highestOccupied) highestOccupied = n;
        }
      }
      if (parsedSeats < highestOccupied) {
        return sendError(
          res,
          `Cannot reduce seats to ${parsedSeats} while Seat ${highestOccupied} is occupied by an active bill group.`,
          409
        );
      }
      activeSession.seatCount = parsedSeats;
      await activeSession.save();
    }
    tableDoc.capacity = parsedSeats;
  }

  if (isActive !== undefined) {
    const nextActive = Boolean(isActive);
    if (!nextActive && activeSession) {
      return sendError(
        res,
        `Cannot deactivate Table ${oldNum} while it has an active session or unpaid order.`,
        409
      );
    }
    tableDoc.isActive = nextActive;
  }

  await tableDoc.save();

  await invalidateOperationalCaches();
  recordAuditLogAsync({
    actor: req.user,
    action: 'TABLE_UPDATED',
    entityType: 'TABLE',
    entityId: String(tableDoc._id),
    summary: `Admin "${req.user?.adminId || 'ADMIN'}" updated Table ${tableDoc.tableNumber}`,
    metadata: {
      tableNumber: tableDoc.tableNumber,
      tableName: tableDoc.tableName,
      seatCount: tableDoc.capacity,
      isActive: tableDoc.isActive,
    },
  });
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
  });

  return sendSuccess(res, formatTableDoc(tableDoc), `Table ${tableDoc.tableNumber} updated.`);
});

export const deleteTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const tblNum = Number(tableDoc.tableNumber);

  const [activeSession, openOrdersCount, unpaidGroupCount] = await Promise.all([
    TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    })
      .select('_id sessionCode')
      .lean(),
    Order.countDocuments({
      tableNumber: tblNum,
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      $or: [
        { orderStatus: { $ne: ORDER_STATUS.SERVED } },
        { paymentStatus: PAYMENT_STATUS.PENDING },
      ],
    }),
    BillGroup.countDocuments({
      tableNumber: tblNum,
      status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
    }),
  ]);

  if (activeSession || openOrdersCount > 0 || unpaidGroupCount > 0) {
    return sendError(
      res,
      `Cannot delete Table ${tblNum} while it has an active session, active orders, or unpaid bills.`,
      409
    );
  }

  // Delete table configuration & table-access/QR artifacts ONLY; preserve historical orders & billing records
  await Promise.all([
    Table.deleteOne({ _id: tableDoc._id }),
    TableAssignment.deleteMany({ table: tableDoc._id }),
    TableDailyAccess.deleteMany({ table: tableDoc._id }),
    TableQrToken.deleteMany({ table: tableDoc._id }),
    CustomerQrToken.deleteMany({ table: tableDoc._id }),
  ]);

  await invalidateOperationalCaches();
  recordAuditLogAsync({
    actor: req.user,
    action: 'TABLE_DELETED',
    entityType: 'TABLE',
    entityId: String(tableDoc._id),
    summary: `Admin "${req.user?.adminId || 'ADMIN'}" deleted Table ${tblNum} (historical orders preserved)`,
    metadata: { tableNumber: tblNum, tableName: tableDoc.tableName || '' },
  });
  emitRealtimeEvent('table:updated', { tableNumber: tblNum, deleted: true });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tblNum,
    deleted: true,
  });

  return sendSuccess(
    res,
    { tableNumber: tblNum, deletedId: String(tableDoc._id) },
    `Table ${tblNum} deleted. Historical orders and billing records remain preserved.`
  );
});

export const updateTableOccupancy = asyncHandler(async (req, res) => {
  const { occupancyStatus } = req.body || {};
  if (![TABLE_OCCUPANCY.AVAILABLE, TABLE_OCCUPANCY.OCCUPIED].includes(occupancyStatus)) {
    return sendError(res, 'Manual occupancyStatus must be AVAILABLE or OCCUPIED.', 400);
  }

  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  tableDoc.occupancyStatus = occupancyStatus;
  tableDoc.engagementStatus = occupancyStatus;
  await tableDoc.save();
  await invalidateOperationalCaches({ includeWaiterAccess: true });

  const updatedDto = formatTableDoc(tableDoc);
  emitRealtimeEvent('table:updated', { tableNumber: updatedDto.tableNumber, table: updatedDto });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: updatedDto.tableNumber,
  });

  return sendSuccess(
    res,
    updatedDto,
    `Table 0${updatedDto.tableNumber} marked ${updatedDto.occupancyStatus}.`
  );
});

export const getTableMonitoring = asyncHandler(async (req, res) => {
  const cached = await cacheGetJson('tables:monitoring:admin');
  if (cached) {
    return sendSuccess(res, cached);
  }
  const payload = await buildMonitoringPayload({ includeWaiters: true });
  await cacheSetJson('tables:monitoring:admin', payload, 15);
  return sendSuccess(res, payload);
});

export const listAdminWaiterQrCodes = asyncHandler(async (req, res) => {
  const waiterBaseUrl = await resolveWaiterBaseUrl(req.query?.waiterBaseUrl);
  const qrCodes = await listQrRecordsForTables({ kind: 'WAITER', baseUrl: waiterBaseUrl });

  return sendSuccess(res, {
    waiterBaseUrl,
    qrCodes,
  });
});

export const generateWaiterQrCodeForTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const waiterBaseUrl = await resolveWaiterBaseUrl(req.body?.waiterBaseUrl);
  const { tokenDoc, rawToken, publicRefCode } = await generateOrRotateTableWaiterQr({
    tableNumber: tableDoc.tableNumber,
    actor: req.user,
  });

  emitRoleEvent(['ADMIN'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
    qrRotated: true,
    qrType: 'WAITER',
  });
  emitRoleEvent(['ADMIN'], 'table:qr:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'WAITER',
    status: 'ACTIVE',
  });

  return sendSuccess(
    res,
    {
      tableNumber: tableDoc.tableNumber,
      qrType: 'WAITER',
      status: 'ACTIVE',
      isActive: true,
      version: tokenDoc.version,
      publicRefCode,
      rawToken,
      qrValue: buildWaiterQrScanUrl(waiterBaseUrl, rawToken, publicRefCode),
      updatedAt: tokenDoc.updatedAt,
    },
    `Generated Waiter QR v${tokenDoc.version} for Table 0${tableDoc.tableNumber}.`
  );
});

export const updateWaiterQrCodeStatusForTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const { isActive, status } = req.body || {};
  const enabled =
    typeof isActive === 'boolean'
      ? isActive
      : String(status || '').toUpperCase() === 'ACTIVE';

  const result = await setTableWaiterQrActivation({
    tableNumber: tableDoc.tableNumber,
    enabled,
    actor: req.user,
  });

  emitRoleEvent(['ADMIN'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'WAITER',
    status: result.status,
  });
  emitRoleEvent(['ADMIN'], 'table:qr:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'WAITER',
    status: result.status,
  });

  return sendSuccess(
    res,
    result,
    `Waiter QR for Table 0${tableDoc.tableNumber} marked ${result.status === 'ACTIVE' ? 'Active' : 'Disabled'}.`
  );
});

export const revokeWaiterQrCodeForTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const result = await revokeTableWaiterQr({
    tableNumber: tableDoc.tableNumber,
    actor: req.user,
  });

  emitRoleEvent(['ADMIN'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
    qrRevoked: true,
    qrType: 'WAITER',
  });
  emitRoleEvent(['ADMIN'], 'table:qr:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'WAITER',
    status: 'REVOKED',
  });

  return sendSuccess(
    res,
    result,
    `Revoked Waiter QR code for Table 0${tableDoc.tableNumber}.`
  );
});

export const listAdminCustomerQrCodes = asyncHandler(async (req, res) => {
  const diningBaseUrl = await resolveCustomerDiningBaseUrl(req.query?.diningBaseUrl);
  const qrCodes = await listQrRecordsForTables({
    kind: 'CUSTOMER',
    baseUrl: diningBaseUrl,
    onlyActiveTables: true,
  });

  return sendSuccess(res, {
    diningBaseUrl,
    qrCodes,
  });
});

export const generateCustomerQrCodeForTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }
  if (tableDoc.isActive === false) {
    return sendError(
      res,
      `Table 0${tableDoc.tableNumber} is inactive. Activate the table before generating a QR code.`,
      409
    );
  }

  const diningBaseUrl = await resolveCustomerDiningBaseUrl(req.body?.diningBaseUrl);
  const { tokenDoc, rawToken, publicRefCode } = await generateOrRotateTableCustomerQr({
    tableNumber: tableDoc.tableNumber,
    actor: req.user,
  });

  emitRealtimeEvent('table:updated', {
    tableNumber: tableDoc.tableNumber,
    customerQrStatus: 'ACTIVE',
  });
  emitRoleEvent(['ADMIN'], 'table:qr:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'CUSTOMER',
    status: 'ACTIVE',
  });

  return sendSuccess(
    res,
    {
      tableNumber: tableDoc.tableNumber,
      qrType: 'CUSTOMER',
      status: 'ACTIVE',
      isActive: true,
      version: tokenDoc.version,
      publicRefCode,
      rawToken,
      diningBaseUrl,
      qrValue: buildCustomerQrScanUrl(diningBaseUrl, tableDoc.tableNumber, rawToken),
      updatedAt: tokenDoc.updatedAt,
    },
    `Generated Customer Dining QR v${tokenDoc.version} for Table 0${tableDoc.tableNumber}.`
  );
});

export const updateCustomerQrCodeStatusForTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const { isActive, status } = req.body || {};
  const enabled =
    typeof isActive === 'boolean'
      ? isActive
      : String(status || '').toUpperCase() === 'ACTIVE';

  const result = await setTableCustomerQrActivation({
    tableNumber: tableDoc.tableNumber,
    enabled,
    actor: req.user,
  });

  emitRealtimeEvent('table:updated', {
    tableNumber: tableDoc.tableNumber,
    customerQrStatus: result.status,
  });
  emitRoleEvent(['ADMIN'], 'table:qr:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'CUSTOMER',
    status: result.status,
  });

  return sendSuccess(
    res,
    result,
    `Customer QR for Table 0${tableDoc.tableNumber} marked ${result.status === 'ACTIVE' ? 'Active' : 'Disabled'}.`
  );
});

export const revokeCustomerQrCodeForTable = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const result = await revokeTableCustomerQr({
    tableNumber: tableDoc.tableNumber,
    actor: req.user,
  });

  emitRealtimeEvent('table:updated', {
    tableNumber: tableDoc.tableNumber,
    customerQrStatus: 'REVOKED',
  });
  emitRoleEvent(['ADMIN'], 'table:qr:updated', {
    tableNumber: tableDoc.tableNumber,
    qrType: 'CUSTOMER',
    status: 'REVOKED',
  });

  return sendSuccess(
    res,
    result,
    `Revoked Customer Dining QR for Table 0${tableDoc.tableNumber}.`
  );
});

export const assignOrReleaseTableWaiter = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const { waiterUserId, action = 'ASSIGN', notes = '' } = req.body || {};
  const result = await adminReassignOrReleaseTable({
    tableNumber: tableDoc.tableNumber,
    targetWaiterId: waiterUserId,
    action,
    adminUser: req.user,
    notes,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
  });
  if (result.previousWaiterId) {
    emitWaiterEvent(result.previousWaiterId, 'waiter:assignment:changed', {
      tableNumber: tableDoc.tableNumber,
      action: 'REMOVED',
    });
  }
  if (result.table?.assignedWaiter) {
    emitWaiterEvent(result.table.assignedWaiter, 'waiter:assignment:changed', {
      tableNumber: tableDoc.tableNumber,
      action: 'ASSIGNED',
    });
  }

  return sendSuccess(
    res,
    result,
    result.released
      ? `Table 0${tableDoc.tableNumber} waiter assignment released.`
      : `Table 0${tableDoc.tableNumber} assigned to ${result.table.assignedWaiterName}.`
  );
});

export const closeTableSessionByAdmin = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const collectPayment = Boolean(req.body?.collectPayment);
  const paymentMethod = req.body?.paymentMethod || 'CASH';
  const previousWaiterId = tableDoc.assignedWaiter ? String(tableDoc.assignedWaiter) : null;

  const result = await closeTableSessionNormallyByAdmin({
    tableNumber: tableDoc.tableNumber,
    actorUser: req.user,
    collectPayment,
    paymentMethod,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  for (const ord of result.closedOrders || []) {
    syncOrderRealtimeEvents(ord);
  }
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
    sessionClosed: true,
  });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:session:updated', {
    tableNumber: tableDoc.tableNumber,
    session: result.closedSession,
  });
  if (previousWaiterId) {
    emitWaiterEvent(previousWaiterId, 'waiter:table:closed', {
      tableNumber: tableDoc.tableNumber,
      sessionCode: result.closedSession?.sessionCode || '',
    });
  }

  return sendSuccess(
    res,
    result,
    `Table 0${tableDoc.tableNumber} session closed cleanly and table is now AVAILABLE.`
  );
});

export const getReleasedPendingSessions = asyncHandler(async (req, res) => {
  const sessions = await listReleasedPendingPaymentSessions();
  const formatted = sessions.map((s) => ({
    ...s,
    orders: (s.orders || []).map(sanitizeOrderForResponse),
  }));
  return sendSuccess(res, { sessions: formatted });
});

export const settleReleasedTableSession = asyncHandler(async (req, res) => {
  const paymentMethod = req.body?.paymentMethod || 'CASH';
  const result = await settleReleasedSessionPayment({
    sessionIdParam: req.params.sessionId,
    actorUser: req.user,
    paymentMethod,
  });

  await invalidateOperationalCaches();
  for (const ord of result.updatedOrders || []) {
    syncOrderRealtimeEvents(ord);
  }
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: result.settledSession?.tableNumber || null,
    releasedSessionSettled: true,
  });
  emitRoleEvent(['ADMIN'], 'table:session:updated', {
    tableNumber: result.settledSession?.tableNumber || null,
    session: result.settledSession,
  });

  return sendSuccess(
    res,
    {
      ...result,
      settledSession: {
        ...result.settledSession,
        orders: (result.settledSession?.orders || []).map(sanitizeOrderForResponse),
      },
    },
    `Collected payment (${paymentMethod}) & settled released session ${result.settledSession?.sessionCode || ''}.`
  );
});

export const updateTableSeatCount = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const result = await updateTableSeatCountConfig({
    tableNumber: tableDoc.tableNumber,
    seatCount: req.body?.seatCount ?? req.body?.capacity,
    actorUser: req.user,
  });

  await invalidateOperationalCaches();
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
    seatCount: result.seatCount,
  });

  return sendSuccess(
    res,
    result,
    `Table 0${tableDoc.tableNumber} configured to ${result.seatCount} seats.`
  );
});

export const createAdminBillGroup = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const { seatIds, seats, groupName = '' } = req.body || {};
  const result = await createBillGroupForTable({
    tableNumber: tableDoc.tableNumber,
    seatIds: seatIds ?? seats,
    groupName,
    actorUser: req.user,
  });

  await invalidateOperationalCaches({ includeWaiterAccess: true });
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
  });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
    tableNumber: tableDoc.tableNumber,
    billGroupId: result.billGroup.billGroupId,
    action: 'created',
  });

  return sendSuccess(
    res,
    result,
    `Created ${result.billGroup.groupName} on Table 0${tableDoc.tableNumber}.`,
    201
  );
});

export const moveAdminTableSeat = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const { seatId, fromBillGroupId = '', toBillGroupId, confirmed = false } = req.body || {};
  const result = await moveSeatBetweenBillGroups({
    tableNumber: tableDoc.tableNumber,
    seatId,
    fromBillGroupId,
    toBillGroupId,
    confirmed: Boolean(confirmed),
    actorUser: req.user,
  });

  await invalidateOperationalCaches();
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
  });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
    tableNumber: tableDoc.tableNumber,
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

export const payTableBillGroup = asyncHandler(async (req, res) => {
  const tableDoc = await findTableByParam(req.params.id);
  if (!tableDoc) {
    return sendError(res, 'Table not found.', 404);
  }

  const paymentMethod = req.body?.paymentMethod || 'CASH';
  const result = await settleBillGroupPayment({
    tableNumber: tableDoc.tableNumber,
    billGroupIdParam: req.params.billGroupId,
    actorUser: req.user,
    paymentMethod,
  });

  await invalidateOperationalCaches();
  for (const ord of result.updatedOrders || []) {
    syncOrderRealtimeEvents(ord);
  }
  for (const al of result.resolvedAlerts || []) {
    emitNotificationRealtime(al, 'notification:updated');
  }
  emitRealtimeEvent('table:updated', { tableNumber: tableDoc.tableNumber });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
    tableNumber: tableDoc.tableNumber,
    billGroupPaid: true,
    billGroupId: result.settledBillGroup?.billGroupId,
  });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:billgroup:updated', {
    tableNumber: tableDoc.tableNumber,
    billGroupId: result.settledBillGroup?.billGroupId,
    groupName: result.settledBillGroup?.groupName,
    paymentStatus: 'PAID',
    action: 'paid',
  });
  if (tableDoc.assignedWaiter) {
    emitWaiterEvent(tableDoc.assignedWaiter, 'waiter:billgroup:paid', {
      tableNumber: tableDoc.tableNumber,
      billGroupId: result.settledBillGroup?.billGroupId,
      groupName: result.settledBillGroup?.groupName,
      totalAmount: result.settledBillGroup?.totalAmount || 0,
      paymentStatus: 'PAID',
    });
  }

  return sendSuccess(
    res,
    {
      ...result,
      updatedOrders: (result.updatedOrders || []).map(sanitizeOrderForResponse),
      settledBillGroup: {
        ...result.settledBillGroup,
        orders: (result.settledBillGroup?.orders || []).map(sanitizeOrderForResponse),
      },
    },
    `${result.settledBillGroup?.groupName || 'Bill group'} marked PAID (${paymentMethod}). ${
      result.canCloseTableNormally
        ? 'All bills paid — Table is ready for normal closing.'
        : `${result.remainingUnpaidBillGroups} bill group(s) still pending payment.`
    }`
  );
});
