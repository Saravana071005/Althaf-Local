import mongoose from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';

export async function recordAuditLog(
  {
    actor = null,
    action,
    entityType,
    entityId = '',
    summary,
    metadata = null,
  },
  session = null
) {
  const actorUserId =
    actor?.id && mongoose.Types.ObjectId.isValid(String(actor.id))
      ? new mongoose.Types.ObjectId(String(actor.id))
      : null;

  const doc = {
    actorUserId,
    actorAdminId: String(actor?.adminId || 'SYSTEM').slice(0, 64),
    actorRole: String(actor?.role || 'SYSTEM').slice(0, 24),
    action: String(action || '').slice(0, 80),
    entityType: String(entityType || '').slice(0, 48),
    entityId: String(entityId || '').slice(0, 64),
    summary: String(summary || '').slice(0, 255),
    metadata: metadata ?? null,
  };

  try {
    await AuditLog.create([doc], session ? { session } : {});
  } catch (err) {
    console.warn('[AuditLog] Failed to persist audit entry:', err.message);
  }
}

export function recordAuditLogAsync(entry) {
  setImmediate(() => {
    recordAuditLog(entry, null).catch(() => {});
  });
}

export async function listRecentAuditLogs(limit = 50) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const rows = await AuditLog.find()
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit)
    .lean();

  return rows.map((r) => ({
    id: String(r._id),
    actorAdminId: r.actorAdminId,
    actorRole: r.actorRole,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    summary: r.summary,
    metadata: r.metadata || null,
    createdAt: r.createdAt,
  }));
}
