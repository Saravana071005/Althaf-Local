import mongoose from 'mongoose';

const tableDailyAccessSchema = new mongoose.Schema(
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
    waiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    waiterId: {
      type: String,
      required: true,
      trim: true,
    },
    waiterName: {
      type: String,
      required: true,
      trim: true,
    },
    businessDate: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
      trim: true,
    },
    qrTokenId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableQrToken',
      default: null,
    },
    firstScannedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lastAccessedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'EXPIRED', 'REVOKED'],
      default: 'ACTIVE',
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'table_daily_access',
  }
);

tableDailyAccessSchema.index(
  { waiter: 1, tableNumber: 1, businessDate: 1 },
  { unique: true }
);
tableDailyAccessSchema.index({ waiter: 1, businessDate: 1, status: 1 });
tableDailyAccessSchema.index({ status: 1, businessDate: 1 });

export const TableDailyAccess =
  mongoose.models.TableDailyAccess ||
  mongoose.model('TableDailyAccess', tableDailyAccessSchema);
