import mongoose from 'mongoose';
import { ORDER_STATUS, NOTIFICATION_TYPES } from '../constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';
import {
  BILL_GROUP_STATUS,
  TABLE_OCCUPANCY,
  TABLE_SESSION_STATUS,
  TABLE_STATUS,
} from '../constants/tables.js';
import { withMongoTransaction } from '../config/db.js';
import { BillGroup } from '../models/BillGroup.js';
import { Notification } from '../models/Notification.js';
import { Order } from '../models/Order.js';
import { Table } from '../models/Table.js';
import { TableSession } from '../models/TableSession.js';
import { recordAuditLog } from './auditService.js';
import { getOrCreateActiveTableSession, recalculateTableSessionTotals } from './tableSessionService.js';
import { computeTableEngagementStatus, syncTableStateDoc } from './tableQrService.js';
import { roundCurrency } from '../utils/pricing.js';

export function parseSeatNumber(rawSeat) {
  if (typeof rawSeat === 'number' && Number.isInteger(rawSeat)) return rawSeat;
  const str = String(rawSeat || '').trim().toUpperCase();
  const m = /^(?:SEAT\s*|S)?(\d{1,2})$/.exec(str);
  return m ? Number(m[1]) : NaN;
}

export function formatSeatId(seatNum) {
  return `S${Number(seatNum)}`;
}

export function formatSeatLabel(seatId) {
  const num = parseSeatNumber(seatId);
  return Number.isInteger(num) && num >= 1 ? `Seat ${num}` : String(seatId || '');
}

export function normalizeSeatList(rawSeats, seatCount = 4, { allowEmpty = false } = {}) {
  const list = Array.isArray(rawSeats)
    ? rawSeats
    : rawSeats !== undefined && rawSeats !== null && String(rawSeats).trim() !== ''
      ? String(rawSeats).split(',')
      : [];

  const uniqueNums = new Set();
  for (const item of list) {
    const num = parseSeatNumber(item);
    if (!Number.isInteger(num) || num < 1 || num > Number(seatCount || 4)) {
      throw Object.assign(
        new Error(`Invalid seat "${item}". Table has seats 1 to ${Number(seatCount || 4)}.`),
        { statusCode: 400 }
      );
    }
    uniqueNums.add(num);
  }

  const normalized = Array.from(uniqueNums)
    .sort((a, b) => a - b)
    .map(formatSeatId);

  if (!allowEmpty && normalized.length === 0) {
    throw Object.assign(new Error('Please select at least one seat for the bill group.'), {
      statusCode: 400,
    });
  }
  return normalized;
}

export function buildSeatsMap(seatCount = 4, billGroups = []) {
  const count = Math.max(1, Math.min(20, Number(seatCount || 4)));
  const openGroups = (billGroups || []).filter(
    (bg) => bg.status === BILL_GROUP_STATUS.ACTIVE || bg.status === BILL_GROUP_STATUS.PAYMENT_PENDING
  );

  const seatToOpenGroup = new Map();
  for (const bg of openGroups) {
    for (const sId of bg.seatIds || []) {
      const canonical = formatSeatId(parseSeatNumber(sId));
      if (!seatToOpenGroup.has(canonical)) {
        seatToOpenGroup.set(canonical, bg);
      }
    }
  }

  const seats = [];
  for (let i = 1; i <= count; i += 1) {
    const seatId = formatSeatId(i);
    const owner = seatToOpenGroup.get(seatId) || null;
    seats.push({
      seatId,
      seatNumber: i,
      label: `Seat ${i}`,
      status: owner ? 'OCCUPIED' : 'AVAILABLE',
      billGroup: owner ? String(owner._id) : null,
      billGroupId: owner ? owner.billGroupId : null,
      groupName: owner ? owner.groupName : '',
      paymentStatus: owner ? owner.paymentStatus : '',
    });
  }
  return seats;
}

