import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { ORDER_STATUS, NOTIFICATION_TYPES } from '../constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';
import { withMongoTransaction } from '../config/db.js';
import { BillGroup } from '../models/BillGroup.js';
import { Notification } from '../models/Notification.js';
import { Order } from '../models/Order.js';
import { Setting } from '../models/Setting.js';
import { Table } from '../models/Table.js';
import { TableAssignment } from '../models/TableAssignment.js';
import { TableSession } from '../models/TableSession.js';
import { User, verifyUserPassword } from '../models/User.js';
import {
  BILL_GROUP_STATUS,
  TABLE_ENGAGEMENT_STATUS,
  TABLE_OCCUPANCY,
  TABLE_SESSION_STATUS,
  TABLE_STATUS,
} from '../constants/tables.js';
import { recordAuditLog } from './auditService.js';
import { getRestaurantBusinessContext } from './tableQrService.js';
import { roundCurrency } from '../utils/pricing.js';

export function buildOrderSessionMatchQuery(sessionDoc) {
  if (!sessionDoc?._id) return null;
  const orConds = [{ tableSession: sessionDoc._id }];
  if (Array.isArray(sessionDoc.orderIds) && sessionDoc.orderIds.length > 0) {
    orConds.push({ _id: { $in: sessionDoc.orderIds } });
  }
  return { $or: orConds };
}

export function formatTableSessionSummary(sessionDoc, orders = [], billGroups = []) {
  if (!sessionDoc) return null;
  const formatted = {
    _id: String(sessionDoc._id),
    sessionCode: sessionDoc.sessionCode,
    sessionNumber: Number(sessionDoc.sessionNumber || 1),
    tableNumber: Number(sessionDoc.tableNumber),
    seatCount: Number(sessionDoc.seatCount || 4),
    businessDate: sessionDoc.businessDate || '',
    status: sessionDoc.status,
    openedAt: sessionDoc.openedAt || sessionDoc.createdAt || null,
    startedAt: sessionDoc.openedAt || sessionDoc.createdAt || null,
    closedAt: sessionDoc.closedAt || null,
    releasedAt: sessionDoc.releasedAt || null,
    settledAt: sessionDoc.settledAt || null,
    openedByRole: sessionDoc.openedByRole || 'WAITER',
    openedByWaiter: sessionDoc.openedByWaiter ? String(sessionDoc.openedByWaiter) : null,
    openedByWaiterId: sessionDoc.openedByWaiterId || '',
    openedByWaiterName: sessionDoc.openedByWaiterName || '',
    closedByRole: sessionDoc.closedByRole || '',
    closedById: sessionDoc.closedById || '',
    closedByName: sessionDoc.closedByName || '',
    releasedByWaiterId: sessionDoc.releasedByWaiterId || '',
    releasedByWaiterName: sessionDoc.releasedByWaiterName || '',
    releaseReason: sessionDoc.releaseReason || '',
    settledById: sessionDoc.settledById || '',
    settledByName: sessionDoc.settledByName || '',
    totalAmount: roundCurrency(sessionDoc.totalAmount || 0),
    paidAmount: roundCurrency(sessionDoc.paidAmount || 0),
    pendingAmount: roundCurrency(sessionDoc.pendingAmount || 0),
    paymentStatus: sessionDoc.paymentStatus || 'PENDING',
    orderCount: Array.isArray(orders) && orders.length > 0 ? orders.length : (sessionDoc.orderIds?.length || 0),
    orderIds: (sessionDoc.orderIds || []).map((id) => String(id)),
    billGroupCount: Array.isArray(billGroups) && billGroups.length > 0 ? billGroups.length : (sessionDoc.billGroupIds?.length || 0),
    orders,
  };
  if (Array.isArray(billGroups) && billGroups.length > 0) {
    formatted.billGroups = billGroups;
  }
  return formatted;
}

