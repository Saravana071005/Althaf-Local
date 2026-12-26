export function roundCurrency(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function normalizeCouponCode(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function evaluateProductOffer(product, nowInput = Date.now()) {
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
  };
}
