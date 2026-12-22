import mongoose from 'mongoose';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { PAYMENT_STATUS } from '../constants/payment.js';
import { TABLE_OCCUPANCY } from '../constants/tables.js';
import { Order } from '../models/Order.js';
import { Table } from '../models/Table.js';
import { TableQrToken } from '../models/TableQrToken.js';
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
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { sanitizeOrderForResponse } from './orderController.js';

function formatTableDoc(doc) {
  return {
    _id: String(doc._id),
    tableNumber: Number(doc.tableNumber),
    capacity: Number(doc.capacity || 4),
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
  const [tableDocs, orderDocs] = await Promise.all([
    Table.find().sort({ tableNumber: 1 }).lean(),
    Order.find({ tableNumber: { $ne: null } })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
  ]);

  const enriched = tableDocs.map((doc) => {
    const tblDto = formatTableDoc(doc);
    const matching = orderDocs.filter((o) => Number(o.tableNumber) === tblDto.tableNumber);
    return enrichTableRecord(tblDto, matching);
  });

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
  const payload = await buildMonitoringPayload({ includeWaiters: true });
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
  const qrCodes = await listQrRecordsForTables({ kind: 'CUSTOMER', baseUrl: diningBaseUrl });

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
