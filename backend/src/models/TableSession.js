import mongoose from 'mongoose';
import { TABLE_SESSION_STATUS } from '../constants/tables.js';

const tableSessionSchema = new mongoose.Schema(
  {
    sessionCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    sessionNumber: {
      type: Number,
      required: true,
      min: 1,
    },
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
    seatCount: {
      type: Number,
      default: 4,
      min: 1,
      max: 20,
    },
    billGroupIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BillGroup',
      },
    ],
    businessDate: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    assignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableAssignment',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(TABLE_SESSION_STATUS),
      default: TABLE_SESSION_STATUS.ACTIVE,
      index: true,
    },
    openedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    closedAt: {
      type: Date,
      default: null,
    },
    releasedAt: {
      type: Date,
      default: null,
      index: true,
    },
    settledAt: {
      type: Date,
      default: null,
    },
    openedByRole: {
      type: String,
      enum: ['WAITER', 'ADMIN', 'CUSTOMER', 'SYSTEM'],
      default: 'WAITER',
    },
    openedByWaiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    openedByWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    openedByWaiterName: {
      type: String,
      default: '',
      trim: true,
    },
    closedByRole: {
      type: String,
      enum: ['', 'ADMIN', 'WAITER', 'SYSTEM'],
      default: '',
    },
    closedByUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    closedById: {
      type: String,
      default: '',
      trim: true,
    },
    closedByName: {
      type: String,
      default: '',
      trim: true,
    },
    releasedByWaiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    releasedByWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    releasedByWaiterName: {
      type: String,
      default: '',
      trim: true,
    },
    releaseReason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    settledById: {
      type: String,
      default: '',
      trim: true,
    },
    settledByName: {
      type: String,
      default: '',
      trim: true,
    },
    orderIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Order',
      },
    ],
    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    pendingAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PARTIAL', 'PAID'],
      default: 'PENDING',
      index: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
  },
  {
    timestamps: true,
    collection: 'table_sessions',
  }
);

// Atomic MongoDB guarantee: only ONE open (ACTIVE or PAYMENT_PENDING) session can exist per table at any time.
tableSessionSchema.index(
  { tableNumber: 1 },
  {
    unique: true,
    name: 'uniq_open_session_per_table',
    partialFilterExpression: {
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    },
  }
);

tableSessionSchema.index({ status: 1, releasedAt: -1, createdAt: -1 });
tableSessionSchema.index({ tableNumber: 1, openedAt: -1 });
tableSessionSchema.index({ tableNumber: 1, businessDate: 1, sessionNumber: -1 });

export const TableSession =
  mongoose.models.TableSession || mongoose.model('TableSession', tableSessionSchema);
