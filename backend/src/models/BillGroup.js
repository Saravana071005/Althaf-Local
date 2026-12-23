import mongoose from 'mongoose';
import { BILL_GROUP_STATUS } from '../constants/tables.js';

const billGroupSchema = new mongoose.Schema(
  {
    billGroupId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    groupCode: {
      type: String,
      required: true,
      trim: true,
      maxlength: 16,
    },
    groupName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableSession',
      required: true,
      index: true,
    },
    sessionCode: {
      type: String,
      default: '',
      trim: true,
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
    seatIds: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Bill group must be assigned at least one seat.',
      },
    },
    status: {
      type: String,
      enum: Object.values(BILL_GROUP_STATUS),
      default: BILL_GROUP_STATUS.ACTIVE,
      index: true,
    },
    orderIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Order',
      },
    ],
    subtotal: {
      type: Number,
      default: 0,
      min: 0,
    },
    discount: {
      type: Number,
      default: 0,
      min: 0,
    },
    tax: {
      type: Number,
      default: 0,
      min: 0,
    },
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
      enum: ['PENDING', 'PAID'],
      default: 'PENDING',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ['', 'CASH', 'UPI'],
      default: '',
    },
    settledAt: {
      type: Date,
      default: null,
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
    openedByWaiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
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
    clientRequestId: {
      type: String,
      trim: true,
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: 'bill_groups',
  }
);

billGroupSchema.index({ sessionId: 1, groupCode: 1 }, { unique: true });
billGroupSchema.index({ sessionId: 1, createdAt: 1, _id: 1 });
billGroupSchema.index({ sessionId: 1, status: 1 });
billGroupSchema.index({ tableNumber: 1, status: 1 });
billGroupSchema.index(
  { sessionId: 1, clientRequestId: 1 },
  {
    unique: true,
    name: 'uniq_billgroup_client_request',
    partialFilterExpression: { clientRequestId: { $type: 'string' } },
  }
);
// Atomic seat exclusivity inside an open bill group of the same active table session
billGroupSchema.index(
  { sessionId: 1, seatIds: 1 },
  {
    unique: true,
    name: 'uniq_seat_in_open_bill_group',
    partialFilterExpression: {
      status: { $in: [BILL_GROUP_STATUS.ACTIVE, BILL_GROUP_STATUS.PAYMENT_PENDING] },
    },
  }
);

export const BillGroup =
  mongoose.models.BillGroup || mongoose.model('BillGroup', billGroupSchema);
