import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorAdminId: {
      type: String,
      trim: true,
      default: 'SYSTEM',
      maxlength: 64,
    },
    actorRole: {
      type: String,
      trim: true,
      default: 'SYSTEM',
      maxlength: 24,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      index: true,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 48,
      index: true,
    },
    entityId: {
      type: String,
      trim: true,
      default: '',
      maxlength: 64,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'audit_logs',
  }
);

auditLogSchema.index({ createdAt: -1, _id: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
