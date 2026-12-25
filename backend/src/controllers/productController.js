import mongoose from 'mongoose';
import { cacheGetJson, cacheInvalidate, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { invalidateCatalogCaches } from '../services/catalogCacheService.js';
import {
  allocateNextProductNumber,
  formatProductNumberCode,
  migrateExistingProductNumbers,
} from '../services/productNumberService.js';
import { AVAILABILITY, AVAILABILITY_LIST } from '../constants/availability.js';
import { withMongoTransaction } from '../config/db.js';
import { AvailabilityHistory } from '../models/AvailabilityHistory.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import { deleteCloudinaryAsset, uploadImageBuffer } from '../services/cloudinaryService.js';
import { emitRealtimeEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { enrichProductWithOffer, parseOfferOrCouponDate, roundCurrency } from '../utils/pricing.js';

function serializeProduct(doc, now = new Date()) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  plain._id = String(plain._id);
  if (plain.categoryId && typeof plain.categoryId === 'object') {
    plain.categoryId = {
      _id: String(plain.categoryId._id),
      name: plain.categoryId.name,
      slug: plain.categoryId.slug,
      sortOrder: plain.categoryId.sortOrder,
    };
  } else if (plain.categoryId) {
    plain.categoryId = String(plain.categoryId);
  }
  plain.isVisible = plain.isVisible !== false;
  plain.waiterVisible = plain.waiterVisible !== false;
  const numVal = Number(plain.productNumber);
  plain.productNumber = Number.isInteger(numVal) && numVal >= 1 ? numVal : null;
  plain.productNumberCode =
    plain.productNumberCode ||
    (plain.productNumber ? formatProductNumberCode(plain.productNumber) : '');
  return enrichProductWithOffer(plain, now);
}

async function findProductDocByParam(idParam, session = null) {
  const key = String(idParam || '').trim();
  if (!key) return null;
  const idMatch = mongoose.Types.ObjectId.isValid(key) ? { _id: key } : { productId: key };
  return Product.findOne({ ...idMatch, isDeleted: { $ne: true } })
    .populate('categoryId', 'name slug sortOrder')
    .session(session);
}

async function generateNextProductCode(session = null) {
  const total = await Product.countDocuments().session(session);
  let index = total + 101;
  while (true) {
    const code = `AFC-${index}`;
    const exists = await Product.findOne({ productId: code })
      .select('_id')
      .session(session)
      .lean();
    if (!exists) return code;
    index += 1;
  }
}

export const listProducts = asyncHandler(async (req, res) => {
  const { includeHidden, search, categoryId, availability, sort } = req.query;
  const filter = { isDeleted: { $ne: true } };

  if (includeHidden !== 'true') {
    filter.isVisible = true;
  }
  if (categoryId && mongoose.Types.ObjectId.isValid(String(categoryId))) {
    filter.categoryId = new mongoose.Types.ObjectId(String(categoryId));
  }
  if (availability && AVAILABILITY_LIST.includes(availability)) {
    filter.availability = availability;
  }
  if (search && String(search).trim()) {
    const trimmedSearch = String(search).trim();
    const regex = new RegExp(trimmedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const searchOr = [
      { productName: regex },
      { description: regex },
      { productId: regex },
      { productNumberCode: regex },
    ];
    if (/^\d{1,6}$/.test(trimmedSearch)) {
      searchOr.push({ productNumber: Number(trimmedSearch) });
    }
    filter.$or = searchOr;
  }

  let sortObj = { displayOrder: 1, createdAt: -1, _id: -1 };
  switch (sort) {
    case 'updated_desc':
      sortObj = { updatedAt: -1, _id: -1 };
      break;
    case 'display_order':
      sortObj = { displayOrder: 1, productName: 1, _id: -1 };
      break;
    case 'price_asc':
      sortObj = { price: 1, _id: -1 };
      break;
    case 'price_desc':
      sortObj = { price: -1, _id: -1 };
      break;
    case 'name_asc':
      sortObj = { productName: 1, _id: -1 };
      break;
    case 'name_desc':
      sortObj = { productName: -1, _id: -1 };
      break;
    case 'oldest':
      sortObj = { createdAt: 1, _id: 1 };
      break;
    case 'newest':
      sortObj = { createdAt: -1, _id: -1 };
      break;
    default:
      sortObj = { displayOrder: 1, createdAt: -1, _id: -1 };
  }

  const canUseCache =
    !search &&
    !categoryId &&
    !availability &&
    (!sort || sort === 'display_order' || sort === 'default');
  const cacheKey =
    includeHidden === 'true'
      ? `catalog:products:all:${sort || 'default'}`
      : `catalog:products:visible:${sort || 'default'}`;

  if (canUseCache) {
    const cached = await cacheGetJson(cacheKey);
    if (cached && !cached.some((p) => !p.productNumberCode)) {
      const now = new Date();
      return sendSuccess(
        res,
        cached.map((p) => enrichProductWithOffer(p, now))
      );
    }
  }

  let docs = await measureDbCall(() =>
    Product.find(filter)
      .populate('categoryId', 'name slug sortOrder')
      .sort(sortObj)
      .lean()
  );

  // Lazy safe migration guard if any active product still lacks a numerical Product ID
  if (docs.some((d) => !d.productNumber || !d.productNumberCode)) {
    await migrateExistingProductNumbers();
    docs = await measureDbCall(() =>
      Product.find(filter)
        .populate('categoryId', 'name slug sortOrder')
        .sort(sortObj)
        .lean()
    );
  }

  const now = new Date();
  const serialized = docs.map((d) => serializeProduct(d, now));
  if (canUseCache) {
    await cacheSetJson(cacheKey, serialized, 60);
  }
  return sendSuccess(res, serialized);
});

export const getProductById = asyncHandler(async (req, res) => {
  const doc = await findProductDocByParam(req.params.id);
  if (!doc) {
    return sendError(res, 'Product not found.', 404);
  }
  return sendSuccess(res, serializeProduct(doc));
});

export const createProduct = asyncHandler(async (req, res) => {
  const {
    productName,
    description,
    categoryId,
    price,
    stockQuantity,
    displayOrder,
    availability,
    isVisible,
    waiterVisible,
    isVeg,
    imageUrl,
    removeImage,
  } = req.body || {};

  if (!String(productName || '').trim()) {
    return sendError(res, 'Product name is required.', 400);
  }
  if (!String(description || '').trim()) {
    return sendError(res, 'Product description is required.', 400);
  }
  if (!mongoose.Types.ObjectId.isValid(String(categoryId || ''))) {
    return sendError(res, 'Valid categoryId is required.', 400);
  }

  const parsedPrice = roundCurrency(price);
  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    return sendError(res, 'Price must be a positive number in INR.', 400);
  }

  const parsedStock =
    stockQuantity !== undefined && stockQuantity !== ''
      ? Math.max(0, Math.floor(Number(stockQuantity) || 0))
      : 100;
  const parsedDisplayOrder =
    displayOrder !== undefined && displayOrder !== '' && Number.isFinite(Number(displayOrder))
      ? Math.floor(Number(displayOrder))
      : 0;

  const explicitlyRemoved = removeImage === true || removeImage === 'true';
  let finalImageUrl = explicitlyRemoved
    ? ''
    : String(imageUrl || '').trim() || '/assets/food/fried-rice.svg';
  let cloudinaryPublicId = '';

  if (req.file) {
    const uploaded = await uploadImageBuffer(
      req.file.buffer,
      'altaf-food-court/products',
      req.file.mimetype
    );
    finalImageUrl = uploaded.imageUrl;
    cloudinaryPublicId = uploaded.cloudinaryPublicId || '';
  }

  const cat = await measureDbCall(() =>
    Category.findById(categoryId).select('_id name slug sortOrder').lean()
  );
  if (!cat) {
    return sendError(res, 'Selected category does not exist.', 404);
  }

  const [productId, numAlloc] = await Promise.all([
    measureDbCall(() => generateNextProductCode()),
    measureDbCall(() => allocateNextProductNumber()),
  ]);

  const cleanAvail = AVAILABILITY_LIST.includes(availability) ? availability : 'AVAILABLE';
  const visibleFlag =
    isVisible === undefined ? true : isVisible === 'true' || isVisible === true;
  const waiterVisibleFlag =
    waiterVisible === undefined ? true : waiterVisible === 'true' || waiterVisible === true;
  const vegFlag = isVeg === 'true' || isVeg === true;

  const inserted = await measureDbCall(() =>
    Product.create({
      productId,
      productNumber: numAlloc.productNumber,
      productNumberCode: numAlloc.productNumberCode,
      productName: String(productName).trim(),
      description: String(description).trim(),
      categoryId: cat._id,
      price: parsedPrice,
      stockQuantity: parsedStock,
      displayOrder: parsedDisplayOrder,
      imageUrl: finalImageUrl,
      cloudinaryPublicId,
      availability: cleanAvail,
      isVisible: visibleFlag,
      waiterVisible: waiterVisibleFlag,
      isVeg: vegFlag,
    })
  );

  const plainCreated = inserted.toObject();
  plainCreated.categoryId = cat;
  const created = serializeProduct(plainCreated);

  recordAuditLogAsync({
    actor: req.user,
    action: 'PRODUCT_CREATED',
    entityType: 'PRODUCT',
    entityId: String(inserted._id),
    summary: `Created dish "${created.productName}" (${created.productId}) at ₹${parsedPrice}`,
  });

  await invalidateCatalogCaches();
  emitRealtimeEvent('menu:updated', { action: 'created', product: created });
  return sendSuccess(res, created, 'Product created.', 201);
});

export const updateProduct = asyncHandler(async (req, res) => {
  const existing = await findProductDocByParam(req.params.id);
  if (!existing) {
    return sendError(res, 'Product not found.', 404);
  }

  const {
    productName,
    description,
    categoryId,
    price,
    stockQuantity,
    displayOrder,
    availability,
    isVisible,
    waiterVisible,
    isVeg,
    imageUrl,
    removeImage,
  } = req.body || {};

  if (productName !== undefined) {
    if (!String(productName).trim()) return sendError(res, 'Product name cannot be empty.', 400);
    existing.productName = String(productName).trim();
  }

  if (description !== undefined) {
    if (!String(description).trim()) return sendError(res, 'Description cannot be empty.', 400);
    existing.description = String(description).trim();
  }

  let nextCategoryObj = existing.categoryId;
  if (categoryId !== undefined) {
    if (!mongoose.Types.ObjectId.isValid(String(categoryId))) {
      return sendError(res, 'Invalid categoryId.', 400);
    }
    if (String(existing.categoryId?._id || existing.categoryId) !== String(categoryId)) {
      const cat = await measureDbCall(() =>
        Category.findById(categoryId).select('_id name slug sortOrder').lean()
      );
      if (!cat) return sendError(res, 'Category not found.', 404);
      existing.categoryId = cat._id;
      nextCategoryObj = cat;
    }
  }

  if (price !== undefined) {
    const parsedPrice = roundCurrency(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return sendError(res, 'Price must be greater than 0.', 400);
    }
    existing.price = parsedPrice;
  }

  if (stockQuantity !== undefined && stockQuantity !== '') {
    const parsedStock = Math.max(0, Math.floor(Number(stockQuantity)));
    if (Number.isFinite(parsedStock)) {
      existing.stockQuantity = parsedStock;
    }
  }

  if (displayOrder !== undefined && displayOrder !== '') {
    const parsedOrder = Math.floor(Number(displayOrder));
    if (Number.isFinite(parsedOrder)) {
      existing.displayOrder = parsedOrder;
    }
  }

  const previousAvailability = existing.availability;
  if (availability !== undefined) {
    if (!AVAILABILITY_LIST.includes(availability)) {
      return sendError(
        res,
        'Availability must be AVAILABLE, UNAVAILABLE, OUT_OF_STOCK, or LIMITED.',
        400
      );
    }
    existing.availability = availability;
  }

  if (isVisible !== undefined) {
    existing.isVisible = isVisible === 'true' || isVisible === true;
  }
  if (waiterVisible !== undefined) {
    existing.waiterVisible = waiterVisible === 'true' || waiterVisible === true;
  }
  if (isVeg !== undefined) {
    existing.isVeg = isVeg === 'true' || isVeg === true;
  }

  const shouldRemoveImage = removeImage === true || removeImage === 'true';
  let pendingDeleteCloudinaryId = '';

  if (req.file) {
    const prevId = existing.cloudinaryPublicId || '';
    const uploaded = await uploadImageBuffer(
      req.file.buffer,
      'altaf-food-court/products',
      req.file.mimetype
    );
    existing.imageUrl = uploaded.imageUrl;
    existing.cloudinaryPublicId = uploaded.cloudinaryPublicId || '';
    if (prevId && prevId !== existing.cloudinaryPublicId) {
      pendingDeleteCloudinaryId = prevId;
    }
  } else if (shouldRemoveImage) {
    const prevId = existing.cloudinaryPublicId || '';
    existing.imageUrl = '';
    existing.cloudinaryPublicId = '';
    if (prevId) {
      pendingDeleteCloudinaryId = prevId;
    }
  } else if (imageUrl !== undefined) {
    const cleanedUrl = String(imageUrl).trim();
    if (cleanedUrl !== existing.imageUrl) {
      existing.imageUrl = cleanedUrl;
      if (!cleanedUrl) {
        const prevId = existing.cloudinaryPublicId || '';
        existing.cloudinaryPublicId = '';
        if (prevId) pendingDeleteCloudinaryId = prevId;
      }
    }
  }

  await measureDbCall(() => existing.save());
  const plainUpdated = existing.toObject();
  if (nextCategoryObj && typeof nextCategoryObj === 'object') {
    plainUpdated.categoryId = nextCategoryObj;
  }
  const enriched = serializeProduct(plainUpdated);

  if (existing.availability !== previousAvailability) {
    AvailabilityHistory.create({
      productId: existing._id,
      productCode: existing.productId,
      productName: existing.productName,
      previousAvailability,
      nextAvailability: existing.availability,
      changedBy: req.user?.adminId || 'ADMIN',
    }).catch(() => {});
  }

  recordAuditLogAsync({
    actor: req.user,
    action: 'PRODUCT_UPDATED',
    entityType: 'PRODUCT',
    entityId: String(existing._id),
    summary: `Updated "${enriched.productName}" (₹${enriched.price}, ${enriched.availability})`,
  });

  if (pendingDeleteCloudinaryId) {
    setImmediate(() => {
      deleteCloudinaryAsset(pendingDeleteCloudinaryId).catch(() => {});
    });
  }

  await invalidateCatalogCaches();
  emitRealtimeEvent('menu:updated', { action: 'updated', product: enriched });
  return sendSuccess(res, enriched, 'Product updated across ecosystem.');
});

export const updateProductAvailability = asyncHandler(async (req, res) => {
  const { availability } = req.body || {};
  if (!AVAILABILITY_LIST.includes(availability)) {
    return sendError(
      res,
      'Availability must be AVAILABLE, UNAVAILABLE, OUT_OF_STOCK, or LIMITED.',
      400
    );
  }

  const existing = await measureDbCall(() => findProductDocByParam(req.params.id));
  if (!existing) {
    return sendError(res, 'Product not found.', 404);
  }

  const previousAvailability = existing.availability;
  existing.availability = availability;
  await measureDbCall(() => existing.save());
  const enriched = serializeProduct(existing);

  if (availability !== previousAvailability) {
    AvailabilityHistory.create({
      productId: existing._id,
      productCode: existing.productId,
      productName: existing.productName,
      previousAvailability,
      nextAvailability: availability,
      changedBy: req.user?.adminId || 'ADMIN',
    }).catch(() => {});
  }

  recordAuditLogAsync({
    actor: req.user,
    action: 'AVAILABILITY_UPDATED',
    entityType: 'PRODUCT',
    entityId: String(existing._id),
    summary: `Changed "${enriched.productName}" availability: ${previousAvailability} -> ${availability}`,
  });

  await invalidateCatalogCaches();
  emitRealtimeEvent('menu:updated', { action: 'availability_changed', product: enriched });
  return sendSuccess(res, enriched, `Availability updated to ${availability}.`);
});

export const updateProductOffer = asyncHandler(async (req, res) => {
  const { isActive, offerPrice, label, startDate, expiryDate } = req.body || {};
  const nextActive = Boolean(isActive);

  const existing = await measureDbCall(() => findProductDocByParam(req.params.id));
  if (!existing) {
    return sendError(res, 'Product not found.', 404);
  }

  const originalPrice = roundCurrency(existing.price);

  if (!nextActive && (offerPrice === null || offerPrice === undefined || offerPrice === '')) {
    existing.offer = {
      isActive: false,
      offerPrice: null,
      label: String(label ?? existing.offer?.label ?? '').trim(),
      startDate: null,
      expiryDate: null,
    };
  } else {
    const parsedOfferPrice = roundCurrency(offerPrice);
    if (!Number.isFinite(parsedOfferPrice) || parsedOfferPrice <= 0) {
      return sendError(res, 'Offer price must be greater than 0.', 400);
    }
    if (parsedOfferPrice >= originalPrice) {
      return sendError(
        res,
        `Offer price (₹${parsedOfferPrice}) must be strictly lower than original price (₹${originalPrice}).`,
        400
      );
    }

    const parsedStart = parseOfferOrCouponDate(startDate, { endOfDayIfDateOnly: false });
    const parsedExpiry = parseOfferOrCouponDate(expiryDate, { endOfDayIfDateOnly: true });
    if (startDate && !parsedStart) {
      return sendError(res, 'Invalid offer start date.', 400);
    }
    if (expiryDate && !parsedExpiry) {
      return sendError(res, 'Invalid offer expiry date.', 400);
    }
    if (parsedStart && parsedExpiry && parsedExpiry.getTime() <= parsedStart.getTime()) {
      return sendError(res, 'Offer expiry date must be later than start date.', 400);
    }

    existing.offer = {
      isActive: nextActive,
      offerPrice: parsedOfferPrice,
      label: String(label || '').trim(),
      startDate: parsedStart,
      expiryDate: parsedExpiry,
    };
  }

  await measureDbCall(() => existing.save());
  const enriched = serializeProduct(existing);

  recordAuditLogAsync({
    actor: req.user,
    action: 'PRODUCT_OFFER_UPDATED',
    entityType: 'PRODUCT',
    entityId: String(existing._id),
    summary: `Updated promotional offer for "${enriched.productName}"`,
  });

  await invalidateCatalogCaches();
  emitRealtimeEvent('menu:updated', { action: 'offer_updated', product: enriched });
  return sendSuccess(
    res,
    enriched,
    enriched.offer?.isActive
      ? `Promotional offer configured for ${enriched.productName}.`
      : `Promotional offer updated for ${enriched.productName}.`
  );
});

export const deleteProduct = asyncHandler(async (req, res) => {
  const key = String(req.params.id || '').trim();
  const idMatch = mongoose.Types.ObjectId.isValid(key) ? { _id: key } : { productId: key };
  const archived = await measureDbCall(() =>
    Product.findOneAndUpdate(
      { ...idMatch, isDeleted: { $ne: true } },
      {
        $set: {
          isDeleted: true,
          isVisible: false,
          waiterVisible: false,
          availability: AVAILABILITY.UNAVAILABLE,
          deletedAt: new Date(),
          deletedBy: req.user?.adminId || 'ADMIN',
        },
      },
      { new: true, projection: '_id productName productId' }
    ).lean()
  );
  if (!archived) {
    return sendError(res, 'Product not found.', 404);
  }

  const archivedId = String(archived._id);
  recordAuditLogAsync({
    actor: req.user,
    action: 'PRODUCT_ARCHIVED',
    entityType: 'PRODUCT',
    entityId: archivedId,
    summary: `Archived product "${archived.productName}" (${archived.productId}); historical order snapshots preserved`,
  });

  await invalidateCatalogCaches();
  emitRealtimeEvent('menu:updated', { action: 'archived', productId: archivedId });
  return sendSuccess(
    res,
    { deletedId: archivedId, archived: true },
    'Product archived from active menu (historical orders preserved).'
  );
});

export const bulkManageProducts = asyncHandler(async (req, res) => {
  const { action, productIds, payload = {} } = req.body || {};
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(productIds) ? productIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  ).map((id) => new mongoose.Types.ObjectId(id));

  if (cleanIds.length === 0) {
    return sendError(res, 'Select at least one valid product.', 400);
  }

  const allowedActions = [
    'update_availability',
    'update_price',
    'update_category',
    'update_visibility',
    'update_waiter_visibility',
    'archive_delete',
  ];
  if (!allowedActions.includes(action)) {
    return sendError(res, 'Unsupported bulk product action.', 400);
  }

  const result = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const targetProducts = await Product.find({
      _id: { $in: cleanIds },
      isDeleted: { $ne: true },
    }).session(session);

    if (targetProducts.length === 0) {
      throw Object.assign(new Error('No active matching products found.'), { statusCode: 404 });
    }

    if (action === 'update_availability') {
      const nextAvailability = payload.availability;
      if (!AVAILABILITY_LIST.includes(nextAvailability)) {
        throw Object.assign(
          new Error('Availability must be AVAILABLE, UNAVAILABLE, OUT_OF_STOCK, or LIMITED.'),
          { statusCode: 400 }
        );
      }

      const historyDocs = [];
      for (const prod of targetProducts) {
        if (prod.availability !== nextAvailability) {
          historyDocs.push({
            productId: prod._id,
            productCode: prod.productId,
            productName: prod.productName,
            previousAvailability: prod.availability,
            nextAvailability,
            changedBy: req.user?.adminId || 'ADMIN',
          });
        }
      }

      await Product.updateMany(
        { _id: { $in: targetProducts.map((p) => p._id) } },
        { $set: { availability: nextAvailability } },
        opts
      );

      if (historyDocs.length > 0) {
        await AvailabilityHistory.insertMany(historyDocs, opts);
      }

      await recordAuditLog(
        {
          actor: req.user,
          action: 'PRODUCT_BULK_AVAILABILITY',
          entityType: 'PRODUCT',
          entityId: String(targetProducts[0]._id),
          summary: `Bulk updated ${targetProducts.length} product(s) to ${nextAvailability}`,
        },
        session
      );

      return {
        affectedCount: targetProducts.length,
        message: `Updated availability to ${nextAvailability} for ${targetProducts.length} product(s).`,
      };
    }

    if (action === 'update_price') {
      const mode = payload.mode || 'set';
      const val = Number(payload.value);
      if (!Number.isFinite(val)) {
        throw Object.assign(new Error('Valid numeric price value is required.'), { statusCode: 400 });
      }
      if (mode === 'set' && val <= 0) {
        throw Object.assign(new Error('Price must be greater than ₹0.'), { statusCode: 400 });
      }

      const ops = targetProducts.map((prod) => {
        const cur = Number(prod.price || 0);
        let nextPrice = cur;
        if (mode === 'set') nextPrice = val;
        else if (mode === 'adjust_percent') nextPrice = cur * (1 + val / 100);
        else if (mode === 'adjust_amount') nextPrice = cur + val;
        else {
          throw Object.assign(new Error('Invalid price update mode.'), { statusCode: 400 });
        }

        nextPrice = Math.max(1, roundCurrency(nextPrice));
        return {
          updateOne: {
            filter: { _id: prod._id },
            update: { $set: { price: nextPrice } },
          },
        };
      });

      await Product.bulkWrite(ops, opts);

      await recordAuditLog(
        {
          actor: req.user,
          action: 'PRODUCT_BULK_PRICE',
          entityType: 'PRODUCT',
          entityId: String(targetProducts[0]._id),
          summary: `Bulk updated price (${mode}: ${val}) across ${targetProducts.length} product(s)`,
        },
        session
      );

      return {
        affectedCount: targetProducts.length,
        message: `Updated prices for ${targetProducts.length} product(s).`,
      };
    }

    if (action === 'update_category') {
      const nextCatId = String(payload.categoryId || '').trim();
      if (!mongoose.Types.ObjectId.isValid(nextCatId)) {
        throw Object.assign(new Error('Valid categoryId is required.'), { statusCode: 400 });
      }
      const cat = await Category.findById(nextCatId).select('_id name').session(session).lean();
      if (!cat) {
        throw Object.assign(new Error('Target category not found.'), { statusCode: 404 });
      }

      await Product.updateMany(
        { _id: { $in: targetProducts.map((p) => p._id) } },
        { $set: { categoryId: cat._id } },
        opts
      );

      await recordAuditLog(
        {
          actor: req.user,
          action: 'PRODUCT_BULK_CATEGORY',
          entityType: 'PRODUCT',
          entityId: String(cat._id),
          summary: `Moved ${targetProducts.length} product(s) to category "${cat.name}"`,
        },
        session
      );

      return {
        affectedCount: targetProducts.length,
        message: `Moved ${targetProducts.length} product(s) to ${cat.name}.`,
      };
    }

    if (action === 'update_visibility') {
      const nextVisible = Boolean(payload.isVisible);
      await Product.updateMany(
        { _id: { $in: targetProducts.map((p) => p._id) } },
        { $set: { isVisible: nextVisible } },
        opts
      );

      return {
        affectedCount: targetProducts.length,
        message: `${nextVisible ? 'Shown' : 'Hidden'} ${targetProducts.length} product(s) on public websites.`,
      };
    }

    if (action === 'update_waiter_visibility') {
      const nextWaiterVisible = Boolean(payload.waiterVisible);
      await Product.updateMany(
        { _id: { $in: targetProducts.map((p) => p._id) } },
        { $set: { waiterVisible: nextWaiterVisible } },
        opts
      );

      await recordAuditLog(
        {
          actor: req.user,
          action: 'PRODUCT_BULK_WAITER_VISIBILITY',
          entityType: 'PRODUCT',
          entityId: String(targetProducts[0]._id),
          summary: `Bulk set Waiter menu visibility=${nextWaiterVisible} across ${targetProducts.length} product(s)`,
        },
        session
      );

      return {
        affectedCount: targetProducts.length,
        message: `${nextWaiterVisible ? 'Shown in' : 'Hidden from'} Waiter menu for ${targetProducts.length} product(s).`,
      };
    }

    if (payload.confirm !== true) {
      throw Object.assign(new Error('Explicit confirmation is required before archiving products.'), {
        statusCode: 400,
      });
    }

    await Product.updateMany(
      { _id: { $in: targetProducts.map((p) => p._id) } },
      {
        $set: {
          isDeleted: true,
          isVisible: false,
          waiterVisible: false,
          availability: AVAILABILITY.UNAVAILABLE,
          deletedAt: new Date(),
          deletedBy: req.user?.adminId || 'ADMIN',
        },
      },
      opts
    );

    await recordAuditLog(
      {
        actor: req.user,
        action: 'PRODUCT_BULK_ARCHIVED',
        entityType: 'PRODUCT',
        entityId: String(targetProducts[0]._id),
        summary: `Archived ${targetProducts.length} product(s); historical orders preserved`,
      },
      session
    );

    return {
      affectedCount: targetProducts.length,
      message: `Archived ${targetProducts.length} product(s). Historical orders remain intact.`,
    };
  });

  emitRealtimeEvent('menu:updated', { action: `bulk_${action}`, affectedCount: result.affectedCount });
  await invalidateCatalogCaches();
  return sendSuccess(res, result, result.message);
});
