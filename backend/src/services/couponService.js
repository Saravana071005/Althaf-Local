import mongoose from 'mongoose';
import { AVAILABILITY, isOrderBlockedAvailability } from '../constants/availability.js';
import { COUPON_STATUS } from '../constants/coupon.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { Coupon } from '../models/Coupon.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { normalizeIndianMobile } from '../utils/phoneValidation.js';
import {
  computeBaseCartItems,
  computeCouponApplication,
  enrichProductWithOffer,
  normalizeCouponCode,
  roundCurrency,
} from '../utils/pricing.js';

export async function loadCouponWithProducts(filter, session = null) {
  const doc = await Coupon.findOne(filter)
    .populate('applicableProductIds', '_id productId productName price availability')
    .session(session)
    .lean();
  if (!doc) return null;
  return {
    ...doc,
    _id: String(doc._id),
    applicableProductIds: (doc.applicableProductIds || []).map((p) =>
      typeof p === 'object' && p._id ? { ...p, _id: String(p._id) } : String(p)
    ),
  };
}

export async function resolveCartProductsAndBasePricing(
  rawItems,
  { rejectUnavailable = false, isWaiterOrder = false, now = new Date() } = {},
  session = null
) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw Object.assign(new Error('Cart items are required.'), { statusCode: 400 });
  }

  const objectIds = [];
  const productCodes = [];

  for (const item of rawItems) {
    const key = String(item?.productId || item?.productMongoId || '').trim();
    if (!key) {
      throw Object.assign(new Error('Invalid cart item product identifier.'), { statusCode: 400 });
    }
    if (mongoose.Types.ObjectId.isValid(key)) {
      objectIds.push(new mongoose.Types.ObjectId(key));
    } else {
      productCodes.push(key);
    }
  }

  const orClauses = [];
  if (objectIds.length > 0) orClauses.push({ _id: { $in: objectIds } });
  if (productCodes.length > 0) orClauses.push({ productId: { $in: productCodes } });

  const dbDocs = await Product.find({ $or: orClauses })
    .populate('categoryId', 'name slug sortOrder')
    .session(session)
    .lean();

  const productLookup = new Map();
  for (const doc of dbDocs) {
    const enriched = enrichProductWithOffer(doc, now);
    productLookup.set(String(enriched._id), enriched);
    productLookup.set(String(enriched.productId), enriched);
  }

  for (const item of rawItems) {
    const key = String(item.productId || item.productMongoId || '').trim();
    const product = productLookup.get(key);
    if (!product) {
      throw Object.assign(new Error(`Product ${key} could not be found.`), { statusCode: 404 });
    }
    if (rejectUnavailable && product.isDeleted) {
      throw Object.assign(
        new Error('One of the selected menu items is no longer available.'),
        { statusCode: 400 }
      );
    }
    if (rejectUnavailable && isWaiterOrder && product.waiterVisible === false) {
      throw Object.assign(
        new Error(`"${product.productName}" is hidden from the Waiter menu and cannot be ordered.`),
        { statusCode: 409 }
      );
    }
    if (rejectUnavailable && !isWaiterOrder && product.isVisible === false) {
      throw Object.assign(
        new Error('One of the selected menu items is no longer available.'),
        { statusCode: 400 }
      );
    }
    if (rejectUnavailable && isOrderBlockedAvailability(product.availability)) {
      throw Object.assign(
        new Error(
          `"${product.productName}" is currently ${
            product.availability === AVAILABILITY.OUT_OF_STOCK ? 'OUT OF STOCK' : 'UNAVAILABLE'
          } and cannot be ordered.`
        ),
        { statusCode: 409 }
      );
    }
  }

  return computeBaseCartItems(rawItems, productLookup, now);
}

export async function getCustomerCouponUsageCount(couponId, normalizedMobile, session = null) {
  if (!couponId || !normalizedMobile || !mongoose.Types.ObjectId.isValid(String(couponId))) {
    return 0;
  }
  return Order.countDocuments({
    'appliedCoupon.couponId': new mongoose.Types.ObjectId(String(couponId)),
    customerMobile: normalizedMobile,
    orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
  }).session(session);
}