export async function recalculateTableSessionTotals(
  sessionId,
  { session = null, now = new Date() } = {}
) {
  if (!sessionId) return null;
  const opts = session ? { session } : {};
  const sessionDoc = await TableSession.findById(sessionId).session(session);
  if (!sessionDoc) return null;

  const matchQuery = buildOrderSessionMatchQuery(sessionDoc);
  const linkedOrders = await Order.find(matchQuery)
    .select('_id orderStatus paymentStatus totalAmount createdAt')
    .sort({ createdAt: 1, _id: 1 })
    .session(session)
    .lean();

  const mergedOrderIds = Array.from(
    new Set([
      ...(sessionDoc.orderIds || []).map((id) => String(id)),
      ...linkedOrders.map((o) => String(o._id)),
    ])
  ).map((id) => new mongoose.Types.ObjectId(id));

  const nonCancelled = linkedOrders.filter(
    (o) => ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(o.orderStatus)
  );

  const totalAmount = roundCurrency(
    nonCancelled.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0)
  );
  const paidAmount = roundCurrency(
    nonCancelled
      .filter((o) => o.paymentStatus === PAYMENT_STATUS.PAID)
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0)
  );
  const pendingAmount = roundCurrency(Math.max(0, totalAmount - paidAmount));

  let paymentStatus = 'PENDING';
  if (nonCancelled.length > 0 && pendingAmount <= 0) {
    paymentStatus = 'PAID';
  } else if (paidAmount > 0 && pendingAmount > 0) {
    paymentStatus = 'PARTIAL';
  }

  sessionDoc.orderIds = mergedOrderIds;
  sessionDoc.totalAmount = totalAmount;
  sessionDoc.paidAmount = paidAmount;
  sessionDoc.pendingAmount = pendingAmount;
  sessionDoc.paymentStatus = paymentStatus;

  const isOpenSession =
    sessionDoc.status === TABLE_SESSION_STATUS.ACTIVE ||
    sessionDoc.status === TABLE_SESSION_STATUS.PAYMENT_PENDING;

  if (isOpenSession) {
    const anyServedOrReadyWithPendingPay =
      nonCancelled.length > 0 &&
      pendingAmount > 0 &&
      nonCancelled.every((o) =>
        [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED].includes(o.orderStatus)
      );
    sessionDoc.status = anyServedOrReadyWithPendingPay
      ? TABLE_SESSION_STATUS.PAYMENT_PENDING
      : TABLE_SESSION_STATUS.ACTIVE;
  }

  await sessionDoc.save(opts);
  return sessionDoc;
}

export async function getOrCreateActiveTableSession({
  tableNumber,
  actorUser = null,
  openedByRole = null,
  assignmentDoc = null,
  session = null,
  now = new Date(),
}) {
  const tblNum = Number(tableNumber);
  const opts = session ? { session } : {};

  let existingOpen = await TableSession.findOne({
    tableNumber: tblNum,
    status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
  }).session(session);

  if (existingOpen) {
    let dirty = false;
    if (!existingOpen.assignmentId && assignmentDoc?._id) {
      existingOpen.assignmentId = assignmentDoc._id;
      dirty = true;
    }
    if (!existingOpen.openedByWaiter && actorUser?.id && actorUser?.role === 'WAITER') {
      existingOpen.openedByWaiter = new mongoose.Types.ObjectId(String(actorUser.id));
      existingOpen.openedByWaiterId = actorUser.adminId || '';
      existingOpen.openedByWaiterName = actorUser.name || '';
      dirty = true;
    }
    if (dirty) await existingOpen.save(opts);
    return { sessionDoc: existingOpen, created: false };
  }

  const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
  if (!tableDoc) {
    throw Object.assign(new Error(`Table 0${tblNum} record not found.`), { statusCode: 404 });
  }

  const { businessDate } = await getRestaurantBusinessContext(session, now);
  const latestSameDay = await TableSession.findOne({
    tableNumber: tblNum,
    businessDate,
  })
    .sort({ sessionNumber: -1 })
    .select('sessionNumber')
    .session(session)
    .lean();

  const nextSessionNumber = Number(latestSameDay?.sessionNumber || 0) + 1;
  const compactDate = String(businessDate || '').replace(/-/g, '') || 'TODAY';
  const sessionCode = `T${String(tblNum).padStart(2, '0')}-${compactDate}-${String(nextSessionNumber).padStart(2, '0')}`;

  const effectiveRole = openedByRole || actorUser?.role || 'WAITER';
  const waiterIdObj =
    tableDoc.assignedWaiter ||
    (effectiveRole === 'WAITER' && actorUser?.id && mongoose.Types.ObjectId.isValid(String(actorUser.id))
      ? new mongoose.Types.ObjectId(String(actorUser.id))
      : null);

  try {
    const [createdDoc] = await TableSession.create(
      [
        {
          sessionCode,
          sessionNumber: nextSessionNumber,
          table: tableDoc._id,
          tableNumber: tblNum,
          seatCount: Math.max(1, Math.min(12, Number(tableDoc.capacity || 4))),
          businessDate,
          assignmentId: assignmentDoc?._id || tableDoc.activeAssignmentId || null,
          status: TABLE_SESSION_STATUS.ACTIVE,
          openedAt: now,
          openedByRole: ['WAITER', 'ADMIN', 'CUSTOMER'].includes(effectiveRole) ? effectiveRole : 'SYSTEM',
          openedByWaiter: waiterIdObj,
          openedByWaiterId: tableDoc.assignedWaiterId || actorUser?.adminId || '',
          openedByWaiterName: tableDoc.assignedWaiterName || actorUser?.name || '',
        },
      ],
      opts
    );

    tableDoc.currentSessionId = createdDoc._id;
    tableDoc.currentStatus = TABLE_STATUS.OCCUPIED;
    tableDoc.occupancyStatus = TABLE_OCCUPANCY.OCCUPIED;
    tableDoc.engagementStatus = TABLE_ENGAGEMENT_STATUS.OCCUPIED;
    tableDoc.engagedAt = tableDoc.engagedAt || createdDoc.openedAt || now;
    if (waiterIdObj && !tableDoc.assignedWaiter) {
      tableDoc.assignedWaiter = waiterIdObj;
      tableDoc.assignedWaiterId = createdDoc.openedByWaiterId || actorUser?.adminId || '';
      tableDoc.assignedWaiterName = createdDoc.openedByWaiterName || actorUser?.name || '';
    }
    await tableDoc.save(opts);

    return { sessionDoc: createdDoc, created: true };
  } catch (err) {
    if (err?.code === 11000) {
      const winner = await TableSession.findOne({
        tableNumber: tblNum,
        status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
      }).session(session);
      if (winner) {
        return { sessionDoc: winner, created: false };
      }
    }
    throw err;
  }
}

