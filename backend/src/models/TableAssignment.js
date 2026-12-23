import mongoose from 'mongoose';

const tableAssignmentSchema = new mongoose.Schema(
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
    qrTokenId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableQrToken',
      default: null,
    },
    assignmentType: {
      type: String,
      enum: ['QR_SCAN', 'ADMIN_REASSIGN', 'MANUAL_SELECT'],
      default: 'QR_SCAN',
    },
    businessDate: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
      trim: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'RELEASED', 'OVERRIDDEN', 'EXPIRED'],
      default: 'ACTIVE',
      index: true,
    },
    scannedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lastScannedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    engagedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
    releasedReason: {
      type: String,
      enum: [
        '',
        'BILL_CLOSED',
        'PAYMENT_VERIFIED',
        'SESSION_CLOSED',
        'RELEASED_PENDING_PAYMENT',
        'DAILY_RESET',
        'ADMIN_OVERRIDE',
        'ADMIN_RELEASE',
      ],
      default: '',
    },
    assignedByAdminId: {
      type: String,
      default: '',
      trim: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
  },
  {
    timestamps: true,
    collection: 'table_assignments',
  }
);

tableAssignmentSchema.index({ waiter: 1, status: 1 });

tableAssignmentSchema.index(
  { tableNumber: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
  }
);

export const TableAssignment =
  mongoose.models.TableAssignment ||
  mongoose.model('TableAssignment', tableAssignmentSchema);
