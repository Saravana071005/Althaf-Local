import mongoose from 'mongoose';
import { AVAILABILITY_LIST } from '../constants/availability.js';

const availabilityHistorySchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    productCode: {
      type: String,
      trim: true,
      default: '',
    },
    productName: {
      type: String,
      trim: true,
      default: '',
    },
    previousAvailability: {
      type: String,
      required: true,
      enum: AVAILABILITY_LIST,
    },
    nextAvailability: {
      type: String,
      required: true,
      enum: AVAILABILITY_LIST,
    },
    changedBy: {
      type: String,
      trim: true,
      default: 'ADMIN',
      maxlength: 64,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'availability_history',
  }
);

availabilityHistorySchema.index({ createdAt: -1 });

export const AvailabilityHistory =
  mongoose.models.AvailabilityHistory ||
  mongoose.model('AvailabilityHistory', availabilityHistorySchema);
