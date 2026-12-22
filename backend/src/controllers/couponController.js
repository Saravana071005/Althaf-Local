import mongoose from 'mongoose';
import {
  COUPON_SCOPE,
  COUPON_SCOPE_LIST,
  COUPON_STATUS,
  COUPON_STATUS_LIST,
  DISCOUNT_TYPES,
  DISCOUNT_TYPE_LIST,
} from '../constants/coupon.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { withMongoTransaction } from '../config/db.js';
import { Coupon } from '../models/Coupon.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { recordAuditLog } from '../services/auditService.js';
import { loadCouponWithProducts, validateCouponAndCalculateOrder } from '../services/couponService.js';
import { emitRealtimeEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import {
  normalizeCouponCode,
  parseOfferOrCouponDate,
  roundCurrency,
} from '../utils/pricing.js';
import { sanitizeOrderForResponse } from './orderController.js';

function computeCouponRuntimeState(coupon, now = new Date()) {
  const nowMs = now.getTime();
  const startMs = coupon.startDate ? new Date(coupon.startDate).getTime() : null;
  const expiryMs = coupon.expiryDate ? new Date(coupon.expiryDate).getTime() : null;
  const isExpired = Number.isFinite(expiryMs) && nowMs > expiryMs;
  const isScheduled = Number.isFinite(startMs) && nowMs < startMs;
  const isExhausted =
    Number(coupon.maxUsageLimit) > 0 &&
    Number(coupon.usedCount || 0) >= Number(coupon.maxUsageLimit);

  let runtimeStatus = coupon.status;
  if (coupon.status !== COUPON_STATUS.ACTIVE) {
    runtimeStatus = COUPON_STATUS.INACTIVE;
  } else if (isExpired) {
    runtimeStatus = 'EXPIRED';
  } else if (isExhausted) {
    runtimeStatus = 'LIMIT_REACHED';
  } else if (isScheduled) {
    runtimeStatus = 'SCHEDULED';
  } else {
    runtimeStatus = 'ACTIVE';
  }

  return {
    ...coupon,
    _id: String(coupon._id),
    runtimeStatus,
    isExpired,
    isScheduled,
    isExhausted,
  };
}

async function parseAndValidateCouponPayload(body, existingCoupon = null, session = null) {
  const code = normalizeCouponCode(body?.code ?? existingCoupon?.code);
  if (!code || code.length < 3 || code.length > 32) {
    throw Object.assign(new Error('Coupon code must be 3-32 characters long.'), { statusCode: 400 });
  }
  if (!/^[A-Z0-9_-]+$/.test(code)) {
    throw Object.assign(
      new Error(
        'Coupon code can only contain uppercase letters, numbers, hyphens (-), or underscores (_).'
      ),
      { statusCode: 400 }
    );
  }

  const name = String(body?.name ?? existingCoupon?.name ?? '').trim();
  if (!name) {
    throw Object.assign(new Error('Coupon name / title is required.'), { statusCode: 400 });
  }

  const description = String(body?.description ?? existingCoupon?.description ?? '').trim();
  const discountType = String(
    body?.discountType ?? existingCoupon?.discountType ?? ''
  ).toUpperCase();
  if (!DISCOUNT_TYPE_LIST.includes(discountType)) {
    throw Object.assign(new Error('Discount type must be PERCENTAGE or FIXED.'), {
      statusCode: 400,
    });
  }

  const discountValue = roundCurrency(body?.discountValue ?? existingCoupon?.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    throw Object.assign(new Error('Discount value must be greater than 0.'), { statusCode: 400 });
  }
  if (discountType === DISCOUNT_TYPES.PERCENTAGE && discountValue > 100) {
    throw Object.assign(new Error('Percentage discount cannot exceed 100%.'), {
      statusCode: 400,
    });
  }

  const applicableScope = String(
    body?.applicableScope ?? existingCoupon?.applicableScope ?? COUPON_SCOPE.ALL
  ).toUpperCase();
  if (!COUPON_SCOPE_LIST.includes(applicableScope)) {
    throw Object.assign(new Error('Applicable scope must be ALL or SELECTED.'), {
      statusCode: 400,
    });
  }

  let applicableProductIds = [];
  if (applicableScope === COUPON_SCOPE.SELECTED) {
    const rawIds = Array.isArray(body?.applicableProductIds)
      ? body.applicableProductIds
      : (existingCoupon?.applicableProductIds || []).map((p) => p._id || p);
    const validIds = [
      ...new Set(
        rawIds
          .map((id) => String(id?._id || id || '').trim())
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
      ),
    ];
    if (validIds.length === 0) {
      throw Object.assign(
        new Error('Select at least one product when coupon applies to SELECTED products.'),
        { statusCode: 400 }
      );
    }
    const foundProds = await Product.find({
      _id: { $in: validIds.map((id) => new mongoose.Types.ObjectId(id)) },
    })
      .select('_id')
      .session(session)
      .lean();
    if (foundProds.length === 0) {
      throw Object.assign(new Error('None of the selected products exist.'), { statusCode: 400 });
    }
    applicableProductIds = foundProds.map((p) => p._id);
  }

  const allowWithProductOffers =
    body?.allowWithProductOffers !== undefined
      ? Boolean(body.allowWithProductOffers)
      : existingCoupon?.allowWithProductOffers !== undefined
        ? Boolean(existingCoupon.allowWithProductOffers)
        : true;

  const minCartValue = roundCurrency(body?.minCartValue ?? existingCoupon?.minCartValue ?? 0);
  if (!Number.isFinite(minCartValue) || minCartValue < 0) {
    throw Object.assign(new Error('Minimum cart value must be 0 or greater.'), { statusCode: 400 });
  }

  const maxDiscountAmount = roundCurrency(
    body?.maxDiscountAmount ?? existingCoupon?.maxDiscountAmount ?? 0
  );
  if (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount < 0) {
    throw Object.assign(new Error('Maximum discount amount must be 0 or greater.'), {
      statusCode: 400,
    });
  }

  const startDate =
    parseOfferOrCouponDate(body?.startDate ?? existingCoupon?.startDate, {
      endOfDayIfDateOnly: false,
    }) || new Date();
  const expiryDate = parseOfferOrCouponDate(body?.expiryDate ?? existingCoupon?.expiryDate, {
    endOfDayIfDateOnly: true,
  });
  if (!expiryDate) {
    throw Object.assign(new Error('Valid expiry date is required.'), { statusCode: 400 });
  }
  if (expiryDate.getTime() <= startDate.getTime()) {
    throw Object.assign(new Error('Expiry date must be later than start date.'), {
      statusCode: 400,
    });
  }

  const maxUsageLimit = Number(body?.maxUsageLimit ?? existingCoupon?.maxUsageLimit ?? 0);
  if (!Number.isInteger(maxUsageLimit) || maxUsageLimit < 0) {
    throw Object.assign(new Error('Maximum usage limit must be a non-negative whole number.'), {
      statusCode: 400,
    });
  }

  const perCustomerLimit = Number(body?.perCustomerLimit ?? existingCoupon?.perCustomerLimit ?? 0);
  if (!Number.isInteger(perCustomerLimit) || perCustomerLimit < 0) {
    throw Object.assign(new Error('Per-customer usage limit must be a non-negative whole number.'), {
      statusCode: 400,
    });
  }

  const status = String(
    body?.status ?? existingCoupon?.status ?? COUPON_STATUS.ACTIVE
  ).toUpperCase();
  if (!COUPON_STATUS_LIST.includes(status)) {
    throw Object.assign(new Error('Status must be ACTIVE or INACTIVE.'), { statusCode: 400 });
  }

  return {
    code,
    name,
    description,
    discountType,
    discountValue,
    applicableScope,
    applicableProductIds,
    allowWithProductOffers,
    minCartValue,
    maxDiscountAmount,
    startDate,
    expiryDate,
    maxUsageLimit,
    perCustomerLimit,
    status,
  };
}

export const validateCoupon = asyncHandler(async (req, res) => {
  const { couponCode, items, customerMobile } = req.body || {};

  if (!String(couponCode || '').trim()) {
    return sendError(res, 'Please enter a coupon code.', 400);
  }

  const result = await validateCouponAndCalculateOrder({
    couponCode,
    rawItems: items,
    customerMobile,
    rejectUnavailable: false,
  });

  return sendSuccess(
    res,
    {
      valid: true,
      coupon: {
        _id: result.coupon._id,
        code: result.coupon.code,
        name: result.coupon.name,
        description: result.coupon.description,
        discountType: result.coupon.discountType,
        discountValue: result.coupon.discountValue,
        applicableScope: result.coupon.applicableScope,
        allowWithProductOffers: result.coupon.allowWithProductOffers !== false,
        minCartValue: result.coupon.minCartValue,
        maxDiscountAmount: result.coupon.maxDiscountAmount,
        expiryDate: result.coupon.expiryDate,
      },
      summary: {
        originalSubtotalAmount: result.originalSubtotalAmount,
        productOfferDiscountAmount: result.productOfferDiscountAmount,
        subtotalAmount: result.subtotalAmount,
        eligibleSubtotal: result.eligibleSubtotal,
        couponDiscountAmount: result.couponDiscountAmount,
        totalSavingsAmount: result.totalSavingsAmount,
        taxAmount: result.taxAmount,
        totalAmount: result.totalAmount,
      },
      items: result.items,
    },
    `Coupon ${result.coupon.code} applied.`
  );
});

export const listCoupons = asyncHandler(async (req, res) => {
  const now = new Date();
  const [rawCoupons, orderAgg] = await Promise.all([
    Coupon.find()
      .populate('applicableProductIds', '_id productId productName price availability')
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
    Order.aggregate([
      {
        $match: {
          'appliedCoupon.couponId': { $ne: null },
          orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
        },
      },
      {
        $group: {
          _id: '$appliedCoupon.couponId',
          liveOrderCount: { $sum: 1 },
          liveDiscountTotal: { $sum: '$couponDiscountAmount' },
        },
      },
    ]),
  ]);

  const aggMap = new Map(orderAgg.map((a) => [String(a._id), a]));

  const coupons = rawCoupons.map((c) => {
    const cid = String(c._id);
    const live = aggMap.get(cid);
    const formatted = {
      ...c,
      _id: cid,
      applicableProductIds: (c.applicableProductIds || []).map((p) =>
        typeof p === 'object' && p._id ? { ...p, _id: String(p._id) } : String(p)
      ),
      usedCount: Math.max(Number(c.usedCount || 0), Number(live?.liveOrderCount || 0)),
      totalDiscountGiven: roundCurrency(live ? live.liveDiscountTotal : c.totalDiscountGiven || 0),
    };
    return computeCouponRuntimeState(formatted, now);
  });

  const summary = {
    totalCoupons: coupons.length,
    activeCoupons: coupons.filter((c) => c.runtimeStatus === 'ACTIVE').length,
    expiredCoupons: coupons.filter((c) => c.isExpired).length,
    inactiveCoupons: coupons.filter((c) => c.status === COUPON_STATUS.INACTIVE).length,
    totalUsage: coupons.reduce((sum, c) => sum + Number(c.usedCount || 0), 0),
    totalDiscountGiven: roundCurrency(
      coupons.reduce((sum, c) => sum + Number(c.totalDiscountGiven || 0), 0)
    ),
  };

  return sendSuccess(res, { coupons, summary });
});

export const createCoupon = asyncHandler(async (req, res) => {
  const created = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const data = await parseAndValidateCouponPayload(req.body, null, session);

    const dup = await Coupon.findOne({ code: data.code }).select('_id').session(session).lean();
    if (dup) {
      throw Object.assign(new Error(`Coupon code "${data.code}" already exists.`), {
        statusCode: 409,
      });
    }

    const creatorId =
      req.user?.id && mongoose.Types.ObjectId.isValid(String(req.user.id))
        ? new mongoose.Types.ObjectId(String(req.user.id))
        : null;

    const [inserted] = await Coupon.create(
      [
        {
          ...data,
          createdBy: creatorId,
        },
      ],
      opts
    );

    await recordAuditLog(
      {
        actor: req.user,
        action: 'COUPON_CREATED',
        entityType: 'COUPON',
        entityId: String(inserted._id),
        summary: `Created coupon "${data.code}" (${data.discountType} ${data.discountValue})`,
      },
      session
    );

    return loadCouponWithProducts({ _id: inserted._id }, session);
  });

  emitRealtimeEvent('coupon:updated', { action: 'created', couponId: created._id });
  return sendSuccess(res, computeCouponRuntimeState(created), `Coupon ${created.code} created.`, 201);
});