export async function attachOrderToTableSession({
  orderDoc,
  tableNumber,
  actorUser = null,
  isWaiterOrder = false,
  session = null,
  now = new Date(),
}) {
  const opts = session ? { session } : {};
  const { sessionDoc } = await getOrCreateActiveTableSession({
    tableNumber,
    actorUser,
    openedByRole: isWaiterOrder ? (actorUser?.role || 'WAITER') : 'CUSTOMER',
    session,
    now,
  });

  await Order.updateOne(
    { _id: orderDoc._id },
    {
      $set: {
        tableSession: sessionDoc._id,
        tableSessionCode: sessionDoc.sessionCode,
      },
    },
    opts
  );

  await TableSession.updateOne(
    { _id: sessionDoc._id },
    { $addToSet: { orderIds: orderDoc._id } },
    opts
  );

  const updatedSession = await recalculateTableSessionTotals(sessionDoc._id, { session, now });
  return { sessionDoc: updatedSession };
}

export async function setAdminTableReleasePassword({
  newPassword,
  actorUser,
}) {
  const raw = String(newPassword || '').trim();
  if (raw.length < 4 || raw.length > 64) {
    throw Object.assign(
      new Error('Table Release Password must be between 4 and 64 characters.'),
      { statusCode: 400 }
    );
  }

  // Ensure the release password cannot accidentally match any active Waiter login password
  const waiters = await User.find({ role: 'WAITER', isActive: { $ne: false } })
    .select('passwordHash adminId name')
    .lean();
  const matches = await Promise.all(
    waiters.map(async (w) =>
      w.passwordHash && (await verifyUserPassword(raw, w.passwordHash)) ? w : null
    )
  );
  const matchedWaiter = matches.find(Boolean);
  if (matchedWaiter) {
    throw Object.assign(
      new Error(
        `For security, the Table Release Password cannot match Waiter "${matchedWaiter.adminId}"'s login password.`
      ),
      { statusCode: 400 }
    );
  }

  const hash = await bcrypt.hash(raw, 10);
  const now = new Date();

  const updated = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const doc = await Setting.findOneAndUpdate(
      { key: 'restaurant' },
      {
        $setOnInsert: { key: 'restaurant' },
        $set: {
          tableReleasePasswordHash: hash,
          tableReleasePasswordUpdatedAt: now,
          tableReleasePasswordUpdatedBy: actorUser?.adminId || 'ADMIN',
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, ...opts }
    );

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'TABLE_RELEASE_PASSWORD_UPDATED',
        entityType: 'SETTING',
        entityId: 'restaurant',
        summary: `Admin "${actorUser?.adminId || 'ADMIN'}" updated the Table Release Password`,
      },
      session
    );

    return {
      hasTableReleasePassword: true,
      tableReleasePasswordUpdatedAt: doc.tableReleasePasswordUpdatedAt,
      tableReleasePasswordUpdatedBy: doc.tableReleasePasswordUpdatedBy,
    };
  });

  return updated;
}

