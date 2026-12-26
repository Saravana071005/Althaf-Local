import mongoose from 'mongoose';
import { AVAILABILITY } from '../constants/availability.js';
import { withMongoTransaction } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { invalidateCatalogCaches } from '../services/catalogCacheService.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import { emitRealtimeEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { slugify } from '../utils/orderCode.js';

function formatCategory(cat, stats = { total: 0, available: 0 }) {
  return {
    _id: String(cat._id),
    name: cat.name,
    slug: cat.slug,
    sortOrder: Number(cat.sortOrder || 0),
    isActive: Boolean(cat.isActive),
    totalProducts: Number(stats.total || 0),
    availableProducts: Number(stats.available || 0),
    createdAt: cat.createdAt,
    updatedAt: cat.updatedAt,
  };
}

export const listCategories = asyncHandler(async (req, res) => {
  const cached = await cacheGetJson('catalog:categories:all');
  if (cached) {
    return sendSuccess(res, cached);
  }

  const [categories, productCounts] = await Promise.all([
    Category.find().sort({ sortOrder: 1, name: 1 }).lean(),
    Product.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      {
        $group: {
          _id: '$categoryId',
          total: { $sum: 1 },
          available: {
            $sum: {
              $cond: [
                { $not: [{ $in: ['$availability', [AVAILABILITY.UNAVAILABLE, AVAILABILITY.OUT_OF_STOCK]] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
  ]);

  const countMap = new Map(
    productCounts.map((row) => [
      String(row._id),
      { total: Number(row.total || 0), available: Number(row.available || 0) },
    ])
  );

  const formatted = categories.map((cat) => formatCategory(cat, countMap.get(String(cat._id))));
  await cacheSetJson('catalog:categories:all', formatted, 60);
  return sendSuccess(res, formatted);
});

function normalizeCategoryName(rawName) {
  return String(rawName || '').trim().replace(/\s+/g, ' ');
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSafeCategorySlug(cleanedName) {
  const baseSlug = slugify(cleanedName);
  if (baseSlug) return baseSlug;
  const hex = Buffer.from(cleanedName.toLowerCase(), 'utf8').toString('hex').slice(0, 24);
  return `cat-${hex || Date.now().toString(36)}`;
}

async function findDuplicateCategory({ cleanedName, slug, excludeId = null }) {
  const query = {
    $or: [
      { name: { $regex: new RegExp(`^${escapeRegex(cleanedName)}$`, 'i') } },
      { slug },
    ],
  };
  if (excludeId) {
    query._id = { $ne: excludeId };
  }
  return Category.findOne(query).select('_id name').lean();
}

export const createCategory = asyncHandler(async (req, res) => {
  const { name, sortOrder } = req.body || {};
  const cleaned = normalizeCategoryName(name);
  if (!cleaned) {
    return sendError(res, 'Category name is required.', 400);
  }
  if (cleaned.length > 80) {
    return sendError(res, 'Category name must be 80 characters or fewer.', 400);
  }
  if (!/[\p{L}\p{N}]/u.test(cleaned)) {
    return sendError(res, 'Category name must include letters or numbers.', 400);
  }

  const slug = buildSafeCategorySlug(cleaned);
  const [existing, totalCats] = await Promise.all([
    findDuplicateCategory({ cleanedName: cleaned, slug }),
    Category.countDocuments(),
  ]);
  if (existing) {
    return sendError(res, `Category "${existing.name}" already exists.`, 409);
  }

  const order = Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : totalCats + 1;
  let created;
  try {
    created = await Category.create({
      name: cleaned,
      slug,
      sortOrder: order,
      isActive: true,
    });
  } catch (err) {
    if (err?.code === 11000) {
      return sendError(res, 'A category with this name already exists.', 409);
    }
    throw err;
  }

  const category = formatCategory(created, { total: 0, available: 0 });
  recordAuditLogAsync({
    actor: req.user,
    action: 'CATEGORY_CREATED',
    entityType: 'CATEGORY',
    entityId: String(created._id),
    summary: `Created category "${cleaned}"`,
  });

  await invalidateCatalogCaches();
  emitRealtimeEvent('categories:updated', { action: 'created', category });
  emitRealtimeEvent('menu:updated', { reason: 'category_created' });

  return sendSuccess(res, category, 'Category created.', 201);
});

export const updateCategory = asyncHandler(async (req, res) => {
  const catId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(catId)) {
    return sendError(res, 'Category not found.', 404);
  }

  const { name, sortOrder, isActive } = req.body || {};
  const existing = await Category.findById(catId);
  if (!existing) {
    return sendError(res, 'Category not found.', 404);
  }

  if (name !== undefined) {
    const cleaned = normalizeCategoryName(name);
    if (!cleaned) {
      return sendError(res, 'Category name cannot be empty.', 400);
    }
    if (cleaned.length > 80) {
      return sendError(res, 'Category name must be 80 characters or fewer.', 400);
    }
    if (!/[\p{L}\p{N}]/u.test(cleaned)) {
      return sendError(res, 'Category name must include letters or numbers.', 400);
    }
    const slug = buildSafeCategorySlug(cleaned);
    const dup = await findDuplicateCategory({
      cleanedName: cleaned,
      slug,
      excludeId: existing._id,
    });
    if (dup) {
      return sendError(res, `Another category ("${dup.name}") already uses this name.`, 409);
    }
    existing.name = cleaned;
    existing.slug = slug;
  }

  if (sortOrder !== undefined && Number.isFinite(Number(sortOrder))) {
    existing.sortOrder = Number(sortOrder);
  }
  if (isActive !== undefined) {
    existing.isActive = Boolean(isActive);
  }

  try {
    await existing.save();
  } catch (err) {
    if (err?.code === 11000) {
      return sendError(res, 'Another category already uses this name.', 409);
    }
    throw err;
  }
  const category = formatCategory(existing);

  recordAuditLogAsync({
    actor: req.user,
    action: 'CATEGORY_UPDATED',
    entityType: 'CATEGORY',
    entityId: String(existing._id),
    summary: `Updated category "${existing.name}"`,
  });

  await invalidateCatalogCaches();
  emitRealtimeEvent('categories:updated', { action: 'updated', category });
  emitRealtimeEvent('menu:updated', { reason: 'category_updated' });

  return sendSuccess(res, category, 'Category updated.');
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const catId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(catId)) {
    return sendError(res, 'Category not found.', 404);
  }
  const reassignToCategoryId = String(
    req.body?.reassignToCategoryId || req.query?.reassignToCategoryId || ''
  ).trim();

  const deletionOutcome = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const existing = await Category.findById(catId).session(session);
    if (!existing) {
      throw Object.assign(new Error('Category not found.'), { statusCode: 404 });
    }

    const productCount = await Product.countDocuments({
      categoryId: existing._id,
      isDeleted: { $ne: true },
    }).session(session);

    let reassignedTo = null;
    if (productCount > 0) {
      if (!reassignToCategoryId || !mongoose.Types.ObjectId.isValid(reassignToCategoryId)) {
        throw Object.assign(
          new Error(
            `Cannot delete "${existing.name}" while ${productCount} product(s) still belong to it. Select a replacement category to safely reassign them.`
          ),
          { statusCode: 409 }
        );
      }
      if (reassignToCategoryId === String(existing._id)) {
        throw Object.assign(
          new Error('Replacement category must be different from the category being deleted.'),
          { statusCode: 400 }
        );
      }

      const targetCategory = await Category.findById(reassignToCategoryId).session(session);
      if (!targetCategory) {
        throw Object.assign(new Error('Selected replacement category was not found.'), {
          statusCode: 404,
        });
      }

      await Product.updateMany(
        { categoryId: existing._id },
        { $set: { categoryId: targetCategory._id } },
        opts
      );
      reassignedTo = { _id: String(targetCategory._id), name: targetCategory.name };
    }

    await Category.deleteOne({ _id: existing._id }).session(session);

    await recordAuditLog(
      {
        actor: req.user,
        action: 'CATEGORY_DELETED',
        entityType: 'CATEGORY',
        entityId: String(existing._id),
        summary: reassignedTo
          ? `Deleted category "${existing.name}" and reassigned ${productCount} product(s) to "${reassignedTo.name}"`
          : `Deleted category "${existing.name}"`,
      },
      session
    );

    return { reassignedCount: productCount, reassignedTo };
  });

  emitRealtimeEvent('categories:updated', { action: 'deleted', categoryId: catId });
  emitRealtimeEvent('menu:updated', { reason: 'category_deleted' });
  await invalidateCatalogCaches();

  return sendSuccess(
    res,
    { deletedId: catId, ...deletionOutcome },
    deletionOutcome.reassignedTo
      ? `Category deleted and ${deletionOutcome.reassignedCount} product(s) reassigned to "${deletionOutcome.reassignedTo.name}".`
      : 'Category deleted.'
  );
});
