import { withMongoTransaction } from '../config/db.js';
import { Setting } from '../models/Setting.js';
import { recordAuditLog } from '../services/auditService.js';
import {
  getCachedRestaurantSettings,
  invalidateSettingsCaches,
} from '../services/catalogCacheService.js';
import { setAdminTableReleasePassword } from '../services/tableSessionService.js';
import { deleteCloudinaryAsset, uploadImageBuffer } from '../services/cloudinaryService.js';
import { emitRealtimeEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { resolveValidTimezone } from '../utils/businessDate.js';
import { isLocalOrPrivateUrl, isValidPublicHttpUrl } from '../utils/publicUrl.js';

function formatSettings(doc) {
  return {
    _id: String(doc._id),
    key: doc.key || 'restaurant',
    restaurantName: doc.restaurantName || 'ALTHAF FOOD COURT',
    tagline: doc.tagline || 'Freshly Cooked • Dine-In & Takeaway',
    address: doc.address || 'Main Food Court Street',
    phone: doc.phone || '+91 98765 43210',
    openingHours: doc.openingHours || '11:30 AM – 11:30 PM',
    serviceRadiusKm: Number(doc.serviceRadiusKm || 5),
    upiId: doc.upiId || '',
    upiMerchantName: doc.upiMerchantName || 'ALTHAF FOOD COURT',
    upiQrImageUrl: doc.upiQrImageUrl || '',
    upiQrPublicId: doc.upiQrPublicId || '',
    orderingAppUrl: doc.orderingAppUrl || '',
    availabilityAppUrl: doc.availabilityAppUrl || 'https://althaf-website.vercel.app',
    waiterAppUrl: doc.waiterAppUrl || '',
    timezone: resolveValidTimezone(doc.timezone),
    servingDelayThresholdMinutes: Number(doc.servingDelayThresholdMinutes || 8),
    tableReleasePasswordUpdatedAt: doc.tableReleasePasswordUpdatedAt || null,
    tableReleasePasswordUpdatedBy: doc.tableReleasePasswordUpdatedBy || '',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export const getTableReleasePasswordStatus = asyncHandler(async (req, res) => {
  const hasHash = Boolean(
    await Setting.exists({
      key: 'restaurant',
      tableReleasePasswordHash: { $nin: ['', null] },
    })
  );
  const meta = await Setting.findOne({ key: 'restaurant' })
    .select('tableReleasePasswordUpdatedAt tableReleasePasswordUpdatedBy')
    .lean();

  return sendSuccess(res, {
    hasTableReleasePassword: hasHash,
    updatedAt: meta?.tableReleasePasswordUpdatedAt || null,
    updatedBy: meta?.tableReleasePasswordUpdatedBy || '',
  });
});

export const updateTableReleasePassword = asyncHandler(async (req, res) => {
  const rawPassword = req.body?.tableReleasePassword ?? req.body?.password ?? '';
  const result = await setAdminTableReleasePassword({
    newPassword: rawPassword,
    actorUser: req.user,
  });

  await invalidateSettingsCaches();
  emitRealtimeEvent('settings:updated', {
    tableReleasePasswordUpdatedAt: result.tableReleasePasswordUpdatedAt,
  });

  return sendSuccess(
    res,
    result,
    'Admin Table Release Password updated securely.'
  );
});

export const getSettings = asyncHandler(async (req, res) => {
  const doc = await getCachedRestaurantSettings();
  return sendSuccess(res, formatSettings(doc));
});

export const updateSettings = asyncHandler(async (req, res) => {
  const current = await Setting.findOneAndUpdate(
    { key: 'restaurant' },
    { $setOnInsert: { key: 'restaurant' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );

  if (req.body?.restaurantName !== undefined) {
    current.restaurantName = String(req.body.restaurantName).trim();
  }
  if (req.body?.tagline !== undefined) {
    current.tagline = String(req.body.tagline).trim();
  }
  if (req.body?.address !== undefined) {
    current.address = String(req.body.address).trim();
  }
  if (req.body?.phone !== undefined) {
    current.phone = String(req.body.phone).trim();
  }
  if (req.body?.openingHours !== undefined) {
    current.openingHours = String(req.body.openingHours).trim();
  }
  if (req.body?.serviceRadiusKm !== undefined && Number(req.body.serviceRadiusKm) > 0) {
    current.serviceRadiusKm = Number(req.body.serviceRadiusKm);
  }
  if (req.body?.upiId !== undefined) {
    current.upiId = String(req.body.upiId).trim();
  }
  if (req.body?.upiMerchantName !== undefined) {
    current.upiMerchantName = String(req.body.upiMerchantName).trim();
  }
  if (req.body?.orderingAppUrl !== undefined) {
    current.orderingAppUrl = String(req.body.orderingAppUrl).trim();
  }
  if (req.body?.availabilityAppUrl !== undefined) {
    const nextAvailUrl = String(req.body.availabilityAppUrl).trim().replace(/\/+$/, '');
    if (nextAvailUrl) {
      if (isLocalOrPrivateUrl(nextAvailUrl) || !isValidPublicHttpUrl(nextAvailUrl)) {
        return sendError(
          res,
          'Customer Availability Website URL must be a deployed public https:// domain and cannot use localhost, 127.0.0.1, or a private local IP.',
          400
        );
      }
      current.availabilityAppUrl = nextAvailUrl;
    } else {
      current.availabilityAppUrl = 'https://althaf-website.vercel.app';
    }
  }
  if (req.body?.waiterAppUrl !== undefined) {
    current.waiterAppUrl = String(req.body.waiterAppUrl).trim();
  }
  if (req.body?.timezone !== undefined) {
    current.timezone = resolveValidTimezone(req.body.timezone);
  }
  if (req.body?.servingDelayThresholdMinutes !== undefined) {
    const mins = Number(req.body.servingDelayThresholdMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 120) {
      return sendError(
        res,
        'Food serving delay threshold must be between 1 and 120 minutes.',
        400
      );
    }
    current.servingDelayThresholdMinutes = Math.round(mins);
  }

  if (req.body?.clearUpiQr === 'true' || req.body?.clearUpiQr === true) {
    if (current.upiQrPublicId) {
      await deleteCloudinaryAsset(current.upiQrPublicId);
    }
    current.upiQrImageUrl = '';
    current.upiQrPublicId = '';
  }

  if (req.file) {
    const prevId = current.upiQrPublicId || '';
    const uploaded = await uploadImageBuffer(
      req.file.buffer,
      'altaf-food-court/upi',
      req.file.mimetype
    );
    current.upiQrImageUrl = uploaded.imageUrl;
    current.upiQrPublicId = uploaded.cloudinaryPublicId || '';
    if (prevId && current.upiQrPublicId && prevId !== current.upiQrPublicId) {
      await deleteCloudinaryAsset(prevId);
    }
  }

  const savedDto = await withMongoTransaction(async (session) => {
    await current.save(session ? { session } : {});
    await recordAuditLog(
      {
        actor: req.user,
        action: 'SETTINGS_UPDATED',
        entityType: 'SETTING',
        entityId: 'restaurant',
        summary: 'Updated restaurant profile & payment settings',
      },
      session
    );
    return formatSettings(current);
  });

  emitRealtimeEvent('settings:updated', { settings: savedDto });
  await invalidateSettingsCaches();
  return sendSuccess(res, savedDto, 'Settings saved.');
});