export async function verifyAdminTableReleasePassword({
  candidatePassword,
  actorUser,
  tableNumber,
}) {
  const candidate = String(candidatePassword || '');
  if (!candidate.trim()) {
    throw Object.assign(new Error('Admin Table Release Password is required.'), { statusCode: 400 });
  }

  const settingDoc = await Setting.findOne({ key: 'restaurant' })
    .select('+tableReleasePasswordHash')
    .lean();

  if (!settingDoc?.tableReleasePasswordHash) {
    await recordAuditLog({
      actor: actorUser,
      action: 'TABLE_RELEASE_PASSWORD_FAILED',
      entityType: 'TABLE',
      entityId: `T0${tableNumber}`,
      summary: `Waiter "${actorUser?.adminId}" attempted Table 0${tableNumber} pending-payment release before Admin configured release password`,
      metadata: { tableNumber, reason: 'PASSWORD_NOT_CONFIGURED' },
    });
    throw Object.assign(
      new Error(
        'Table Release Password has not been configured by Admin yet. Ask Admin to set it in Settings.'
      ),
      { statusCode: 403 }
    );
  }

  // Strictly disallow a waiter's own login password from unlocking release even if misconfigured
  if (actorUser?.id && actorUser?.role === 'WAITER') {
    const waiterDoc = await User.findById(actorUser.id).select('passwordHash').lean();
    if (waiterDoc?.passwordHash && (await verifyUserPassword(candidate, waiterDoc.passwordHash))) {
      await recordAuditLog({
        actor: actorUser,
        action: 'TABLE_RELEASE_PASSWORD_FAILED',
        entityType: 'TABLE',
        entityId: `T0${tableNumber}`,
        summary: `Waiter "${actorUser.adminId}" entered Waiter login password for Table 0${tableNumber} release (rejected)`,
        metadata: { tableNumber, reason: 'WAITER_LOGIN_PASSWORD_REJECTED' },
      });
      throw Object.assign(
        new Error('Invalid Table Release Password. Waiter login password cannot be used.'),
        { statusCode: 403 }
      );
    }
  }

  const matches = await bcrypt.compare(candidate, settingDoc.tableReleasePasswordHash);
  if (!matches) {
    await recordAuditLog({
      actor: actorUser,
      action: 'TABLE_RELEASE_PASSWORD_FAILED',
      entityType: 'TABLE',
      entityId: `T0${tableNumber}`,
      summary: `Invalid Table Release Password attempt by "${actorUser?.adminId}" on Table 0${tableNumber}`,
      metadata: { tableNumber, reason: 'INVALID_PASSWORD' },
    });
    throw Object.assign(
      new Error('Invalid Admin Table Release Password. Table remains occupied.'),
      { statusCode: 403 }
    );
  }

  return true;
}

