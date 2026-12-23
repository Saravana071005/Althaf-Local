import mongoose from 'mongoose';
import {
  TABLE_CAPACITY,
  TABLE_ENGAGEMENT_STATUS,
  TABLE_OCCUPANCY,
  TABLE_STATUS,
} from '../constants/tables.js';

const tableSchema = new mongoose.Schema(
  {
    tableNumber: {
      type: Number,
      required: true,
      unique: true,
      min: 1,
      max: 999,
    },
    tableName: {
      type: String,
      default: '',
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    capacity: {
      type: Number,
      default: TABLE_CAPACITY,
      min: 1,
      max: 20,
    },
    occupancyStatus: {
      type: String,
      enum: Object.values(TABLE_OCCUPANCY),
      default: TABLE_OCCUPANCY.AVAILABLE,
    },
    engagementStatus: {
      type: String,
      enum: Object.values(TABLE_ENGAGEMENT_STATUS),
      default: TABLE_ENGAGEMENT_STATUS.AVAILABLE,
    },
    qrPath: {
      type: String,
      default: '',
    },
    publicRefCode: {
      type: String,
      default: '',
      trim: true,
    },
    waiterQrStatus: {
      type: String,
      enum: ['ACTIVE', 'DISABLED', 'NOT_GENERATED', 'REVOKED'],
      default: 'ACTIVE',
      index: true,
    },
    waiterQrEnabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    customerQrStatus: {
      type: String,
      enum: ['ACTIVE', 'DISABLED', 'NOT_GENERATED', 'REVOKED'],
      default: 'ACTIVE',
      index: true,
    },
    customerQrEnabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    customerQrVersion: {
      type: Number,
      default: 1,
      min: 0,
    },
    customerQrPublicRefCode: {
      type: String,
      default: '',
      trim: true,
    },
    activeAssignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableAssignment',
      default: null,
    },
    currentSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableSession',
      default: null,
      index: true,
    },
    currentStatus: {
      type: String,
      enum: Object.values(TABLE_STATUS),
      default: TABLE_STATUS.AVAILABLE,
      index: true,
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
    waiterScannedAt: {
      type: Date,
      default: null,
    },
    engagedAt: {
      type: Date,
      default: null,
    },
    lastReleasedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

export const Table = mongoose.models.Table || mongoose.model('Table', tableSchema);
