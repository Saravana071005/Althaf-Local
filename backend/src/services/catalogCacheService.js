import { AVAILABILITY } from '../constants/availability.js';
import { cacheGetJson, cacheInvalidate, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { Setting } from '../models/Setting.js';
import { getRestaurantBusinessDate, resolveValidTimezone } from '../utils/businessDate.js';
import { evaluateProductOffer } from '../utils/pricing.js';

const CACHE_KEYS = {
  RESTAURANT_SETTINGS: 'catalog:settings:restaurant',
  WAITER_MENU: 'catalog:waiter:menu',
  PUBLIC_AVAILABILITY: 'catalog:public:availability',
  MONITORING_PREFIX: 'monitoring:snapshot:',
};

export async function invalidateCatalogCaches() {
  await cacheInvalidate(
    CACHE_KEYS.RESTAURANT_SETTINGS,
    CACHE_KEYS.WAITER_MENU,
    CACHE_KEYS.PUBLIC_AVAILABILITY,
    'catalog:products:*',
    'catalog:categories:*'
  );
}

export async function invalidateOperationalCaches({ includeWaiterAccess = false } = {}) {
  const keys = [
    'orders:admin:*',
    'orders:kitchen:*',
    'orders:public:*',
    'tables:admin:*',
    'tables:monitoring:*',
    'notifications:*',
    'waiter:dashboard:*',
  ];
  if (includeWaiterAccess) {
    keys.push('waiter:authorized:*');
  }
  await cacheInvalidate(...keys);
}

export async function invalidateSettingsCaches() {
  await cacheInvalidate(
    CACHE_KEYS.RESTAURANT_SETTINGS,
    CACHE_KEYS.PUBLIC_AVAILABILITY,
    'settings:delay-threshold'
  );
}

export async function invalidateMonitoringCaches() {
  await cacheInvalidate(`${CACHE_KEYS.MONITORING_PREFIX}*`);
}

export async function getCachedRestaurantSettings() {
  const cached = await cacheGetJson(CACHE_KEYS.RESTAURANT_SETTINGS);
  if (cached) return cached;

  const doc = await measureDbCall(() =>
    Setting.findOne({ key: 'restaurant' })
      .select(
        '_id key restaurantName tagline address phone openingHours serviceRadiusKm upiId upiMerchantName upiQrImageUrl upiQrPublicId orderingAppUrl availabilityAppUrl waiterAppUrl timezone servingDelayThresholdMinutes gstEnabled gstMode gstRatePercent cgstRatePercent sgstRatePercent igstRatePercent gstin disableSampleSeed lastFreshResetAt tableReleasePasswordUpdatedAt tableReleasePasswordUpdatedBy createdAt updatedAt'
      )
      .lean()
  );
  if (!doc) {
    return {
      key: 'restaurant',
      restaurantName: 'ALTHAF FOOD COURT',
      tagline: 'Freshly Cooked • Dine-In & Takeaway',
      address: 'Main Food Court Street',
      phone: '+91 98765 43210',
      openingHours: '11:30 AM – 11:30 PM',
      serviceRadiusKm: 5,
      upiId: '',
      upiMerchantName: 'ALTHAF FOOD COURT',
      upiQrImageUrl: '',
      upiQrPublicId: '',
      orderingAppUrl: '',
      availabilityAppUrl: 'https://althaf-website.vercel.app',
      waiterAppUrl: '',
      timezone: 'Asia/Kolkata',
      servingDelayThresholdMinutes: 8,
      gstEnabled: false,
      gstMode: 'NONE',
      gstRatePercent: 0,
      cgstRatePercent: 0,
      sgstRatePercent: 0,
      igstRatePercent: 0,
      gstin: '',
      disableSampleSeed: false,
      lastFreshResetAt: null,
    };
  }
  await cacheSetJson(CACHE_KEYS.RESTAURANT_SETTINGS, doc, 90, { l1TtlMs: 30000 });
  return doc;
}

export async function getCachedBusinessContext(now = new Date()) {
  const setting = await getCachedRestaurantSettings();
  const timezone = resolveValidTimezone(setting?.timezone);
  const businessDate = getRestaurantBusinessDate(now, timezone);
  return { timezone, businessDate };
}

export async function getCachedWaiterMenu() {
  const cached = await cacheGetJson(CACHE_KEYS.WAITER_MENU);
  const now = new Date();
  if (cached && Array.isArray(cached.categories) && Array.isArray(cached.products)) {
    return {
      categories: cached.categories,
      products: cached.products.map((p) => {
        const offer = evaluateProductOffer(p, now);
        return {
          ...p,
          effectivePrice: offer.effectivePrice,
          hasActiveOffer: offer.hasActiveOffer,
          offerSavings: offer.offerSavings,
        };
      }),
    };
  }

  const [categories, rawProducts] = await measureDbCall(() =>
    Promise.all([
      Category.find({ isActive: true })
        .select('_id name slug sortOrder isActive')
        .sort({ sortOrder: 1, name: 1 })
        .lean(),
      Product.find({ waiterVisible: { $ne: false }, isDeleted: { $ne: true } })
        .select(
          '_id productId productNumber productNumberCode productName description categoryId price availability offer isVisible waiterVisible isVeg imageUrl displayOrder'
        )
        .populate('categoryId', 'name slug sortOrder')
        .sort({ displayOrder: 1, productName: 1 })
        .lean(),
    ])
  );

  const normalizedCategories = categories.map((c) => ({
    ...c,
    _id: String(c._id),
  }));

  const normalizedProducts = rawProducts.map((p) => {
    const offer = evaluateProductOffer(p, now);
    return {
      _id: String(p._id),
      productId: p.productId,
      productNumber: p.productNumber ?? null,
      productNumberCode: p.productNumberCode || '',
      productName: p.productName,
      description: p.description || '',
      categoryId: p.categoryId
        ? {
            _id: String(p.categoryId._id || p.categoryId),
            name: p.categoryId.name || '',
            slug: p.categoryId.slug || '',
          }
        : null,
      price: Number(p.price || 0),
      offer: p.offer || null,
      availability: p.availability || AVAILABILITY.AVAILABLE,
      availabilityStatus: p.availability || AVAILABILITY.AVAILABLE,
      isVisible: p.isVisible !== false,
      waiterVisible: p.waiterVisible !== false,
      isVeg: Boolean(p.isVeg),
      imageUrl: p.imageUrl || '/assets/food/fried-rice.svg',
      displayOrder: Number(p.displayOrder || 0),
      effectivePrice: offer.effectivePrice,
      hasActiveOffer: offer.hasActiveOffer,
      offerSavings: offer.offerSavings,
    };
  });

  await cacheSetJson(
    CACHE_KEYS.WAITER_MENU,
    { categories: normalizedCategories, products: normalizedProducts },
    60
  );

  return {
    categories: normalizedCategories,
    products: normalizedProducts,
  };
}