export async function releaseTableWithPendingPayment({
  tableNumber,
  actorUser,
  releasePassword,
  reason = '',
  now = new Date(),
}) {
  const tblNum = Number(tableNumber);
  if (!Number.isInteger(tblNum) || tblNum < 1 || tblNum > 999) {
    throw Object.assign(new Error('Valid tableNumber is required.'), { statusCode: 400 });
  }

  const isAdmin = actorUser?.role === 'ADMIN';
  const preCheckTable = await Table.findOne({ tableNumber: tblNum })
    .select('assignedWaiter currentSessionId currentStatus')
    .lean();
  if (!preCheckTable) {
    throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
  }

  const isAssignedWaiter =
    preCheckTable.assignedWaiter && String(preCheckTable.assignedWaiter) === String(actorUser?.id);
  if (!isAdmin && !isAssignedWaiter) {
    throw Object.assign(
      new Error(`Forbidden: Only the Waiter assigned to Table 0${tblNum} or Admin can release this table.`),
      { statusCode: 403 }
    );
  }

  // Verify dedicated Admin Table Release Password BEFORE mutating anything
  await verifyAdminTableReleasePassword({
    candidatePassword: releasePassword,
    actorUser,
    tableNumber: tblNum,
  });

  const cleanReason = String(reason || '').trim().slice(0, 200) || 'Customer left pending payment — released with Admin password';

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const activeAssign = await TableAssignment.findOne({
      tableNumber: tblNum,
      status: 'ACTIVE',
    }).session(session);

    let sessionDoc = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).session(session);

    const openOrders = await Order.find({
      tableNumber: tblNum,
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      ...(sessionDoc?._id
        ? {
            $or: [
              { tableSession: sessionDoc._id },
              { tableSession: null },
            ],
          }
        : {}),
    }).session(session);

    if (!sessionDoc && openOrders.length === 0 && !activeAssign && tableDoc.currentStatus === TABLE_STATUS.AVAILABLE) {
      throw Object.assign(
        new Error(`Table 0${tblNum} has already been released and has no active session.`),
        { statusCode: 409 }
      );
    }

    if (!sessionDoc) {
      const created = await getOrCreateActiveTableSession({
        tableNumber: tblNum,
        actorUser,
        assignmentDoc: activeAssign,
        session,
        now,
      });
      sessionDoc = created.sessionDoc;
    }

    // Link any unlinked open table orders strictly to this releasing session before releasing table
    for (const ord of openOrders) {
      if (!ord.tableSession) {
        ord.tableSession = sessionDoc._id;
        ord.tableSessionCode = sessionDoc.sessionCode;
      }
      ord.sessionClosedAt = now;
      ord.closedByRole = isAdmin ? 'ADMIN' : 'WAITER';
      ord.closedByWaiterId = actorUser?.adminId || '';
      await ord.save(opts);
    }

    await TableSession.updateOne(
      { _id: sessionDoc._id },
      { $addToSet: { orderIds: { $each: openOrders.map((o) => o._id) } } },
      opts
    );

    const recalced = await recalculateTableSessionTotals(sessionDoc._id, { session, now });
    const pendingAmount = roundCurrency(recalced?.pendingAmount || 0);
    const totalAmount = roundCurrency(recalced?.totalAmount || 0);

    recalced.status = TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT;
    recalced.releasedAt = now;
    recalced.releasedByWaiter =
      actorUser?.id && mongoose.Types.ObjectId.isValid(String(actorUser.id))
        ? new mongoose.Types.ObjectId(String(actorUser.id))
        : null;
    recalced.releasedByWaiterId = actorUser?.adminId || '';
    recalced.releasedByWaiterName = actorUser?.name || '';
    recalced.releaseReason = cleanReason;
    await recalced.save(opts);

    await BillGroup.updateMany(
      {
        sessionId: recalced._id,
        status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
        paymentStatus: { $ne: 'PAID' },
      },
      { $set: { status: BILL_GROUP_STATUS.RELEASED_WITH_PENDING_PAYMENT } },
      opts
    );
    await BillGroup.updateMany(
      {
        sessionId: recalced._id,
        paymentStatus: 'PAID',
        status: { $ne: BILL_GROUP_STATUS.CLOSED },
      },
      { $set: { status: BILL_GROUP_STATUS.CLOSED } },
      opts
    );

    if (activeAssign) {
      activeAssign.status = 'RELEASED';
      activeAssign.releasedAt = now;
      activeAssign.releasedReason = 'RELEASED_PENDING_PAYMENT';
      activeAssign.notes = cleanReason;
      await activeAssign.save(opts);
    }

    // Reset the physical Table so the next customer starts a completely fresh isolated session
    tableDoc.currentSessionId = null;
    tableDoc.currentStatus = TABLE_STATUS.AVAILABLE;
    tableDoc.activeAssignmentId = null;
    tableDoc.assignedWaiter = null;
    tableDoc.assignedWaiterId = '';
    tableDoc.assignedWaiterName = '';
    tableDoc.waiterScannedAt = null;
    tableDoc.engagedAt = null;
    tableDoc.lastReleasedAt = now;
    tableDoc.occupancyStatus = TABLE_OCCUPANCY.AVAILABLE;
    tableDoc.engagementStatus = TABLE_ENGAGEMENT_STATUS.AVAILABLE;
    await tableDoc.save(opts);

    const notificationMsg =
      pendingAmount > 0
        ? `Table 0${tblNum} (${recalced.sessionCode}) released with pending payment of ₹${pendingAmount.toFixed(0)} by ${actorUser?.name || actorUser?.adminId || 'Staff'}.`
        : `Table 0${tblNum} (${recalced.sessionCode}) released with Admin password by ${actorUser?.name || actorUser?.adminId || 'Staff'}.`;

    const [createdAlert] = await Notification.create(
      [
        {
          type: NOTIFICATION_TYPES.TABLE_RELEASED_PENDING_PAYMENT,
          eventKey: `TABLE_RELEASED_PENDING_PAYMENT:${String(recalced._id)}`,
          title: 'TABLE RELEASED WITH PENDING PAYMENT',
          message: notificationMsg.slice(0, 300),
          tableNumber: tblNum,
          orderCode: recalced.sessionCode,
          tableSessionId: activeAssign?._id || null,
          assignedWaiter: actorUser?.id && mongoose.Types.ObjectId.isValid(String(actorUser.id))
            ? new mongoose.Types.ObjectId(String(actorUser.id))
            : null,
          assignedWaiterId: actorUser?.adminId || '',
          assignedWaiterName: actorUser?.name || '',
          targetRoles: ['ADMIN'],
          status: 'ACTIVE',
        },
      ],
      opts
    ).catch((e) => {
      if (e?.code === 11000) return [null];
      throw e;
    });

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'TABLE_RELEASED_PENDING_PAYMENT',
        entityType: 'TABLE_SESSION',
        entityId: String(recalced._id),
        summary: `Released Table 0${tblNum} (${recalced.sessionCode}) with ₹${pendingAmount.toFixed(0)} pending payment`,
        metadata: {
          tableNumber: tblNum,
          sessionId: String(recalced._id),
          sessionCode: recalced.sessionCode,
          totalAmount,
          pendingAmount,
          orderCount: openOrders.length,
          reason: cleanReason,
        },
      },
      session
    );

    return {
      releasedSession: formatTableSessionSummary(recalced.toObject(), openOrders.map((o) => o.toObject())),
      table: tableDoc.toObject(),
      releasedOrders: openOrders.map((o) => o.toObject()),
      notification: createdAlert ? createdAlert.toObject() : null,
    };
  });
}

