import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { AVAILABILITY } from '../constants/availability.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { Setting } from '../models/Setting.js';
import { asyncHandler, sendSuccess } from '../utils/apiResponse.js';
import { evaluateProductOffer } from '../utils/pricing.js';

function toPublicCategory(cat) {
  return {
    _id: String(cat._id),
    name: cat.name,
    slug: cat.slug,
    sortOrder: Number(cat.sortOrder || 0),
    isActive: true,
  };
}

function toPublicProduct(prod, categoryObj, now) {
  const offerEval = evaluateProductOffer(prod, now);
  return {
    _id: String(prod._id),
    productId: prod.productId,
    productName: prod.productName,
    description: prod.description || '',
    categoryId: categoryObj,
    price: Number(prod.price || 0),
    originalPrice: offerEval.originalPrice,
    effectivePrice: offerEval.effectivePrice,
    hasActiveOffer: offerEval.hasActiveOffer,
    offerLabel: offerEval.offerLabel,
    offerSavings: offerEval.offerSavings,
    discountPercent: offerEval.discountPercent,
    offer: prod.offer
      ? {
          isActive: Boolean(prod.offer.isActive),
          offerPrice: prod.offer.offerPrice ?? null,
          label: prod.offer.label || '',
          startDate: prod.offer.startDate || null,
          expiryDate: prod.offer.expiryDate || null,
        }
      : { isActive: false, offerPrice: null, label: '' },
    availability: prod.availability || AVAILABILITY.AVAILABLE,
    isVisible: true,
    isVeg: Boolean(prod.isVeg),
    imageUrl: prod.imageUrl || '/assets/food/fried-rice.svg',
    updatedAt: prod.updatedAt,
  };
}

function toPublicRestaurant(settingDoc, now) {
  return {
    restaurantName: settingDoc?.restaurantName || 'ALTHAF FOOD COURT',
    tagline: settingDoc?.tagline || 'Freshly Cooked • Dine-In & Takeaway',
    address: settingDoc?.address || '',
    phone: settingDoc?.phone || '',
    openingHours: settingDoc?.openingHours || '11:30 AM – 11:30 PM',
    lastSyncedAt: now.toISOString(),
  };
}

export const getPublicAvailability = asyncHandler(async (req, res) => {
  let rawBundle = await cacheGetJson('catalog:public:availability');
  if (!rawBundle) {
    const [catDocs, prodDocs, settingDoc] = await measureDbCall(() =>
      Promise.all([
        Category.find({ isActive: true })
          .select('_id name slug sortOrder')
          .sort({ sortOrder: 1, name: 1 })
          .lean(),
        Product.find({ isVisible: true, isDeleted: { $ne: true } })
          .select('_id productId productName description categoryId price offer availability isVeg imageUrl displayOrder updatedAt')
          .sort({ displayOrder: 1, createdAt: -1 })
          .lean(),
        Setting.findOne({ key: 'restaurant' })
          .select('restaurantName tagline address phone openingHours')
          .lean(),
      ])
    );
    rawBundle = { catDocs, prodDocs, settingDoc };
    await cacheSetJson('catalog:public:availability', rawBundle, 45);
  }
  const { catDocs, prodDocs, settingDoc } = rawBundle;

  const now = new Date();
  const categories = catDocs.map(toPublicCategory);
  const categoryMap = new Map(categories.map((c) => [c._id, c]));

  // Only include visible products belonging to active categories, and strip all internal/private fields
  const products = prodDocs
    .filter((p) => categoryMap.has(String(p.categoryId)))
    .map((p) => toPublicProduct(p, categoryMap.get(String(p.categoryId)), now));

  const summary = {
    total: products.length,
    available: products.filter((p) => p.availability === AVAILABILITY.AVAILABLE).length,
    limited: products.filter((p) => p.availability === AVAILABILITY.LIMITED).length,
    outOfStock: products.filter((p) => p.availability === AVAILABILITY.OUT_OF_STOCK).length,
    unavailable: products.filter((p) => p.availability === AVAILABILITY.UNAVAILABLE).length,
  };

  return sendSuccess(res, {
    products,
    categories,
    summary,
    restaurant: toPublicRestaurant(settingDoc, now),
  });
});
