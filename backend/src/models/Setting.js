import mongoose from 'mongoose';
import { BRAND } from '../constants/brand.js';

const settingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'restaurant',
    },
    restaurantName: {
      type: String,
      default: BRAND.name,
    },
    tagline: {
      type: String,
      default: BRAND.tagline,
    },
    address: {
      type: String,
      default: BRAND.defaultAddress,
    },
    phone: {
      type: String,
      default: BRAND.defaultPhone,
    },
    openingHours: {
      type: String,
      default: BRAND.defaultHours,
    },
    serviceRadiusKm: {
      type: Number,
      default: BRAND.defaultRadiusKm,
    },
    upiId: {
      type: String,
      default: 'altaffoodcourt@upi',
    },
    upiMerchantName: {
      type: String,
      default: 'Altaf Food Court',
    },
    upiQrImageUrl: {
      type: String,
      default: '',
    },
    upiQrPublicId: {
      type: String,
      default: '',
    },
    orderingAppUrl: {
      type: String,
      default: 'https://altaf-food-court-ordering.vercel.app',
    },
    availabilityAppUrl: {
      type: String,
      default: 'https://althaf-website.vercel.app',
    },
    waiterAppUrl: {
      type: String,
      default: 'http://localhost:5176',
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    servingDelayThresholdMinutes: {
      type: Number,
      default: 8,
      min: 1,
      max: 120,
    },
    gstEnabled: {
      type: Boolean,
      default: false,
    },
    gstMode: {
      type: String,
      enum: ['NONE', 'CGST_SGST', 'IGST'],
      default: 'NONE',
    },
    gstRatePercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    cgstRatePercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 50,
    },
    sgstRatePercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 50,
    },
    igstRatePercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    gstin: {
      type: String,
      default: '',
      trim: true,
      maxlength: 20,
    },
    tableReleasePasswordHash: {
      type: String,
      default: '',
      select: false,
    },
    tableReleasePasswordUpdatedAt: {
      type: Date,
      default: null,
    },
    tableReleasePasswordUpdatedBy: {
      type: String,
      default: '',
      trim: true,
    },
    disableSampleSeed: {
      type: Boolean,
      default: false,
    },
    lastFreshResetAt: {
      type: Date,
      default: null,
    },
    lastFreshResetBy: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

export const Setting = mongoose.models.Setting || mongoose.model('Setting', settingSchema);