export const updateCoupon = asyncHandler(async (req, res) => {
  const couponId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(couponId)) {
    return sendError(res, 'Invalid coupon identifier.', 400);
  }

  const updated = await withMongoTransaction(async (session) => {
    const existing = await loadCouponWithProducts({ _id: couponId }, session);
    if (!existing) {
      throw Object.assign(new Error('Coupon not found.'), { statusCode: 404 });
    }

    const data = await parseAndValidateCouponPayload(req.body, existing, session);
    if (data.code !== existing.code) {
      const dup = await Coupon.findOne({ code: data.code, _id: { $ne: couponId } })
        .select('_id')
        .session(session)
        .lean();
      if (dup) {
        throw Object.assign(new Error(`Coupon code "${data.code}" already exists.`), {
          statusCode: 409,
        });
      }
    }

    await Coupon.updateOne({ _id: couponId }, { $set: data }, session ? { session } : {});

    await recordAuditLog(
      {
        actor: req.user,
        action: 'COUPON_UPDATED',
        entityType: 'COUPON',
        entityId: couponId,
        summary: `Updated coupon "${data.code}"`,
      },
      session
    );

    return loadCouponWithProducts({ _id: couponId }, session);
  });

  emitRealtimeEvent('coupon:updated', { action: 'updated', couponId: updated._id });
  return sendSuccess(res, computeCouponRuntimeState(updated), `Coupon ${updated.code} updated.`);
});

