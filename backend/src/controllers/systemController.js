import {
  createMongoBackupSnapshot,
  listMongoBackupSnapshots,
} from '../../scripts/backupMongo.js';
import { restoreMongoBackupSnapshot } from '../../scripts/restoreMongo.js';
import { getDatabaseHealth } from '../config/db.js';
import { env, isCloudinaryConfigured } from '../config/env.js';
import { listRecentAuditLogs, recordAuditLog } from '../services/auditService.js';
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