export function formatBillGroupSummary(bgDoc, orders = [], { stripSensitivePaymentMeta = false } = {}) {
  if (!bgDoc) return null;
  const formattedOrders = Array.isArray(orders) ? orders : [];
  const itemSummaryMap = new Map();

  for (const ord of formattedOrders) {
    if (ord.orderStatus === ORDER_STATUS.CANCELLED || ord.orderStatus === ORDER_STATUS.REJECTED) {
      continue;
    }
    for (const it of ord.items || []) {
      if (it.itemStatus === 'CANCELLED') continue;
      const key = `${it.productName || 'Item'}::${it.seatId || ''}`;
      const existing = itemSummaryMap.get(key) || {
        productName: it.productName,
        quantity: 0,
        seatId: it.seatId || '',
        lineTotal: 0,
      };
      existing.quantity += Number(it.quantity || 0);
      existing.lineTotal = roundCurrency(
        existing.lineTotal + Number(it.finalLineTotal ?? it.lineTotal ?? 0)
      );
      itemSummaryMap.set(key, existing);
    }
  }

  const summary = {
    _id: String(bgDoc._id),
    billGroupId: bgDoc.billGroupId,
    groupCode: bgDoc.groupCode,
    groupName: bgDoc.groupName,
    sessionId: String(bgDoc.sessionId),
    sessionCode: bgDoc.sessionCode || '',
    tableNumber: Number(bgDoc.tableNumber),
    seatIds: bgDoc.seatIds || [],
    seatLabels: (bgDoc.seatIds || []).map(formatSeatLabel),
    status: bgDoc.status,
    subtotal: roundCurrency(bgDoc.subtotal || 0),
    discount: roundCurrency(bgDoc.discount || 0),
    tax: roundCurrency(bgDoc.tax || 0),
    totalAmount: roundCurrency(bgDoc.totalAmount || 0),
    paidAmount: roundCurrency(bgDoc.paidAmount || 0),
    pendingAmount: roundCurrency(bgDoc.pendingAmount || 0),
    paymentStatus: bgDoc.paymentStatus || 'PENDING',
    orderCount: formattedOrders.length || (bgDoc.orderIds?.length || 0),
    orderIds: (bgDoc.orderIds || []).map((id) => String(id)),
    orders: formattedOrders,
    itemsSummary: Array.from(itemSummaryMap.values()),
    openedByWaiterId: bgDoc.openedByWaiterId || '',
    openedByWaiterName: bgDoc.openedByWaiterName || '',
    createdAt: bgDoc.createdAt || null,
    settledAt: bgDoc.settledAt || null,
  };

  if (!stripSensitivePaymentMeta) {
    summary.paymentMethod = bgDoc.paymentMethod || '';
    summary.settledById = bgDoc.settledById || '';
    summary.settledByName = bgDoc.settledByName || '';
  }

  return summary;
}

export async function recalculateBillGroupTotals(
  billGroupIdOrObjId,
  { session = null, now = new Date() } = {}
) {
  if (!billGroupIdOrObjId) return null;
  const opts = session ? { session } : {};
  const query = mongoose.Types.ObjectId.isValid(String(billGroupIdOrObjId))
    ? { _id: billGroupIdOrObjId }
    : { billGroupId: String(billGroupIdOrObjId) };

  const bgDoc = await BillGroup.findOne(query).session(session);
  if (!bgDoc) return null;

  const linkedOrders = await Order.find({
    $or: [
      { billGroup: bgDoc._id },
      ...(Array.isArray(bgDoc.orderIds) && bgDoc.orderIds.length > 0
        ? [{ _id: { $in: bgDoc.orderIds } }]
        : []),
    ],
  })
    .select(
      '_id orderStatus paymentStatus paymentMethod subtotalAmount totalSavingsAmount couponDiscountAmount taxAmount totalAmount createdAt'
    )
    .sort({ createdAt: 1, _id: 1 })
    .session(session)
    .lean();

  const mergedOrderIds = Array.from(
    new Set([
      ...(bgDoc.orderIds || []).map((id) => String(id)),
      ...linkedOrders.map((o) => String(o._id)),
    ])
  ).map((id) => new mongoose.Types.ObjectId(id));

  const nonCancelled = linkedOrders.filter(
    (o) => ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(o.orderStatus)
  );

  const subtotal = roundCurrency(
    nonCancelled.reduce((s, o) => s + Number(o.subtotalAmount ?? o.totalAmount ?? 0), 0)
  );
  const discount = roundCurrency(
    nonCancelled.reduce((s, o) => s + Number(o.totalSavingsAmount ?? o.couponDiscountAmount ?? 0), 0)
  );
  const tax = roundCurrency(
    nonCancelled.reduce((s, o) => s + Number(o.taxAmount ?? 0), 0)
  );
  const totalAmount = roundCurrency(
    nonCancelled.reduce((s, o) => s + Number(o.totalAmount ?? 0), 0)
  );
  const paidAmount = roundCurrency(
    nonCancelled
      .filter((o) => o.paymentStatus === PAYMENT_STATUS.PAID)
      .reduce((s, o) => s + Number(o.totalAmount ?? 0), 0)
  );
  const pendingAmount = roundCurrency(Math.max(0, totalAmount - paidAmount));

  bgDoc.orderIds = mergedOrderIds;
  bgDoc.subtotal = subtotal;
  bgDoc.discount = discount;
  bgDoc.tax = tax;
  bgDoc.totalAmount = totalAmount;
  bgDoc.paidAmount = paidAmount;
  bgDoc.pendingAmount = pendingAmount;

  const isClosedLifecycle =
    bgDoc.status === BILL_GROUP_STATUS.CLOSED ||
    bgDoc.status === BILL_GROUP_STATUS.RELEASED_WITH_PENDING_PAYMENT;

  if (!isClosedLifecycle) {
    if (nonCancelled.length > 0 && pendingAmount <= 0) {
      bgDoc.paymentStatus = 'PAID';
      bgDoc.status = BILL_GROUP_STATUS.PAID;
      bgDoc.settledAt = bgDoc.settledAt || now;
    } else if (bgDoc.status !== BILL_GROUP_STATUS.PAID) {
      bgDoc.paymentStatus = 'PENDING';
      const allServed =
        nonCancelled.length > 0 &&
        nonCancelled.every((o) =>
          [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED].includes(o.orderStatus)
        );
      bgDoc.status =
        allServed && pendingAmount > 0
          ? BILL_GROUP_STATUS.PAYMENT_PENDING
          : BILL_GROUP_STATUS.ACTIVE;
    }
  } else if (nonCancelled.length > 0 && pendingAmount <= 0) {
    bgDoc.paymentStatus = 'PAID';
  }

  await bgDoc.save(opts);
  return bgDoc;
}

