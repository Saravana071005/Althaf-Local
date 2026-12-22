/**
 * Authoritative backend currency, product promotional offer, and coupon discount math.
 * Self-contained inside backend/ for standalone deployment.
 */
import { COUPON_SCOPE, COUPON_STATUS, DISCOUNT_TYPES } from '../constants/coupon.js';

export function roundCurrency(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatINRPlain(value) {
  const num = roundCurrency(value);
  const hasFraction = Math.abs(num - Math.round(num)) > 1e-6;
  return hasFraction ? `₹${num.toFixed(2)}` : `₹${Math.round(num)}`;
}

export function normalizeCouponCode(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function parseOfferOrCouponDate(input, { endOfDayIfDateOnly = false } = {}) {
  if (input === null || input === undefined || String(input).trim() === '') {
    return null;
  }
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  const str = String(input).trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    const dt = endOfDayIfDateOnly
      ? new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999)
      : new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function evaluateProductOffer(product, nowInput = new Date()) {
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const originalPrice = roundCurrency(product?.price || 0);
  const offer = product?.offer || null;

  const rawOfferPrice = roundCurrency(offer?.offerPrice || 0);
  const hasValidOfferPrice = rawOfferPrice > 0 && rawOfferPrice < originalPrice;
  const isFlagActive = Boolean(offer?.isActive);

  const startMs = offer?.startDate ? new Date(offer.startDate).getTime() : null;
  const expiryMs = offer?.expiryDate ? new Date(offer.expiryDate).getTime() : null;
  const nowMs = now.getTime();

  const startsLater = Number.isFinite(startMs) && nowMs < startMs;
  const isExpired = Number.isFinite(expiryMs) && nowMs > expiryMs;

  const hasActiveOffer =
    isFlagActive && hasValidOfferPrice && !startsLater && !isExpired;

  let offerStatus = 'INACTIVE';
  if (isFlagActive && hasValidOfferPrice) {
    if (isExpired) offerStatus = 'EXPIRED';
    else if (startsLater) offerStatus = 'SCHEDULED';
    else offerStatus = 'ACTIVE';
  }

  const effectivePrice = hasActiveOffer ? rawOfferPrice : originalPrice;
  const offerSavings = hasActiveOffer
    ? Math.max(0, roundCurrency(originalPrice - effectivePrice))
    : 0;
  const offerDiscountPercent =
    hasActiveOffer && originalPrice > 0
      ? Math.round((offerSavings / originalPrice) * 100)
      : 0;

  return {
    originalPrice,
    effectivePrice,
    hasActiveOffer,
    offerStatus,
    offerPrice: hasValidOfferPrice ? rawOfferPrice : null,
    offerLabel: String(offer?.label || '').trim(),
    offerSavings,
    offerDiscountPercent,
    offer: offer
      ? {
          isActive: Boolean(offer.isActive),
          offerPrice: offer.offerPrice ?? null,
          label: String(offer.label || ''),
          startDate: offer.startDate || null,
          expiryDate: offer.expiryDate || null,
        }
      : {
          isActive: false,
          offerPrice: null,
          label: '',
          startDate: null,
          expiryDate: null,
        },
  };
}

export function enrichProductWithOffer(product, now = new Date()) {
  if (!product) return product;
  const evalResult = evaluateProductOffer(product, now);
  return {
    ...product,
    originalPrice: evalResult.originalPrice,
    effectivePrice: evalResult.effectivePrice,
    hasActiveOffer: evalResult.hasActiveOffer,
    offerStatus: evalResult.offerStatus,
    offerSavings: evalResult.offerSavings,
    offerDiscountPercent: evalResult.offerDiscountPercent,
    offerLabel: evalResult.offerLabel,
    offer: evalResult.offer,
  };
}

export function computeBaseCartItems(rawItems, productLookupMap, now = new Date()) {
  const resolvedItems = [];
  let originalSubtotalAmount = 0;
  let productOfferDiscountAmount = 0;
  let subtotalAmount = 0;

  for (const item of rawItems) {
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
      throw Object.assign(new Error('Item quantity must be between 1 and 50.'), {
        statusCode: 400,
      });
    }

    const key = String(item.productId || item.productMongoId || '').trim();
    const product = productLookupMap.get(key);
    if (!product) {
      throw Object.assign(new Error(`Product ${key} could not be found.`), {
        statusCode: 404,
      });
    }

    const evalResult = evaluateProductOffer(product, now);
    const originalUnitPrice = evalResult.originalPrice;
    const unitPrice = evalResult.effectivePrice;
    const offerSavingsPerUnit = evalResult.offerSavings;

    const originalLineTotal = roundCurrency(originalUnitPrice * qty);
    const lineTotal = roundCurrency(unitPrice * qty);
    const offerSavingsTotal = roundCurrency(originalLineTotal - lineTotal);

    originalSubtotalAmount = roundCurrency(originalSubtotalAmount + originalLineTotal);
    subtotalAmount = roundCurrency(subtotalAmount + lineTotal);
    productOfferDiscountAmount = roundCurrency(
      productOfferDiscountAmount + offerSavingsTotal
    );

    resolvedItems.push({
      product: product._id,
      productId: product.productId,
      productName: product.productName,
      categoryName: product.categoryId?.name || '',
      originalUnitPrice,
      unitPrice,
      hasOffer: evalResult.hasActiveOffer,
      offerLabel: evalResult.offerLabel,
      offerSavingsPerUnit,
      offerSavingsTotal,
      couponDiscountShare: 0,
      quantity: qty,
      lineTotal,
      finalLineTotal: lineTotal,
    });
  }

  return {
    items: resolvedItems,
    originalSubtotalAmount,
    productOfferDiscountAmount,
    subtotalAmount,
  };
}

export function computeCouponApplication({
  coupon,
  baseItems,
  subtotalAmount,
  customerOrderCountForCoupon = 0,
  now = new Date(),
}) {
  if (!coupon) {
    return { valid: false, statusCode: 404, error: 'Coupon code not found.' };
  }

  if (coupon.status !== COUPON_STATUS.ACTIVE) {
    return {
      valid: false,
      statusCode: 400,
      error: `Coupon ${coupon.code} is currently inactive.`,
    };
  }

  const nowMs = now.getTime();
  if (coupon.startDate && nowMs < new Date(coupon.startDate).getTime()) {
    return {
      valid: false,
      statusCode: 400,
      error: `Coupon ${coupon.code} is not active yet.`,
    };
  }

  if (coupon.expiryDate && nowMs > new Date(coupon.expiryDate).getTime()) {
    return {
      valid: false,
      statusCode: 400,
      error: `Coupon ${coupon.code} has expired.`,
    };
  }

  if (Number(coupon.maxUsageLimit) > 0 && Number(coupon.usedCount || 0) >= Number(coupon.maxUsageLimit)) {
    return {
      valid: false,
      statusCode: 409,
      error: `Coupon ${coupon.code} has reached its maximum usage limit.`,
    };
  }

  if (
    Number(coupon.perCustomerLimit) > 0 &&
    Number(customerOrderCountForCoupon || 0) >= Number(coupon.perCustomerLimit)
  ) {
    return {
      valid: false,
      statusCode: 409,
      error: `You have reached the usage limit (${coupon.perCustomerLimit} per customer) for coupon ${coupon.code}.`,
    };
  }

  const minCart = roundCurrency(coupon.minCartValue || 0);
  if (minCart > 0 && subtotalAmount < minCart) {
    return {
      valid: false,
      statusCode: 400,
      error: `Minimum cart value of ${formatINRPlain(minCart)} is required to use ${coupon.code}.`,
    };
  }

  const allowedProductSet = new Set(
    (coupon.applicableProductIds || []).map((id) => String(id._id || id))
  );

  let scopeMatchedItems = baseItems;
  if (coupon.applicableScope === COUPON_SCOPE.SELECTED) {
    scopeMatchedItems = baseItems.filter((item) =>
      allowedProductSet.has(String(item.product))
    );
    if (scopeMatchedItems.length === 0) {
      return {
        valid: false,
        statusCode: 400,
        error: `Coupon ${coupon.code} does not apply to the items currently in your cart.`,
      };
    }
  }

  const allowStacking = coupon.allowWithProductOffers !== false;
  const eligibleItems = allowStacking
    ? scopeMatchedItems
    : scopeMatchedItems.filter((item) => !item.hasOffer);

  if (eligibleItems.length === 0) {
    return {
      valid: false,
      statusCode: 400,
      error: `Coupon ${coupon.code} cannot be combined with items that already have promotional offer prices.`,
    };
  }

  const eligibleSubtotal = roundCurrency(
    eligibleItems.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0)
  );

  if (eligibleSubtotal <= 0) {
    return {
      valid: false,
      statusCode: 400,
      error: `No eligible payable subtotal found for coupon ${coupon.code}.`,
    };
  }

  let rawDiscount = 0;
  if (coupon.discountType === DISCOUNT_TYPES.PERCENTAGE) {
    rawDiscount = roundCurrency((eligibleSubtotal * Number(coupon.discountValue)) / 100);
  } else {
    rawDiscount = roundCurrency(Number(coupon.discountValue));
  }

  const maxCap = roundCurrency(coupon.maxDiscountAmount || 0);
  if (maxCap > 0) {
    rawDiscount = Math.min(rawDiscount, maxCap);
  }

  const couponDiscountAmount = Math.max(
    0,
    roundCurrency(Math.min(rawDiscount, eligibleSubtotal, subtotalAmount))
  );

  const eligibleIdSet = new Set(eligibleItems.map((i) => String(i.product)));
  let remainingShare = couponDiscountAmount;
  let remainingEligibleIndices = [];

  const itemsWithShares = baseItems.map((item, index) => {
    if (eligibleIdSet.has(String(item.product))) {
      remainingEligibleIndices.push(index);
    }
    return { ...item, couponDiscountShare: 0, finalLineTotal: item.lineTotal };
  });

  for (let i = 0; i < remainingEligibleIndices.length; i += 1) {
    const idx = remainingEligibleIndices[i];
    const item = itemsWithShares[idx];
    const isLast = i === remainingEligibleIndices.length - 1;
    const share = isLast
      ? Math.max(0, roundCurrency(Math.min(remainingShare, item.lineTotal)))
      : Math.max(
          0,
          roundCurrency(
            Math.min(
              (item.lineTotal / eligibleSubtotal) * couponDiscountAmount,
              remainingShare,
              item.lineTotal
            )
          )
        );
    remainingShare = roundCurrency(remainingShare - share);
    itemsWithShares[idx] = {
      ...item,
      couponDiscountShare: share,
      finalLineTotal: Math.max(0, roundCurrency(item.lineTotal - share)),
    };
  }

  return {
    valid: true,
    eligibleSubtotal,
    couponDiscountAmount,
    items: itemsWithShares,
    totalAfterCoupon: Math.max(0, roundCurrency(subtotalAmount - couponDiscountAmount)),
  };
}