export const updateCouponStatus = asyncHandler(async (req, res) => {
  const couponId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(couponId)) {
    return sendError(res, 'Invalid coupon identifier.', 400);
  }

  const status = String(req.body?.status || '').toUpperCase();
  if (!COUPON_STATUS_LIST.includes(status)) {
    return sendError(res, 'Status must be ACTIVE or INACTIVE.', 400);
  }

  const updatedDoc = await Coupon.findByIdAndUpdate(
    couponId,
    { $set: { status } },
    { returnDocument: 'after' }
  );
  if (!updatedDoc) {
    return sendError(res, 'Coupon not found.', 404);
  }

  const updated = await loadCouponWithProducts({ _id: couponId });

  await recordAuditLog({
    actor: req.user,
    action: 'COUPON_STATUS_CHANGED',
    entityType: 'COUPON',
    entityId: couponId,
    summary: `Marked coupon "${updated.code}" ${status}`,
  });

  emitRealtimeEvent('coupon:updated', {
    action: 'status_changed',
    couponId: updated._id,
    status,
  });
  return sendSuccess(
    res,
    computeCouponRuntimeState(updated),
    `Coupon ${updated.code} marked ${status}.`
  );
});

export const deleteCoupon = asyncHandler(async (req, res) => {
  const couponId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(couponId)) {
    return sendError(res, 'Invalid coupon identifier.', 400);
  }

  const { code, linkedOrderCount } = await withMongoTransaction(async (session) => {
    const coupon = await Coupon.findById(couponId).session(session);
    if (!coupon) {
      throw Object.assign(new Error('Coupon not found.'), { statusCode: 404 });
    }

    const linkedCount = await Order.countDocuments({
      'appliedCoupon.couponId': coupon._id,
    }).session(session);
    const isArchived =
      coupon.status === COUPON_STATUS.INACTIVE ||
      (coupon.expiryDate && new Date(coupon.expiryDate).getTime() < Date.now());

    if (linkedCount > 0 && !isArchived) {
      throw Object.assign(
        new Error(
          `Active coupon "${coupon.code}" has been used in ${linkedCount} order(s). Deactivate it to archive before deleting.`
        ),
        { statusCode: 409 }
      );
    }

    await Coupon.deleteOne({ _id: coupon._id }).session(session);

    await recordAuditLog(
      {
        actor: req.user,
        action: 'COUPON_DELETED',
        entityType: 'COUPON',
        entityId: couponId,
        summary: `Deleted coupon "${coupon.code}"`,
      },
      session
    );

    return { code: coupon.code, linkedOrderCount: linkedCount };
  });

  emitRealtimeEvent('coupon:updated', { action: 'deleted', couponId });
  return sendSuccess(
    res,
    { deletedId: couponId, preservedHistoricalOrders: linkedOrderCount },
    linkedOrderCount > 0
      ? `Archived coupon "${code}" removed (historical order snapshots preserved).`
      : `Coupon "${code}" deleted.`
  );
});

export const getOrdersForCoupon = asyncHandler(async (req, res) => {
  const couponId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(couponId)) {
    return sendError(res, 'Invalid coupon identifier.', 400);
  }

  const coupon = await loadCouponWithProducts({ _id: couponId });
  if (!coupon) {
    return sendError(res, 'Coupon not found.', 404);
  }

  const rawOrders = await Order.find({ 'appliedCoupon.couponId': couponId })
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const orders = rawOrders.map(sanitizeOrderForResponse);

  return sendSuccess(res, {
    coupon: computeCouponRuntimeState(coupon),
    orders,
  });
});