function resolveNextGroupCode(existingGroups = []) {
  const used = new Set((existingGroups || []).map((g) => String(g.groupCode || '').toUpperCase()));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 0; i < letters.length; i += 1) {
    if (!used.has(letters[i])) return letters[i];
  }
  let idx = 1;
  while (used.has(`G${idx}`)) idx += 1;
  return `G${idx}`;
}

export async function createBillGroupInSession({
  tableNumber,
  sessionId = '',
  seatIds,
  groupName = '',
  clientRequestId = '',
  actorUser = null,
  session = null,
  now = new Date(),
}) {
  const tblNum = Number(tableNumber);
  const opts = session ? { session } : {};
  const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
  if (!tableDoc) {
    throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
  }

  const seatCount = Math.max(1, Math.min(12, Number(tableDoc.capacity || 4)));

  const { sessionDoc } = await getOrCreateActiveTableSession({
    tableNumber: tblNum,
    actorUser,
    openedByRole: actorUser?.role || 'WAITER',
    session,
    now,
  });

  if (sessionId && String(sessionId).trim()) {
    const cleanSessionParam = String(sessionId).trim();
    if (
      String(sessionDoc._id) !== cleanSessionParam &&
      String(sessionDoc.sessionCode) !== cleanSessionParam
    ) {
      throw Object.assign(
        new Error('Table session is no longer active or has changed. Refresh the table and try again.'),
        { statusCode: 409 }
      );
    }
  }

  const cleanRequestId = String(clientRequestId || '').trim().slice(0, 80);
  if (cleanRequestId) {
    const existingByReq = await BillGroup.findOne({
      sessionId: sessionDoc._id,
      clientRequestId: cleanRequestId,
    }).session(session);
    if (existingByReq) {
      return { billGroup: existingByReq, sessionDoc, deduplicated: true };
    }
  }

  const normalizedSeats = normalizeSeatList(seatIds, seatCount);

  if (Number(sessionDoc.seatCount || 0) !== seatCount) {
    sessionDoc.seatCount = seatCount;
  }

  const existingGroups = await BillGroup.find({ sessionId: sessionDoc._id })
    .session(session)
    .lean();

  const openGroups = existingGroups.filter(
    (g) => g.status === BILL_GROUP_STATUS.ACTIVE || g.status === BILL_GROUP_STATUS.PAYMENT_PENDING
  );

  for (const g of openGroups) {
    const overlap = (g.seatIds || []).filter((s) => normalizedSeats.includes(formatSeatId(parseSeatNumber(s))));
    if (overlap.length > 0) {
      throw Object.assign(
        new Error(
          `${overlap.map(formatSeatLabel).join(', ')} already assigned to ${g.groupName} (${g.billGroupId}). Use Move Seat to reassign seats.`
        ),
        { statusCode: 409 }
      );
    }
  }

  const nextCode = resolveNextGroupCode(existingGroups);
  const cleanGroupName = String(groupName || '').trim().slice(0, 64) || `Bill ${nextCode}`;
  const duplicateName = existingGroups.some(
    (g) => String(g.groupName || '').trim().toLowerCase() === cleanGroupName.toLowerCase()
  );
  const finalGroupName = duplicateName ? `${cleanGroupName} (${nextCode})` : cleanGroupName;
  let billGroupId = `${sessionDoc.sessionCode}-${nextCode}`;
  let collisionGuard = 0;
  while (
    (await BillGroup.findOne({ billGroupId }).select('_id').session(session).lean()) &&
    collisionGuard < 20
  ) {
    collisionGuard += 1;
    billGroupId = `${sessionDoc.sessionCode}-${nextCode}-${Date.now().toString(36).slice(-4)}${collisionGuard}`;
  }

  let createdDoc;
  try {
    const [inserted] = await BillGroup.create(
      [
        {
          billGroupId,
          groupCode: nextCode,
          groupName: finalGroupName,
          sessionId: sessionDoc._id,
          sessionCode: sessionDoc.sessionCode,
          table: tableDoc._id,
          tableNumber: tblNum,
          seatIds: normalizedSeats,
          status: BILL_GROUP_STATUS.ACTIVE,
          paymentStatus: 'PENDING',
          openedByWaiter:
            actorUser?.id && mongoose.Types.ObjectId.isValid(String(actorUser.id))
              ? new mongoose.Types.ObjectId(String(actorUser.id))
              : null,
          openedByWaiterId: actorUser?.adminId || '',
          openedByWaiterName: actorUser?.name || '',
          ...(cleanRequestId ? { clientRequestId: cleanRequestId } : {}),
        },
      ],
      opts
    );
    createdDoc = inserted;
  } catch (err) {
    if (err?.code === 11000 && cleanRequestId) {
      const winner = await BillGroup.findOne({
        sessionId: sessionDoc._id,
        clientRequestId: cleanRequestId,
      }).session(session);
      if (winner) {
        return { billGroup: winner, sessionDoc, deduplicated: true };
      }
    }
    throw err;
  }

  await TableSession.updateOne(
    { _id: sessionDoc._id },
    {
      $set: { seatCount },
      $addToSet: { billGroupIds: createdDoc._id },
    },
    opts
  );

  tableDoc.currentSessionId = sessionDoc._id;
  tableDoc.engagedAt = tableDoc.engagedAt || sessionDoc.openedAt || now;
  if (tableDoc.currentStatus === TABLE_STATUS.AVAILABLE) {
    tableDoc.currentStatus = TABLE_STATUS.OCCUPIED;
  }
  if (tableDoc.occupancyStatus === TABLE_OCCUPANCY.AVAILABLE) {
    tableDoc.occupancyStatus = TABLE_OCCUPANCY.OCCUPIED;
  }
  if (!tableDoc.assignedWaiter && actorUser?.role === 'WAITER' && actorUser?.id && mongoose.Types.ObjectId.isValid(String(actorUser.id))) {
    tableDoc.assignedWaiter = new mongoose.Types.ObjectId(String(actorUser.id));
    tableDoc.assignedWaiterId = actorUser.adminId || '';
    tableDoc.assignedWaiterName = actorUser.name || '';
  }
  await tableDoc.save(opts);

  await recordAuditLog(
    {
      actor: actorUser,
      action: 'BILL_GROUP_CREATED',
      entityType: 'BILL_GROUP',
      entityId: String(createdDoc._id),
      summary: `Created ${createdDoc.groupName} (${createdDoc.billGroupId}) on Table 0${tblNum} for ${normalizedSeats.map(formatSeatLabel).join(', ')}`,
      metadata: {
        tableNumber: tblNum,
        sessionId: String(sessionDoc._id),
        sessionCode: sessionDoc.sessionCode,
        billGroupId: createdDoc.billGroupId,
        groupName: createdDoc.groupName,
        seatIds: normalizedSeats,
      },
    },
    session
  );

  return { billGroup: createdDoc, sessionDoc, deduplicated: false };
}

