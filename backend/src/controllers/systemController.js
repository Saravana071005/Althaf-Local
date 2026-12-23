import fs from 'node:fs/promises';
import {
  createMongoBackupSnapshot,
  listMongoBackupSnapshots,
} from '../../scripts/backupMongo.js';
import { restoreMongoBackupSnapshot } from '../../scripts/restoreMongo.js';
import { getDatabaseHealth, withMongoTransaction } from '../config/db.js';
import { env, isCloudinaryConfigured } from '../config/env.js';
import { AvailabilityHistory } from '../models/AvailabilityHistory.js';
import { BillGroup } from '../models/BillGroup.js';
import { Category } from '../models/Category.js';
import { Coupon } from '../models/Coupon.js';
import { Customer } from '../models/Customer.js';
import { CustomerQrToken } from '../models/CustomerQrToken.js';
import { Notification } from '../models/Notification.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { Setting } from '../models/Setting.js';
import { Table } from '../models/Table.js';
import { TableAssignment } from '../models/TableAssignment.js';
import { TableDailyAccess } from '../models/TableDailyAccess.js';
import { TableQrToken } from '../models/TableQrToken.js';
import { TableSession } from '../models/TableSession.js';
import { listRecentAuditLogs, recordAuditLog } from '../services/auditService.js';
import { invalidateOperationalCaches } from '../services/catalogCacheService.js';
import { emitRealtimeEvent, emitRoleEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';

export const getSystemStatus = asyncHandler(async (req, res) => {
  const [auditLogs, backups] = await Promise.all([
    listRecentAuditLogs(30).catch(() => []),
    listMongoBackupSnapshots(env.localBackupsDir).catch(() => []),
  ]);

  return sendSuccess(res, {
    mongodb: getDatabaseHealth(),
    cloudinaryConfigured: isCloudinaryConfigured(),
    desktopMode: env.desktopMode,
    backupsDir: env.localBackupsDir,
    backups,
    auditLogs,
  });
});

export const runMongoBackup = asyncHandler(async (req, res) => {
  const result = await createMongoBackupSnapshot({
    backupsDir: env.localBackupsDir,
    createdBy: req.user?.adminId || 'ADMIN',
  });

  await recordAuditLog({
    actor: req.user,
    action: 'MONGODB_BACKUP_CREATED',
    entityType: 'DATABASE',
    entityId: env.mongodbDatabase,
    summary: `Saved MongoDB JSON backup snapshot (${result.fileName})`,
    metadata: result.counts,
  });

  return sendSuccess(res, result, `Backup created: ${result.fileName}`);
});

export const runMongoRestore = asyncHandler(async (req, res) => {
  const { fileName } = req.body || {};
  if (!fileName || !String(fileName).trim()) {
    return sendError(res, 'Select a valid backup fileName to restore.', 400);
  }

  const result = await restoreMongoBackupSnapshot({
    fileName: String(fileName).trim(),
    backupsDir: env.localBackupsDir,
  });

  await recordAuditLog({
    actor: req.user,
    action: 'MONGODB_BACKUP_RESTORED',
    entityType: 'DATABASE',
    entityId: env.mongodbDatabase,
    summary: `Restored MongoDB snapshot from ${result.fileName}`,
    metadata: result.counts,
  });

  return sendSuccess(res, result, `Database restored cleanly from ${result.fileName}.`);
});

const FRESH_RESET_CONFIRMATION_PHRASE = 'RESET BUSINESS DATA';

const BUSINESS_RESET_MODELS = [
  ['products', Product],
  ['categories', Category],
  ['orders', Order],
  ['billGroups', BillGroup],
  ['tableSessions', TableSession],
  ['customers', Customer],
  ['coupons', Coupon],
  ['availabilityHistory', AvailabilityHistory],
  ['notifications', Notification],
  ['tableAssignments', TableAssignment],
  ['tableDailyAccess', TableDailyAccess],
  ['tableQrTokens', TableQrToken],
  ['customerQrTokens', CustomerQrToken],
  ['tables', Table],
];

export const runFreshBusinessReset = asyncHandler(async (req, res) => {
  const { confirmReset, confirmationText } = req.body || {};
  if (
    confirmReset !== true ||
    String(confirmationText || '').trim().toUpperCase() !== FRESH_RESET_CONFIRMATION_PHRASE
  ) {
    return sendError(
      res,
      `Explicit confirmation required. Send confirmReset: true and type "${FRESH_RESET_CONFIRMATION_PHRASE}".`,
      400
    );
  }

  // 1. Mandatory verified backup BEFORE any destructive operation
  const backup = await createMongoBackupSnapshot({
    backupsDir: env.localBackupsDir,
    createdBy: req.user?.adminId || 'ADMIN',
  });
  const backupStat = await fs.stat(backup.backupPath).catch(() => null);
  if (!backupStat || !backupStat.isFile() || backupStat.size <= 0) {
    return sendError(res, 'Fresh reset aborted: pre-reset backup verification failed.', 500);
  }

  const countsBefore = {};
  const countsAfter = {};

  // 2. Clear business collections ONLY; never delete User accounts, JWT secrets, or Setting
  await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};

    for (const [label, Model] of BUSINESS_RESET_MODELS) {
      countsBefore[label] = await Model.countDocuments({}, opts);
      await Model.deleteMany({}, opts);
      countsAfter[label] = await Model.countDocuments({}, opts);
    }

    await Setting.findOneAndUpdate(
      { key: 'restaurant' },
      {
        $set: {
          disableSampleSeed: true,
          lastFreshResetAt: new Date(),
          lastFreshResetBy: req.user?.adminId || 'ADMIN',
        },
      },
      { upsert: true, ...opts }
    );
  });

  // 3. Invalidate caches, audit log, and broadcast real-time updates
  await invalidateOperationalCaches({ includeWaiterAccess: true });

  await recordAuditLog({
    actor: req.user,
    action: 'FRESH_BUSINESS_RESET',
    entityType: 'DATABASE',
    entityId: env.mongodbDatabase,
    summary: `Fresh business data reset completed by "${req.user?.adminId || 'ADMIN'}" (backup: ${backup.fileName})`,
    metadata: {
      backupFileName: backup.fileName,
      countsBefore,
      countsAfter,
    },
  });

  emitRealtimeEvent('products:updated', { reset: true });
  emitRealtimeEvent('categories:updated', { reset: true });
  emitRealtimeEvent('orders:updated', { reset: true });
  emitRealtimeEvent('table:updated', { reset: true });
  emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', { reset: true });

  return sendSuccess(
    res,
    {
      backup,
      countsBefore,
      countsAfter,
      preserved: [
        'Admin, Chef & Waiter User Accounts',
        'JWT & Authentication Configuration',
        'Restaurant Settings & System Configuration',
        'Audit Logs & Verified Backup Snapshot',
      ],
    },
    `Fresh business setup complete. Backup saved to ${backup.fileName}.`
  );
});
