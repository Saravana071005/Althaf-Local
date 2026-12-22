import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: false,
      default: null,
      trim: true,
      maxlength: 120,
    },
    alternateNames: {
      type: [String],
      default: [],
    },
    mobileNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: [/^[6-9]\d{9}$/, 'Mobile number must be a valid 10-digit Indian mobile number'],
    },
    firstOrderDate: {
      type: Date,
      default: Date.now,
    },
    lastOrderDate: {
      type: Date,
      default: Date.now,
    },
    totalOrders: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmountSpent: {
      type: Number,
      default: 0,
      min: 0,
    },
    orderUpdatesConsent: {
      type: Boolean,
      default: true,
    },
    marketingConsent: {
      type: Boolean,
      default: false,
    },
    marketingConsentUpdatedAt: {
      type: Date,
      default: null,
    },
    privacyPolicyAcceptedAt: {
      type: Date,
      default: null,
    },
    privacyPolicyVersion: {
      type: String,
      trim: true,
      default: '2026-01',
    },
    preferences: {
      spiceLevel: {
        type: String,
        trim: true,
        default: '',
      },
      dietaryNotes: {
        type: String,
        trim: true,
        maxlength: 240,
        default: '',
      },
      preferredOrderType: {
        type: String,
        trim: true,
        default: '',
      },
    },
  },
  { timestamps: true }
);

customerSchema.index({ name: 1 });
customerSchema.index({ lastOrderDate: -1, createdAt: -1 });
customerSchema.index({ totalAmountSpent: -1 });

export const Customer =
  mongoose.models.Customer || mongoose.model('Customer', customerSchema);