export async function createBillGroupForTable({
  tableNumber,
  sessionId = '',
  seatIds,
  groupName = '',
  clientRequestId = '',
  actorUser = null,
  now = new Date(),
}) {
  return withMongoTransaction(async (session) => {
    const res = await createBillGroupInSession({
      tableNumber,
      sessionId,
      seatIds,
      groupName,
      clientRequestId,
      actorUser,
      session,
      now,
    });
    const summary = formatBillGroupSummary(res.billGroup.toObject(), []);
    return {
      billGroup: summary,
      billGroupId: summary.billGroupId,
      tableId: String(res.sessionDoc.table || ''),
      sessionCode: res.sessionDoc.sessionCode,
      sessionId: String(res.sessionDoc._id),
      tableNumber: Number(tableNumber),
      deduplicated: Boolean(res.deduplicated),
    };
  });
}

export async function resolveOrCreateBillGroupForOrder({
  tableNumber,
  sessionDoc,
  billGroupIdParam = '',
  seatIdsParam = [],
  groupName = '',
  createBillGroup = false,
  actorUser = null,
  isWaiterOrder = false,
  session = null,
  now = new Date(),
}) {
  const opts = session ? { session } : {};
  const tblNum = Number(tableNumber);
  const seatCount = Math.max(1, Math.min(12, Number(sessionDoc.seatCount || 4)));

  const existingGroups = await BillGroup.find({ sessionId: sessionDoc._id })
    .sort({ createdAt: 1, _id: 1 })
    .session(session);

  const openGroups = existingGroups.filter(
    (g) => g.status === BILL_GROUP_STATUS.ACTIVE || g.status === BILL_GROUP_STATUS.PAYMENT_PENDING
  );

  const cleanBgParam = String(billGroupIdParam || '').trim();
  const normalizedRequestedSeats =
    Array.isArray(seatIdsParam) && seatIdsParam.length > 0
      ? normalizeSeatList(seatIdsParam, seatCount, { allowEmpty: true })
      : typeof seatIdsParam === 'string' && seatIdsParam.trim()
        ? normalizeSeatList(seatIdsParam, seatCount, { allowEmpty: true })
        : [];

  if (cleanBgParam) {
    const matched = existingGroups.find(
      (g) =>
        String(g._id) === cleanBgParam ||
        String(g.billGroupId).toLowerCase() === cleanBgParam.toLowerCase() ||
        String(g.groupCode).toLowerCase() === cleanBgParam.toLowerCase()
    );
    if (!matched) {
      throw Object.assign(
        new Error(`Bill group "${cleanBgParam}" does not belong to the active session of Table 0${tblNum}.`),
        { statusCode: 400 }
      );
    }
    if (
      ![BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING].includes(matched.status) ||
      matched.paymentStatus === 'PAID'
    ) {
      throw Object.assign(
        new Error(
          `Cannot place orders into ${matched.groupName} because it is already ${matched.status}. Create a new bill group instead.`
        ),
        { statusCode: 409 }
      );
    }

    const effectiveSeatIds = normalizedRequestedSeats.length
      ? normalizedRequestedSeats.filter((s) => matched.seatIds.includes(s)).length
        ? normalizedRequestedSeats
        : matched.seatIds
      : matched.seatIds;

    return {
      billGroupDoc: matched,
      effectiveSeatIds,
      autoCreated: false,
    };
  }

  // If explicit seat(s) were supplied without billGroupId
  if (normalizedRequestedSeats.length > 0 && !createBillGroup) {
    const matchingOpen = openGroups.filter((g) =>
      normalizedRequestedSeats.some((s) => g.seatIds.includes(s))
    );
    if (matchingOpen.length === 1) {
      const target = matchingOpen[0];
      return {
        billGroupDoc: target,
        effectiveSeatIds: normalizedRequestedSeats,
        autoCreated: false,
      };
    }
    if (matchingOpen.length > 1) {
      throw Object.assign(
        new Error(
          `Selected seats span multiple bill groups (${matchingOpen.map((g) => g.groupName).join(', ')}). Specify a target billGroupId.`
        ),
        { statusCode: 400 }
      );
    }

    // No open group owns those seats yet -> create a new bill group cleanly for those seats
    const created = await createBillGroupInSession({
      tableNumber: tblNum,
      seatIds: normalizedRequestedSeats,
      groupName,
      actorUser,
      session,
      now,
    });
    return {
      billGroupDoc: created.billGroup,
      effectiveSeatIds: created.billGroup.seatIds,
      autoCreated: true,
    };
  }

  if (createBillGroup || openGroups.length === 0) {
    const occupiedSeatSet = new Set(openGroups.flatMap((g) => g.seatIds || []));
    let chosenSeats = normalizedRequestedSeats;
    if (chosenSeats.length === 0) {
      let freeSeat = null;
      for (let i = 1; i <= seatCount; i += 1) {
        const sId = formatSeatId(i);
        if (!occupiedSeatSet.has(sId)) {
          freeSeat = sId;
          break;
        }
      }
      if (!freeSeat) {
        throw Object.assign(
          new Error(`All ${seatCount} seats on Table 0${tblNum} are occupied. Select an existing Bill Group.`),
          { statusCode: 409 }
        );
      }
      chosenSeats = [freeSeat];
    }

    const created = await createBillGroupInSession({
      tableNumber: tblNum,
      seatIds: chosenSeats,
      groupName,
      actorUser,
      session,
      now,
    });
    return {
      billGroupDoc: created.billGroup,
      effectiveSeatIds: created.billGroup.seatIds,
      autoCreated: true,
    };
  }

  // Waiter order without billGroupId/seatIds when open bill groups ALREADY exist on this table
  if (isWaiterOrder && openGroups.length > 0) {
    if (openGroups.length === 1 && !createBillGroup) {
      return {
        billGroupDoc: openGroups[0],
        effectiveSeatIds: openGroups[0].seatIds,
        autoCreated: false,
      };
    }
    throw Object.assign(
      new Error(
        `Table 0${tblNum} has ${openGroups.length} active bill groups (${openGroups.map((g) => g.groupName).join(', ')}). Select the customer's Bill Group or Seat before placing this order.`
      ),
      { statusCode: 400 }
    );
  }

  // Customer web order default fallback when single open group exists
  return {
    billGroupDoc: openGroups[0],
    effectiveSeatIds: openGroups[0].seatIds,
    autoCreated: false,
  };
}

