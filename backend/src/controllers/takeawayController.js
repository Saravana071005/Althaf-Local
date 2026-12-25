import mongoose from 'mongoose';
import { AVAILABILITY, isOrderBlockedAvailability } from '../constants/availability.js';
import { ITEM_STATUS, ORDER_STATUS } from '../constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';
import { withMongoTransaction } from '../config/db.js';
import { acquireIdempotencyLock, releaseIdempotencyLock } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import {
  getCachedRestaurantSettings,
  invalidateOperationalCaches,
} from '../services/catalogCacheService.js';
import { upsertCustomerOnOrderCreate } from '../services/customerService.js';
import {
  allocateNextTakeawayBillNumber,
  formatProductNumberCode,
} from '../services/productNumberService.js';
import { emitRoleEvent, markLocalOrderEmit } from '../services/socketService.js';
import { getRestaurantBusinessContext } from '../services/tableQrService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { normalizeIndianMobile, validateCustomerName } from '../utils/phoneValidation.js';
import { evaluateProductOffer } from '../utils/pricing.js';
import { calculateOrderTaxBreakdown, fromPaise, toPaise } from '../utils/tax.js';
import { findOrderDocByParam, sanitizeOrderForResponse } from './orderController.js';

export const createTakeawayBill = asyncHandler(async (req, res) => {
  const {
    items,
    customerName,
    customerMobile,
    mobileNumber,
    paymentMethod = PAYMENT_METHODS.CASH,
    markAsPaid = true,
    customerNote = '',
    clientRequestId = '',
  } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return sendError(res, 'Add at least one product to create a takeaway bill.', 400);
  }

  const normalizedPayMethod = String(paymentMethod || PAYMENT_METHODS.CASH).toUpperCase();
  if (![PAYMENT_METHODS.CASH, PAYMENT_METHODS.UPI].includes(normalizedPayMethod)) {
    return sendError(res, 'Only CASH or UPI payment methods are supported.', 400);
  }

  // Optional Customer Name & Mobile Number (never required for Takeaway)
  const rawName = String(customerName ?? '').trim();
  const rawMobile = String((customerMobile ?? mobileNumber) ?? '').trim();
  let finalCustomerName = null;
  let finalCustomerMobile = null;

  if (rawName) {
    const nameCheck = validateCustomerName(rawName, { allowEmpty: true, minLength: 1 });
    if (!nameCheck.valid) {
      return sendError(res, nameCheck.error, 400);
    }
    finalCustomerName = nameCheck.name;
  }

  if (rawMobile) {
    const mobileCheck = normalizeIndianMobile(rawMobile);
    if (!mobileCheck.valid) {
      return sendError(res, mobileCheck.error, 400);
    }
    finalCustomerMobile = mobileCheck.normalized;
  }

  // Validate and coalesce item quantities strictly
  const mergedRequested = new Map();
  for (const entry of items) {
    const key = String(entry?.product || entry?._id || entry?.productId || '').trim();
    const qty = Number(entry?.quantity);
    if (!key) {
      return sendError(res, 'Each takeaway item requires a valid product reference.', 400);
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
      return sendError(res, 'Item quantity must be a whole number between 1 and 100.', 400);
    }
    mergedRequested.set(key, (mergedRequested.get(key) || 0) + qty);
  }

  // Strictly resolve staff identity from backend authenticated session (never trust client spoofing)
  const staffDisplayName = String(
    req.user?.billingDisplayName || req.user?.name || req.user?.adminId || 'Admin'
  ).trim();
  const billedBySnapshot = {
    userId: mongoose.Types.ObjectId.isValid(String(req.user?.id))
      ? new mongoose.Types.ObjectId(String(req.user.id))
      : null,
    adminId: String(req.user?.adminId || ''),
    name: staffDisplayName,
    role: String(req.user?.role || 'ADMIN'),
  };

  const cleanClientRequestId = String(clientRequestId || '').trim().slice(0, 80);
  if (cleanClientRequestId) {
    const existingDup = await Order.findOne({ clientRequestId: cleanClientRequestId }).lean();
    if (existingDup) {
      return sendSuccess(
        res,
        {
          bill: sanitizeOrderForResponse(existingDup),
          deduplicated: true,
        },
        `Existing Takeaway bill ${existingDup.billNumber || existingDup.orderCode} returned safely.`
      );
    }
    const lock = await acquireIdempotencyLock(`takeaway-bill:${cleanClientRequestId}`, 20);
    if (!lock.acquired) {
      await new Promise((r) => setTimeout(r, 250));
      const raceDoc = await Order.findOne({ clientRequestId: cleanClientRequestId }).lean();
      if (raceDoc) {
        return sendSuccess(
          res,
          {
            bill: sanitizeOrderForResponse(raceDoc),
            deduplicated: true,
          },
          `Existing Takeaway bill ${raceDoc.billNumber || raceDoc.orderCode} returned safely.`
        );
      }
      return sendError(res, 'Duplicate takeaway bill request is already in progress.', 409);
    }
  }

  const now = new Date();
  const shouldMarkPaid = markAsPaid === true || markAsPaid === 'true';

  try {
    const txRes = await withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      const keys = Array.from(mergedRequested.keys());
      const objectIds = keys
        .filter((k) => mongoose.Types.ObjectId.isValid(k))
        .map((k) => new mongoose.Types.ObjectId(k));
      const codeKeys = keys.filter((k) => !mongoose.Types.ObjectId.isValid(k));

      const orClauses = [];
      if (objectIds.length > 0) orClauses.push({ _id: { $in: objectIds } });
      if (codeKeys.length > 0) {
        orClauses.push({ productId: { $in: codeKeys } });
        orClauses.push({ productNumberCode: { $in: codeKeys } });
      }

      const dbProducts = await Product.find({ $or: orClauses })
        .populate('categoryId', 'name')
        .session(session)
        .lean();

      const productLookup = new Map();
      for (const p of dbProducts) {
        productLookup.set(String(p._id), p);
        if (p.productId) productLookup.set(String(p.productId), p);
        if (p.productNumberCode) productLookup.set(String(p.productNumberCode), p);
      }

      let originalSubtotalPaise = 0;
      let subtotalPaise = 0;
      let offerDiscountPaise = 0;
      const itemSnapshots = [];

      for (const [key, qty] of mergedRequested.entries()) {
        const prod = productLookup.get(key);
        if (!prod || prod.isDeleted) {
          throw Object.assign(new Error(`Product "${key}" was not found or was removed.`), {
            statusCode: 404,
          });
        }
        if (isOrderBlockedAvailability(prod.availability)) {
          throw Object.assign(
            new Error(
              `"${prod.productName}" is currently ${
                prod.availability === AVAILABILITY.OUT_OF_STOCK ? 'OUT OF STOCK' : 'UNAVAILABLE'
              }.`
            ),
            { statusCode: 409 }
          );
        }

        const evalOffer = evaluateProductOffer(prod, now);
        const origRatePaise = toPaise(evalOffer.originalPrice);
        const ratePaise = toPaise(evalOffer.effectivePrice);
        const origLinePaise = origRatePaise * qty;
        const linePaise = ratePaise * qty;
        const lineSavingsPaise = Math.max(0, origLinePaise - linePaise);

        originalSubtotalPaise += origLinePaise;
        subtotalPaise += linePaise;
        offerDiscountPaise += lineSavingsPaise;

        const pNum = Number.isInteger(Number(prod.productNumber)) && Number(prod.productNumber) >= 1
          ? Number(prod.productNumber)
          : null;
        const pNumCode =
          String(prod.productNumberCode || '').trim() ||
          (pNum ? formatProductNumberCode(pNum) : '') ||
          String(prod.productId || '');

        itemSnapshots.push({
          itemId: new mongoose.Types.ObjectId().toString(),
          product: prod._id,
          productId: prod.productId,
          productNumber: pNum,
          productNumberCode: pNumCode,
          productName: prod.productName,
          categoryName: prod.categoryId?.name || '',
          originalUnitPrice: fromPaise(origRatePaise),
          unitPrice: fromPaise(ratePaise),
          hasOffer: Boolean(evalOffer.hasActiveOffer),
          offerLabel: evalOffer.offerLabel || '',
          offerSavingsPerUnit: fromPaise(Math.max(0, origRatePaise - ratePaise)),
          offerSavingsTotal: fromPaise(lineSavingsPaise),
          couponDiscountShare: 0,
          quantity: qty,
          lineTotal: fromPaise(linePaise),
          finalLineTotal: fromPaise(linePaise),
          itemStatus: ITEM_STATUS.SERVED,
          servedQuantity: qty,
          servedAt: now,
        });
      }

      const settingsDoc = await getCachedRestaurantSettings();
      const taxCalc = calculateOrderTaxBreakdown({
        subtotalAmount: fromPaise(subtotalPaise),
        settings: settingsDoc,
      });

      const storeSnapshot = {
        restaurantName: String(settingsDoc?.restaurantName ?? '').trim(),
        phone: String(settingsDoc?.phone ?? '').trim(),
        address: String(settingsDoc?.address ?? '').trim(),
        gstin: String(taxCalc.taxBreakdown.gstin || '').trim(),
      };

      const { businessDate } = await getRestaurantBusinessContext(null, now);
      const { billSequence, billNumber } = await allocateNextTakeawayBillNumber(session, Order);

      let customerDoc = null;
      if (finalCustomerMobile) {
        customerDoc = await upsertCustomerOnOrderCreate(
          {
            name: finalCustomerName,
            mobileNumber: finalCustomerMobile,
            orderTotal: taxCalc.grandTotalAmount,
            orderDate: now,
            privacyAccepted: true,
          },
          session
        );
      }

      const [created] = await Order.create(
        [
          {
            orderCode: billNumber,
            billNumber,
            billSequence,
            orderType: 'TAKEAWAY',
            tableNumber: null,
            businessDate,
            customer: customerDoc?._id || null,
            customerName: finalCustomerName,
            customerMobile: finalCustomerMobile,
            items: itemSnapshots,
            originalSubtotalAmount: fromPaise(originalSubtotalPaise),
            productOfferDiscountAmount: fromPaise(offerDiscountPaise),
            eligibleSubtotalAmount: taxCalc.subtotalAmount,
            subtotalAmount: taxCalc.subtotalAmount,
            couponDiscountAmount: 0,
            totalSavingsAmount: fromPaise(offerDiscountPaise),
            taxAmount: taxCalc.taxAmount,
            taxBreakdown: taxCalc.taxBreakdown,
            storeSnapshot,
            billedBy: billedBySnapshot,
            totalAmount: taxCalc.grandTotalAmount,
            paymentMethod: normalizedPayMethod,
            paymentStatus: shouldMarkPaid ? PAYMENT_STATUS.PAID : PAYMENT_STATUS.PENDING,
            orderStatus: ORDER_STATUS.COMPLETED,
            customerNote: String(customerNote || '').trim().slice(0, 200),
            submittedAt: now,
            adminReceivedAt: now,
            completedAt: now,
            paidAt: shouldMarkPaid ? now : null,
            paidByAdminId: shouldMarkPaid ? billedBySnapshot.adminId : '',
            paidByName: shouldMarkPaid ? billedBySnapshot.name : '',
            submittedByRole: 'ADMIN',
            clientRequestId: cleanClientRequestId || undefined,
            createdAt: now,
          },
        ],
        opts
      );

      await recordAuditLog(
        {
          actor: req.user,
          action: 'TAKEAWAY_BILL_CREATED',
          entityType: 'ORDER',
          entityId: String(created._id),
          summary: `Created Takeaway Bill ${billNumber} (₹${taxCalc.grandTotalAmount.toFixed(2)}, ${normalizedPayMethod}, ${
            shouldMarkPaid ? 'PAID' : 'PENDING'
          }) by ${billedBySnapshot.name} (${billedBySnapshot.adminId})`,
        },
        session
      );

      return {
        createdDoc: created.toObject(),
        customerId: customerDoc ? String(customerDoc._id) : null,
      };
    });

    await invalidateOperationalCaches();
    const sanitized = sanitizeOrderForResponse(txRes.createdDoc);
    markLocalOrderEmit(txRes.createdDoc._id, 'created');
    emitRoleEvent(['ADMIN'], 'new_order', { order: sanitized });
    emitRoleEvent(['ADMIN'], 'order:created', { order: sanitized });
    if (txRes.customerId) {
      emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: txRes.customerId });
    }

    return sendSuccess(
      res,
      {
        bill: sanitized,
        deduplicated: false,
      },
      `Takeaway Bill ${sanitized.billNumber} saved (${sanitized.paymentStatus}).`,
      201
    );
  } finally {
    if (cleanClientRequestId) {
      await releaseIdempotencyLock(`takeaway-bill:${cleanClientRequestId}`);
    }
  }
});

