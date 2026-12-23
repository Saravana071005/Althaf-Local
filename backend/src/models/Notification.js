import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from '../constants/orderStatus.js';

const notificationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      required: true,
      index: true,
    },
    eventKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    tableNumber: {
      type: Number,
      default: null,
      index: true,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
      index: true,
    },
    orderCode: {
      type: String,
      default: '',
      trim: true,
    },
    tableSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableAssignment',
      default: null,
      index: true,
    },
    itemId: {
      type: String,
      default: '',
      trim: true,
    },
    productName: {
      type: String,
      default: '',
      trim: true,
    },
    quantity: {
      type: Number,
      default: null,
      min: 1,
    },
    kitchenReadyAt: {
      type: Date,
      default: null,
    },
    servedAt: {
      type: Date,
      default: null,
    },
    thresholdMinutes: {
      type: Number,
      default: 8,
      min: 1,
    },
    assignedWaiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    assignedWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    assignedWaiterName: {
      type: String,
      default: '',
      trim: true,
    },
    targetRoles: {
      type: [String],
      default: ['ADMIN', 'WAITER'],
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'RESOLVED'],
      default: 'ACTIVE',
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    resolvedReason: {
      type: String,
      default: '',
      trim: true,
    },
    acknowledgedByAdminAt: {
      type: Date,
      default: null,
    },
    acknowledgedByWaiterAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'notifications',
  }
);

notificationSchema.index({ status: 1, type: 1, createdAt: -1 });
notificationSchema.index({ status: 1, createdAt: -1 });
notificationSchema.index({ assignedWaiter: 1, status: 1, createdAt: -1 });
notificationSchema.index({ order: 1, type: 1, status: 1, itemId: 1 });
notificationSchema.index({ status: 1, tableNumber: 1, type: 1 });

export const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