export async function closeTableSessionNormallyByAdmin({
  tableNumber,
  actorUser,
  collectPayment = false,
  paymentMethod = PAYMENT_METHODS.CASH,
  now = new Date(),
}) {
  const tblNum = Number(tableNumber);
  if (!Number.isInteger(tblNum) || tblNum < 1 || tblNum > 999) {
    throw Object.assign(new Error('Valid tableNumber is required.'), { statusCode: 400 });
  }
  if (actorUser?.role !== 'ADMIN') {
    throw Object.assign(
      new Error('Only Admin can close a table session normally. Use password-protected release if payment is pending.'),
      { statusCode: 403 }
    );
  }

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const activeAssign = await TableAssignment.findOne({
      tableNumber: tblNum,
      status: 'ACTIVE',
    }).session(session);

    let sessionDoc = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).session(session);

    const openOrders = await Order.find({
      tableNumber: tblNum,
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      ...(sessionDoc?._id
        ? {
            $or: [
              { tableSession: sessionDoc._id },
              { tableSession: null },
            ],
          }
        : {}),
    }).session(session);

    if (!sessionDoc && openOrders.length === 0 && !activeAssign && tableDoc.currentStatus === TABLE_STATUS.AVAILABLE) {
      throw Object.assign(new Error(`Table 0${tblNum} does not have an open session.`), {
        statusCode: 409,
      });
    }

    const cleanPayMethod = Object.values(PAYMENT_METHODS).includes(String(paymentMethod).toUpperCase())
      ? String(paymentMethod).toUpperCase()
      : PAYMENT_METHODS.CASH;

    if (sessionDoc && !collectPayment) {
      const sessionBillGroups = await BillGroup.find({
        sessionId: sessionDoc._id,
        status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
      })
        .select('groupName billGroupId pendingAmount paymentStatus orderIds')
        .session(session)
        .lean();

      const unpaidGroups = sessionBillGroups.filter(
        (g) => g.paymentStatus !== 'PAID' && (Number(g.pendingAmount || 0) > 0 || (g.orderIds || []).length > 0)
      );
      if (unpaidGroups.length > 0) {
        const list = unpaidGroups
          .map((g) => `${g.groupName} (₹${Number(g.pendingAmount || 0).toFixed(0)})`)
          .join(', ');
        throw Object.assign(
          new Error(
            `Cannot close Table 0${tblNum} normally while bill groups still have pending payments: ${list}. Collect those bills first or use Password-Protected Release.`
          ),
          { statusCode: 409 }
        );
      }
    }

    for (const ord of openOrders) {
      if (ord.paymentStatus !== PAYMENT_STATUS.PAID) {
        if (!collectPayment) {
          throw Object.assign(
            new Error(
              `Order ${ord.orderCode} has pending payment (₹${Number(ord.totalAmount || 0).toFixed(0)}). Collect & verify payment before closing Table 0${tblNum}, or use Release Table with Pending Payment.`
            ),
            { statusCode: 409 }
          );
        }
        ord.paymentStatus = PAYMENT_STATUS.PAID;
        ord.paidAt = ord.paidAt || now;
        ord.paymentMethod = cleanPayMethod;
      }

      if (Array.isArray(ord.items)) {
        for (const it of ord.items) {
          if (it.itemStatus !== 'CANCELLED' && it.itemStatus !== 'SERVED') {
            it.itemStatus = 'SERVED';
            it.servedQuantity = Number(it.quantity || 1);
            it.servedAt = it.servedAt || now;
          }
        }
        ord.markModified('items');
      }
      if (
        ord.orderStatus !== ORDER_STATUS.SERVED &&
        ord.orderStatus !== ORDER_STATUS.COMPLETED
      ) {
        ord.orderStatus = ORDER_STATUS.SERVED;
        ord.servedAt = ord.servedAt || now;
        ord.completedAt = ord.completedAt || now;
      }

      ord.sessionClosedAt = now;
      ord.closedByRole = 'ADMIN';
      ord.closedByWaiterId = actorUser?.adminId || 'ADMIN';
      if (sessionDoc?._id && !ord.tableSession) {
        ord.tableSession = sessionDoc._id;
        ord.tableSessionCode = sessionDoc.sessionCode;
      }
      await ord.save(opts);
    }

    if (sessionDoc) {
      await BillGroup.updateMany(
        { sessionId: sessionDoc._id, status: { $ne: BILL_GROUP_STATUS.CLOSED } },
        {
          $set: {
            status: BILL_GROUP_STATUS.CLOSED,
            ...(collectPayment
              ? {
                  paymentStatus: 'PAID',
                  paymentMethod: cleanPayMethod,
                  settledAt: now,
                  settledById: actorUser?.adminId || 'ADMIN',
                  settledByName: actorUser?.name || 'Admin',
                }
              : {}),
          },
        },
        opts
      );
      await TableSession.updateOne(
        { _id: sessionDoc._id },
        { $addToSet: { orderIds: { $each: openOrders.map((o) => o._id) } } },
        opts
      );
      const recalced = await recalculateTableSessionTotals(sessionDoc._id, { session, now });
      recalced.status = TABLE_SESSION_STATUS.CLOSED;
      recalced.closedAt = now;
      recalced.settledAt = now;
      recalced.closedByRole = 'ADMIN';
      recalced.closedByUser = mongoose.Types.ObjectId.isValid(String(actorUser.id))
        ? new mongoose.Types.ObjectId(String(actorUser.id))
        : null;
      recalced.closedById = actorUser.adminId || 'ADMIN';
      recalced.closedByName = actorUser.name || 'Admin';
      recalced.settledById = actorUser.adminId || 'ADMIN';
      recalced.settledByName = actorUser.name || 'Admin';
      await recalced.save(opts);
      sessionDoc = recalced;
    }

    if (activeAssign) {
      activeAssign.status = 'RELEASED';
      activeAssign.releasedAt = now;
      activeAssign.releasedReason = 'SESSION_CLOSED';
      await activeAssign.save(opts);
    }

    tableDoc.currentSessionId = null;
    tableDoc.currentStatus = TABLE_STATUS.AVAILABLE;
    tableDoc.activeAssignmentId = null;
    tableDoc.assignedWaiter = null;
    tableDoc.assignedWaiterId = '';
    tableDoc.assignedWaiterName = '';
    tableDoc.waiterScannedAt = null;
    tableDoc.engagedAt = null;
    tableDoc.lastReleasedAt = now;
    tableDoc.occupancyStatus = TABLE_OCCUPANCY.AVAILABLE;
    tableDoc.engagementStatus = TABLE_ENGAGEMENT_STATUS.AVAILABLE;
    await tableDoc.save(opts);

    await Notification.updateMany(
      {
        tableNumber: tblNum,
        status: 'ACTIVE',
        type: { $in: [NOTIFICATION_TYPES.PAYMENT_PENDING] },
      },
      {
        $set: {
          status: 'RESOLVED',
          resolvedAt: now,
          resolvedReason: 'TABLE_SESSION_CLOSED',
        },
      },
      opts
    );

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'TABLE_SESSION_CLOSED',
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `Admin "${actorUser.adminId}" closed Table 0${tblNum} (${openOrders.length} order(s) settled & archived)`,
        metadata: {
          tableNumber: tblNum,
          sessionId: sessionDoc ? String(sessionDoc._id) : null,
          sessionCode: sessionDoc?.sessionCode || '',
          orderCount: openOrders.length,
        },
      },
      session
    );

    return {
      tableNumber: tblNum,
      closedSession: sessionDoc ? formatTableSessionSummary(sessionDoc.toObject()) : null,
      closedOrders: openOrders.map((o) => o.toObject()),
      table: tableDoc.toObject(),
    };
  });
}