export const listTakeawayBills = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query?.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query?.limit) || 25));
  const search = String(req.query?.search || '').trim();
  const paymentStatus = String(req.query?.paymentStatus || '').toUpperCase();

  const filter = {
    orderType: 'TAKEAWAY',
    billNumber: { $type: 'string', $ne: '' },
  };

  if ([PAYMENT_STATUS.PAID, PAYMENT_STATUS.PENDING].includes(paymentStatus)) {
    filter.paymentStatus = paymentStatus;
  }

  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { billNumber: regex },
      { orderCode: regex },
      { customerName: regex },
      { customerMobile: regex },
      { 'billedBy.name': regex },
      { 'billedBy.adminId': regex },
      { 'items.productName': regex },
      { 'items.productNumberCode': regex },
    ];
  }

  const [total, rawDocs] = await measureDbCall(() =>
    Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ])
  );

  return sendSuccess(res, {
    bills: rawDocs.map(sanitizeOrderForResponse),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

export const getTakeawayBillById = asyncHandler(async (req, res) => {
  const doc = await findOrderDocByParam(req.params.id);
  if (!doc || doc.orderType !== 'TAKEAWAY') {
    return sendError(res, 'Takeaway bill not found.', 404);
  }
  return sendSuccess(res, { bill: sanitizeOrderForResponse(doc) });
});

export const markTakeawayBillPaid = asyncHandler(async (req, res) => {
  const rawMethod = req.body?.paymentMethod
    ? String(req.body.paymentMethod).toUpperCase()
    : '';
  if (rawMethod && ![PAYMENT_METHODS.CASH, PAYMENT_METHODS.UPI].includes(rawMethod)) {
    return sendError(res, 'Payment method must be CASH or UPI.', 400);
  }

  const updatedDoc = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const doc = await findOrderDocByParam(req.params.id, session);
    if (!doc || doc.orderType !== 'TAKEAWAY') {
      throw Object.assign(new Error('Takeaway bill not found.'), { statusCode: 404 });
    }
    if ([ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(doc.orderStatus)) {
      throw Object.assign(new Error(`${doc.orderStatus} bill cannot be marked as paid.`), {
        statusCode: 400,
      });
    }
    if (doc.paymentStatus === PAYMENT_STATUS.PAID) {
      throw Object.assign(
        new Error(`Bill ${doc.billNumber || doc.orderCode} is already marked PAID.`),
        { statusCode: 409 }
      );
    }

    const now = new Date();
    if (rawMethod) doc.paymentMethod = rawMethod;
    doc.paymentStatus = PAYMENT_STATUS.PAID;
    doc.paidAt = now;
    doc.paidByAdminId = String(req.user?.adminId || '');
    doc.paidByName = String(
      req.user?.billingDisplayName || req.user?.name || req.user?.adminId || 'Admin'
    );
    await doc.save(opts);

    await recordAuditLog(
      {
        actor: req.user,
        action: 'PAYMENT_SETTLED',
        entityType: 'ORDER',
        entityId: String(doc._id),
        summary: `Marked Takeaway bill ${doc.billNumber || doc.orderCode} PAID (${doc.paymentMethod}, ₹${doc.totalAmount}) by ${doc.paidByName}`,
      },
      session
    );

    return doc.toObject();
  });

  await invalidateOperationalCaches();
  const sanitized = sanitizeOrderForResponse(updatedDoc);
  emitRoleEvent(['ADMIN'], 'order_updated', { order: sanitized });
  emitRoleEvent(['ADMIN'], 'order:updated', { order: sanitized });

  return sendSuccess(
    res,
    { bill: sanitized },
    `Takeaway bill ${sanitized.billNumber || sanitized.orderCode} marked PAID.`
  );
});

export const logTakeawayBillPrint = asyncHandler(async (req, res) => {
  const { status = 'SUCCESS', printerName = '', errorMessage = '' } = req.body || {};
  const cleanStatus = String(status).toUpperCase() === 'FAILED' ? 'FAILED' : 'SUCCESS';
  const doc = await findOrderDocByParam(req.params.id);
  if (!doc || doc.orderType !== 'TAKEAWAY') {
    return sendError(res, 'Takeaway bill not found.', 404);
  }

  doc.lastPrintStatus = cleanStatus;
  doc.lastPrinterName = String(printerName || '').trim().slice(0, 120);
  doc.lastPrintError = cleanStatus === 'FAILED' ? String(errorMessage || '').trim().slice(0, 200) : '';
  if (cleanStatus === 'SUCCESS') {
    doc.printCount = Number(doc.printCount || 0) + 1;
    doc.lastPrintedAt = new Date();
  }
  await doc.save();

  recordAuditLogAsync({
    actor: req.user,
    action: cleanStatus === 'SUCCESS' ? 'TAKEAWAY_BILL_PRINTED' : 'TAKEAWAY_BILL_PRINT_FAILED',
    entityType: 'ORDER',
    entityId: String(doc._id),
    summary: `Thermal print ${cleanStatus} for ${doc.billNumber || doc.orderCode} on "${doc.lastPrinterName || 'default'}"`,
  });

  const sanitized = sanitizeOrderForResponse(doc);
  emitRoleEvent(['ADMIN'], 'order_updated', { order: sanitized });
  return sendSuccess(res, { bill: sanitized });
});
