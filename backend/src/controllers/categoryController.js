import mongoose from 'mongoose';
import { AVAILABILITY } from '../constants/availability.js';
import { withMongoTransaction } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { invalidateCatalogCaches } from '../services/catalogCacheService.js';
import { recordAuditLog } from '../services/auditService.js';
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

export const createCategory = asyncHandler(async (req, res) => {
  const { name, sortOrder } = req.body || {};
  const cleaned = String(name || '').trim();
  if (!cleaned) {
    return sendError(res, 'Category name is required.', 400);
  }

  const slug = slugify(cleaned);
  const category = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const existing = await Category.findOne({ $or: [{ name: cleaned }, { slug }] })
      .select('_id')
      .session(session)
      .lean();
    if (existing) {
      throw Object.assign(new Error('A category with this name already exists.'), {
        statusCode: 409,
      });
    }

    const totalCats = await Category.countDocuments().session(session);
    const order = Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : totalCats + 1;

    const [created] = await Category.create(
      [
        {
          name: cleaned,
          slug,
          sortOrder: order,
          isActive: true,
        },
      ],
      opts
    );

    await recordAuditLog(
      {
        actor: req.user,
        action: 'CATEGORY_CREATED',
        entityType: 'CATEGORY',
        entityId: String(created._id),
        summary: `Created category "${cleaned}"`,
      },
      session
    );

    return formatCategory(created, { total: 0, available: 0 });
  });

  emitRealtimeEvent('categories:updated', { action: 'created', category });
  emitRealtimeEvent('menu:updated', { reason: 'category_created' });
  await invalidateCatalogCaches();

  return sendSuccess(res, category, 'Category created.', 201);
});

export const updateCategory = asyncHandler(async (req, res) => {
  const catId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(catId)) {
    return sendError(res, 'Category not found.', 404);
  }

  const { name, sortOrder, isActive } = req.body || {};
  const category = await withMongoTransaction(async (session) => {
    const existing = await Category.findById(catId).session(session);
    if (!existing) {
      throw Object.assign(new Error('Category not found.'), { statusCode: 404 });
    }

    if (name !== undefined) {
      const cleaned = String(name).trim();
      if (!cleaned) {
        throw Object.assign(new Error('Category name cannot be empty.'), { statusCode: 400 });
      }
      const slug = slugify(cleaned);
      const dup = await Category.findOne({
        _id: { $ne: existing._id },
        $or: [{ name: cleaned }, { slug }],
      })
        .select('_id')
        .session(session)
        .lean();
      if (dup) {
        throw Object.assign(new Error('Another category already uses this name.'), {
          statusCode: 409,
        });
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

    await existing.save(session ? { session } : {});

    await recordAuditLog(
      {
        actor: req.user,
        action: 'CATEGORY_UPDATED',
        entityType: 'CATEGORY',
        entityId: String(existing._id),
        summary: `Updated category "${existing.name}"`,
      },
      session
    );

    return formatCategory(existing);
  });

  emitRealtimeEvent('categories:updated', { action: 'updated', category });
  emitRealtimeEvent('menu:updated', { reason: 'category_updated' });
  await invalidateCatalogCaches();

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