export async function moveSeatBetweenBillGroups({
  tableNumber,
  seatId,
  fromBillGroupId = '',
  toBillGroupId,
  confirmed = false,
  actorUser = null,
  now = new Date(),
}) {
  if (!confirmed) {
    throw Object.assign(
      new Error('Confirmation is required to move a seat to another bill group.'),
      { statusCode: 400 }
    );
  }
  const tblNum = Number(tableNumber);
  const toId = String(toBillGroupId || '').trim();
  if (!toId) {
    throw Object.assign(new Error('Target bill group ID is required.'), { statusCode: 400 });
  }

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const sessionDoc = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).session(session);
    if (!sessionDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} does not have an active session.`), {
        statusCode: 404,
      });
    }

    if (actorUser?.role === 'WAITER') {
      const assigned =
        tableDoc.assignedWaiter && String(tableDoc.assignedWaiter) === String(actorUser.id);
      if (!assigned) {
        throw Object.assign(
          new Error(`Forbidden: You are not assigned to Table 0${tblNum}.`),
          { statusCode: 403 }
        );
      }
    }

    const seatCount = Math.max(1, Math.min(12, Number(sessionDoc.seatCount || tableDoc.capacity || 4)));
    const [canonicalSeat] = normalizeSeatList([seatId], seatCount);

    const openGroups = await BillGroup.find({
      sessionId: sessionDoc._id,
      status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
    }).session(session);

    const toGroup = openGroups.find(
      (g) => String(g._id) === toId || g.billGroupId === toId
    );
    if (!toGroup) {
      throw Object.assign(
        new Error('Target bill group not found in this active session or is already settled/closed.'),
        { statusCode: 404 }
      );
    }

    const fromGroup = openGroups.find((g) => g.seatIds.includes(canonicalSeat)) || null;
    if (fromBillGroupId && fromGroup) {
      const matchesFrom =
        String(fromGroup._id) === String(fromBillGroupId) ||
        fromGroup.billGroupId === String(fromBillGroupId);
      if (!matchesFrom) {
        throw Object.assign(
          new Error(`${formatSeatLabel(canonicalSeat)} does not belong to the specified source bill group.`),
          { statusCode: 409 }
        );
      }
    }

    if (fromGroup && String(fromGroup._id) === String(toGroup._id)) {
      return {
        moved: false,
        seatId: canonicalSeat,
        fromBillGroup: formatBillGroupSummary(fromGroup.toObject()),
        toBillGroup: formatBillGroupSummary(toGroup.toObject()),
      };
    }

    if (fromGroup) {
      const remainingSeats = (fromGroup.seatIds || []).filter((s) => s !== canonicalSeat);
      if (remainingSeats.length === 0) {
        if (Array.isArray(fromGroup.orderIds) && fromGroup.orderIds.length > 0) {
          throw Object.assign(
            new Error(
              `${fromGroup.groupName} only has ${formatSeatLabel(canonicalSeat)} and already has existing orders. Assign another seat to ${fromGroup.groupName} first or keep it on its own bill.`
            ),
            { statusCode: 409 }
          );
        }
        // Unused empty group: close it so partial unique seat index releases cleanly
        fromGroup.status = BILL_GROUP_STATUS.CLOSED;
        await fromGroup.save(opts);
      } else {
        fromGroup.seatIds = remainingSeats;
        await fromGroup.save(opts);
      }
    }

    if (!toGroup.seatIds.includes(canonicalSeat)) {
      toGroup.seatIds = [...toGroup.seatIds, canonicalSeat].sort(
        (a, b) => parseSeatNumber(a) - parseSeatNumber(b)
      );
      await toGroup.save(opts);
    }

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'SEAT_MOVED_BILL_GROUP',
        entityType: 'BILL_GROUP',
        entityId: String(toGroup._id),
        summary: `Moved ${formatSeatLabel(canonicalSeat)} on Table 0${tblNum} ${fromGroup ? `from ${fromGroup.groupName} ` : ''}to ${toGroup.groupName}`,
        metadata: {
          tableNumber: tblNum,
          sessionId: String(sessionDoc._id),
          seatId: canonicalSeat,
          fromBillGroupId: fromGroup?.billGroupId || '',
          toBillGroupId: toGroup.billGroupId,
        },
      },
      session
    );

    return {
      moved: true,
      seatId: canonicalSeat,
      tableNumber: tblNum,
      fromBillGroup: fromGroup ? formatBillGroupSummary(fromGroup.toObject()) : null,
      toBillGroup: formatBillGroupSummary(toGroup.toObject()),
    };
  });
}

export async function settleBillGroupPayment({
  tableNumber = null,
  billGroupIdParam,
  actorUser,
  paymentMethod = PAYMENT_METHODS.CASH,
  now = new Date(),
}) {
  const key = String(billGroupIdParam || '').trim();
  if (!key) {
    throw Object.assign(new Error('Valid Bill Group ID is required.'), { statusCode: 400 });
  }
  const cleanPayMethod = Object.values(PAYMENT_METHODS).includes(String(paymentMethod).toUpperCase())
    ? String(paymentMethod).toUpperCase()
    : PAYMENT_METHODS.CASH;

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const query = mongoose.Types.ObjectId.isValid(key)
      ? { _id: key }
      : { billGroupId: key };
    if (tableNumber !== null && tableNumber !== undefined) {
      query.tableNumber = Number(tableNumber);
    }

    const bgDoc = await BillGroup.findOne(query).session(session);
    if (!bgDoc) {
      throw Object.assign(new Error('Bill group not found.'), { statusCode: 404 });
    }
    if (bgDoc.paymentStatus === 'PAID' || bgDoc.status === BILL_GROUP_STATUS.PAID) {
      throw Object.assign(
        new Error(`${bgDoc.groupName} (${bgDoc.billGroupId}) is already marked PAID.`),
        { statusCode: 409 }
      );
    }

    const groupOrders = await Order.find({
      $or: [
        { billGroup: bgDoc._id },
        ...(Array.isArray(bgDoc.orderIds) && bgDoc.orderIds.length > 0
          ? [{ _id: { $in: bgDoc.orderIds } }]
          : []),
      ],
    }).session(session);

    const activeOrders = groupOrders.filter(
      (o) => ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(o.orderStatus)
    );
    if (activeOrders.length === 0) {
      throw Object.assign(
        new Error(`${bgDoc.groupName} has no active orders to settle.`),
        { statusCode: 400 }
      );
    }

    const updatedOrders = [];
    for (const ord of groupOrders) {
      if (
        ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(ord.orderStatus) &&
        ord.paymentStatus !== PAYMENT_STATUS.PAID
      ) {
        ord.paymentStatus = PAYMENT_STATUS.PAID;
        ord.paidAt = ord.paidAt || now;
        ord.paymentMethod = cleanPayMethod;
        await ord.save(opts);
      }
      updatedOrders.push(ord.toObject());
    }

    const recalcedBg = await recalculateBillGroupTotals(bgDoc._id, { session, now });
    recalcedBg.paymentMethod = cleanPayMethod;
    recalcedBg.paymentStatus = 'PAID';
    recalcedBg.settledAt = now;
    recalcedBg.settledById = actorUser?.adminId || 'ADMIN';
    recalcedBg.settledByName = actorUser?.name || 'Admin';
    if (recalcedBg.status !== BILL_GROUP_STATUS.CLOSED) {
      recalcedBg.status = BILL_GROUP_STATUS.PAID;
    }
    await recalcedBg.save(opts);

    const sessionDoc = await recalculateTableSessionTotals(recalcedBg.sessionId, { session, now });

    // Resolve any PAYMENT_PENDING alerts belonging strictly to orders of THIS bill group
    const resolvedAlerts = [];
    if (groupOrders.length > 0) {
      const orderIds = groupOrders.map((o) => o._id);
      const activePayAlerts = await Notification.find({
        status: 'ACTIVE',
        type: NOTIFICATION_TYPES.PAYMENT_PENDING,
        order: { $in: orderIds },
      }).session(session);
      for (const al of activePayAlerts) {
        al.status = 'RESOLVED';
        al.resolvedAt = now;
        al.resolvedReason = 'PAYMENT_VERIFIED';
        await al.save(opts);
        resolvedAlerts.push(al.toObject());
      }
    }

    // If this bill group belonged to a RELEASED_WITH_PENDING_PAYMENT session and ALL groups are now PAID, mark session CLOSED
    if (
      sessionDoc &&
      sessionDoc.status === TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT &&
      Number(sessionDoc.pendingAmount || 0) <= 0
    ) {
      await BillGroup.updateMany(
        { sessionId: sessionDoc._id, status: BILL_GROUP_STATUS.RELEASED_WITH_PENDING_PAYMENT },
        { $set: { status: BILL_GROUP_STATUS.CLOSED } },
        opts
      );
      sessionDoc.status = TABLE_SESSION_STATUS.CLOSED;
      sessionDoc.closedAt = sessionDoc.closedAt || now;
      sessionDoc.settledAt = now;
      sessionDoc.settledById = actorUser?.adminId || 'ADMIN';
      sessionDoc.settledByName = actorUser?.name || 'Admin';
      await sessionDoc.save(opts);

      const relAlerts = await Notification.find({
        status: 'ACTIVE',
        eventKey: `TABLE_RELEASED_PENDING_PAYMENT:${String(sessionDoc._id)}`,
      }).session(session);
      for (const al of relAlerts) {
        al.status = 'RESOLVED';
        al.resolvedAt = now;
        al.resolvedReason = 'PAYMENT_VERIFIED';
        await al.save(opts);
        resolvedAlerts.push(al.toObject());
      }
    } else if (sessionDoc && ![TABLE_SESSION_STATUS.CLOSED, TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT].includes(sessionDoc.status)) {
      await syncTableStateDoc(recalcedBg.tableNumber, { actor: actorUser, session });
    }

    // Count remaining unpaid open bill groups in this session so UI & API clarify partial vs full settlement
    const sessionBillGroups = await BillGroup.find({ sessionId: recalcedBg.sessionId })
      .sort({ createdAt: 1, _id: 1 })
      .session(session)
      .lean();
    const openUnpaidCount = sessionBillGroups.filter(
      (g) => g.paymentStatus !== 'PAID' && [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING].includes(g.status)
    ).length;

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'BILL_GROUP_PAID',
        entityType: 'BILL_GROUP',
        entityId: String(recalcedBg._id),
        summary: `Settled ${recalcedBg.groupName} (${recalcedBg.billGroupId}) on Table 0${recalcedBg.tableNumber} — ₹${Number(recalcedBg.totalAmount || 0).toFixed(0)} (${cleanPayMethod})`,
        metadata: {
          tableNumber: recalcedBg.tableNumber,
          sessionId: String(recalcedBg.sessionId),
          billGroupId: recalcedBg.billGroupId,
          amountPaid: recalcedBg.totalAmount,
          paymentMethod: cleanPayMethod,
          remainingUnpaidBillGroups: openUnpaidCount,
        },
      },
      session
    );

    return {
      settledBillGroup: formatBillGroupSummary(recalcedBg.toObject(), updatedOrders),
      updatedOrders,
      resolvedAlerts,
      remainingUnpaidBillGroups: openUnpaidCount,
      canCloseTableNormally: openUnpaidCount === 0 && Number(sessionDoc?.pendingAmount || 0) <= 0,
      tableNumber: recalcedBg.tableNumber,
      session: sessionDoc ? sessionDoc.toObject() : null,
    };
  });
}

export async function updateTableSeatCountConfig({
  tableNumber,
  seatCount,
  actorUser,
}) {
  const tblNum = Number(tableNumber);
  const parsedCount = Number(seatCount);
  if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 20) {
    throw Object.assign(new Error('seatCount must be an integer between 1 and 20.'), {
      statusCode: 400,
    });
  }

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table ${tblNum} not found.`), { statusCode: 404 });
    }

    const activeSession = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).session(session);

    if (activeSession) {
      const openGroups = await BillGroup.find({
        sessionId: activeSession._id,
        status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
      })
        .select('seatIds groupName')
        .session(session)
        .lean();

      let highestOccupied = 0;
      for (const g of openGroups) {
        for (const s of g.seatIds || []) {
          const n = parseSeatNumber(s);
          if (Number.isInteger(n) && n > highestOccupied) highestOccupied = n;
        }
      }
      if (parsedCount < highestOccupied) {
        throw Object.assign(
          new Error(
            `Cannot reduce seats on Table 0${tblNum} to ${parsedCount} while Seat ${highestOccupied} is occupied by an active bill group.`
          ),
          { statusCode: 409 }
        );
      }

      activeSession.seatCount = parsedCount;
      await activeSession.save(opts);
    }

    tableDoc.capacity = parsedCount;
    await tableDoc.save(opts);

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'TABLE_SEAT_COUNT_UPDATED',
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `Admin "${actorUser?.adminId || 'ADMIN'}" configured Table 0${tblNum} to ${parsedCount} seats`,
        metadata: { tableNumber: tblNum, seatCount: parsedCount },
      },
      session
    );

    return { tableNumber: tblNum, seatCount: parsedCount, table: tableDoc.toObject() };
  });
}