export async function validateCouponAndCalculateOrder(
  {
    couponCode,
    rawItems,
    customerMobile = '',
    rejectUnavailable = false,
    isWaiterOrder = false,
    now = new Date(),
  },
  session = null
) {
  const base = await resolveCartProductsAndBasePricing(
    rawItems,
    { rejectUnavailable, isWaiterOrder, now },
    session
  );

  const normalizedCode = normalizeCouponCode(couponCode);
  if (!normalizedCode) {
    return {
      ...base,
      coupon: null,
      eligibleSubtotal: 0,
      couponDiscountAmount: 0,
      totalSavingsAmount: base.productOfferDiscountAmount,
      taxAmount: 0,
      totalAmount: base.subtotalAmount,
      appliedCouponSnapshot: null,
    };
  }

  const coupon = await loadCouponWithProducts({ code: normalizedCode }, session);
  if (!coupon) {
    throw Object.assign(new Error(`Coupon code "${normalizedCode}" is invalid.`), {
      statusCode: 404,
    });
  }

  let customerUsageCount = 0;
  const mobileStr = String(customerMobile || '').trim();
  if (Number(coupon.perCustomerLimit) > 0 && mobileStr) {
    const mobileCheck = normalizeIndianMobile(mobileStr);
    if (mobileCheck.valid) {
      customerUsageCount = await getCustomerCouponUsageCount(
        coupon._id,
        mobileCheck.normalized,
        session
      );
    }
  }

  const evalCoupon = computeCouponApplication({
    coupon,
    baseItems: base.items,
    subtotalAmount: base.subtotalAmount,
    customerOrderCountForCoupon: customerUsageCount,
    now,
  });

  if (!evalCoupon.valid) {
    throw Object.assign(new Error(evalCoupon.error), {
      statusCode: evalCoupon.statusCode || 400,
    });
  }

  const taxAmount = 0;
  const couponDiscountAmount = evalCoupon.couponDiscountAmount;
  const totalSavingsAmount = roundCurrency(
    base.productOfferDiscountAmount + couponDiscountAmount
  );
  const totalAmount = Math.max(0, roundCurrency(evalCoupon.totalAfterCoupon + taxAmount));

  return {
    items: evalCoupon.items,
    originalSubtotalAmount: base.originalSubtotalAmount,
    productOfferDiscountAmount: base.productOfferDiscountAmount,
    subtotalAmount: base.subtotalAmount,
    eligibleSubtotal: evalCoupon.eligibleSubtotal,
    couponDiscountAmount,
    totalSavingsAmount,
    taxAmount,
    totalAmount,
    coupon,
    appliedCouponSnapshot: {
      couponId: coupon._id,
      code: coupon.code,
      name: coupon.name,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      applicableScope: coupon.applicableScope,
      eligibleSubtotal: evalCoupon.eligibleSubtotal,
      discountAmount: couponDiscountAmount,
    },
  };
}

/**
 * Claims coupon usage atomically in MongoDB, respecting maxUsageLimit safely under concurrency.
 */
export async function claimCouponUsageInTx(coupon, discountAmount, session = null) {
  if (!coupon?._id || !mongoose.Types.ObjectId.isValid(String(coupon._id))) return true;
  const cleanDiscount = Math.max(0, roundCurrency(discountAmount));

  const updated = await Coupon.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(String(coupon._id)),
      status: COUPON_STATUS.ACTIVE,
      $or: [
        { maxUsageLimit: { $lte: 0 } },
        { $expr: { $lt: ['$usedCount', '$maxUsageLimit'] } },
      ],
    },
    {
      $inc: {
        usedCount: 1,
        totalDiscountGiven: cleanDiscount,
      },
    },
    { returnDocument: 'after', session }
  );

  return Boolean(updated);
}

/**
 * Releases coupon usage atomically once per cancelled/rejected order.
 */
export async function releaseCouponUsageForOrderInTx(orderDoc, session = null) {
  const couponId = orderDoc?.appliedCoupon?.couponId;
  if (!couponId || orderDoc.couponUsageReleased) return false;

  const flagged = await Order.findOneAndUpdate(
    {
      _id: orderDoc._id,
      'appliedCoupon.couponId': { $ne: null },
      couponUsageReleased: { $ne: true },
    },
    { $set: { couponUsageReleased: true } },
    { returnDocument: 'after', session }
  );
  if (!flagged) return false;

  const discountAmt = roundCurrency(orderDoc.couponDiscountAmount || 0);
  await Coupon.updateOne(
    { _id: couponId },
    [
      {
        $set: {
          usedCount: { $max: [0, { $subtract: ['$usedCount', 1] }] },
          totalDiscountGiven: {
            $max: [0, { $round: [{ $subtract: ['$totalDiscountGiven', discountAmt] }, 2] }],
          },
        },
      },
    ],
    { session }
  );
  return true;
}