export async function settleReleasedSessionPayment({
  sessionIdParam,
  actorUser,
  paymentMethod = PAYMENT_METHODS.CASH,
  now = new Date(),
}) {
  const key = String(sessionIdParam || '').trim();
  if (!key) {
    throw Object.assign(new Error('Valid Table Session ID or code is required.'), { statusCode: 400 });
  }
  const cleanPayMethod = Object.values(PAYMENT_METHODS).includes(String(paymentMethod).toUpperCase())
    ? String(paymentMethod).toUpperCase()
    : PAYMENT_METHODS.CASH;

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const query = mongoose.Types.ObjectId.isValid(key)
      ? { _id: key }
      : { sessionCode: key };

    const sessionDoc = await TableSession.findOne(query).session(session);
    if (!sessionDoc) {
      throw Object.assign(new Error('Table session not found.'), { statusCode: 404 });
    }
    if (sessionDoc.status !== TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT) {
      throw Object.assign(
        new Error(`Session ${sessionDoc.sessionCode} has status "${sessionDoc.status}" and is not awaiting pending-release collection.`),
        { statusCode: 409 }
      );
    }

    const matchQuery = buildOrderSessionMatchQuery(sessionDoc);
    const sessionOrders = await Order.find(matchQuery).session(session);
    const updatedOrders = [];

    for (const ord of sessionOrders) {
      if (
        ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(ord.orderStatus) &&
        ord.paymentStatus !== PAYMENT_STATUS.PAID
      ) {
        ord.paymentStatus = PAYMENT_STATUS.PAID;
        ord.paidAt = ord.paidAt || now;
        ord.paymentMethod = cleanPayMethod;
        if (!ord.sessionClosedAt) {
          ord.sessionClosedAt = now;
        }
        await ord.save(opts);
      }
      updatedOrders.push(ord.toObject());
    }

    const recalced = await recalculateTableSessionTotals(sessionDoc._id, { session, now });
    recalced.status = TABLE_SESSION_STATUS.CLOSED;
    recalced.closedAt = recalced.closedAt || now;
    recalced.settledAt = now;
    recalced.settledById = actorUser?.adminId || 'ADMIN';
    recalced.settledByName = actorUser?.name || 'Admin';
    await recalced.save(opts);

    await BillGroup.updateMany(
      { sessionId: recalced._id },
      {
        $set: {
          status: BILL_GROUP_STATUS.CLOSED,
          paymentStatus: 'PAID',
          paymentMethod: cleanPayMethod,
          settledAt: now,
          settledById: actorUser?.adminId || 'ADMIN',
          settledByName: actorUser?.name || 'Admin',
          pendingAmount: 0,
        },
      },
      opts
    );

    await Notification.updateMany(
      {
        status: 'ACTIVE',
        $or: [
          { eventKey: `TABLE_RELEASED_PENDING_PAYMENT:${String(recalced._id)}` },
          { orderCode: recalced.sessionCode },
          { order: { $in: sessionOrders.map((o) => o._id) } },
        ],
      },
      {
        $set: {
          status: 'RESOLVED',
          resolvedAt: now,
          resolvedReason: 'PAYMENT_VERIFIED',
        },
      },
      opts
    );

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'RELEASED_SESSION_SETTLED',
        entityType: 'TABLE_SESSION',
        entityId: String(recalced._id),
        summary: `Admin "${actorUser?.adminId || 'ADMIN'}" collected ₹${Number(recalced.totalAmount || 0).toFixed(0)} (${cleanPayMethod}) for released ${recalced.sessionCode}`,
        metadata: {
          tableNumber: recalced.tableNumber,
          sessionId: String(recalced._id),
          sessionCode: recalced.sessionCode,
          paymentMethod: cleanPayMethod,
          amountCollected: recalced.totalAmount,
        },
      },
      session
    );

    return {
      settledSession: formatTableSessionSummary(recalced.toObject(), updatedOrders),
      updatedOrders,
    };
  });
}

export async function listReleasedPendingPaymentSessions() {
  const sessions = await TableSession.find({
    status: TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT,
  })
    .sort({ releasedAt: -1, createdAt: -1 })
    .limit(50)
    .lean();

  if (sessions.length === 0) return [];

  const allSessionIds = sessions.map((s) => s._id);
  const allOrderIds = sessions.flatMap((s) => s.orderIds || []);

  const orders = await Order.find({
    $or: [
      { tableSession: { $in: allSessionIds } },
      ...(allOrderIds.length ? [{ _id: { $in: allOrderIds } }] : []),
    ],
  })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  return sessions.map((sess) => {
    const idSet = new Set((sess.orderIds || []).map((id) => String(id)));
    const matchingOrders = orders.filter(
      (o) => String(o.tableSession || '') === String(sess._id) || idSet.has(String(o._id))
    );
    return formatTableSessionSummary(sess, matchingOrders);
  });
}
