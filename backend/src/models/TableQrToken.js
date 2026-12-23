import mongoose from 'mongoose';

const tableQrTokenSchema = new mongoose.Schema(
  {
    table: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Table',
      required: true,
      index: true,
    },
    tableNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 999,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    encryptedToken: {
      type: String,
      required: true,
      select: false,
    },
    publicRefCode: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    qrType: {
      type: String,
      enum: ['WAITER'],
      default: 'WAITER',
      index: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'DISABLED', 'REVOKED'],
      default: 'ACTIVE',
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    createdByAdminId: {
      type: String,
      default: '',
      trim: true,
    },
    disabledAt: {
      type: Date,
      default: null,
    },
    disabledByAdminId: {
      type: String,
      default: '',
      trim: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedByAdminId: {
      type: String,
      default: '',
      trim: true,
    },
    lastScannedAt: {
      type: Date,
      default: null,
    },
    lastScannedByWaiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'table_qr_tokens',
  }
);

tableQrTokenSchema.index(
  { tableNumber: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
  }
);

export const TableQrToken =
  mongoose.models.TableQrToken || mongoose.model('TableQrToken', tableQrTokenSchema);
