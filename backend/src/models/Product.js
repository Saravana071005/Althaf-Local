import mongoose from 'mongoose';
import { AVAILABILITY, AVAILABILITY_LIST } from '../constants/availability.js';

const productOfferSchema = new mongoose.Schema(
  {
    isActive: {
      type: Boolean,
      default: false,
    },
    offerPrice: {
      type: Number,
      min: 0,
      default: null,
    },
    label: {
      type: String,
      trim: true,
      default: '',
    },
    startDate: {
      type: Date,
      default: null,
    },
    expiryDate: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    productId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    productNumber: {
      type: Number,
      default: null,
      min: 1,
    },
    productNumberCode: {
      type: String,
      default: '',
      trim: true,
    },
    productName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
      index: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    stockQuantity: {
      type: Number,
      default: 100,
      min: 0,
    },
    offer: {
      type: productOfferSchema,
      default: () => ({}),
    },
    imageUrl: {
      type: String,
      trim: true,
      default: '/assets/food/fried-rice.svg',
    },
    cloudinaryPublicId: {
      type: String,
      trim: true,
      default: '',
    },
    availability: {
      type: String,
      enum: AVAILABILITY_LIST,
      default: AVAILABILITY.AVAILABLE,
      index: true,
    },
    isVisible: {
      type: Boolean,
      default: true,
      index: true,
    },
    waiterVisible: {
      type: Boolean,
      default: true,
      index: true,
    },
    isVeg: {
      type: Boolean,
      default: false,
    },
    displayOrder: {
      type: Number,
      default: 0,
      index: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

productSchema.index({ isDeleted: 1, isVisible: 1, availability: 1, categoryId: 1 });
productSchema.index({ isDeleted: 1, waiterVisible: 1, availability: 1, categoryId: 1 });
productSchema.index({ isDeleted: 1, displayOrder: 1, updatedAt: -1 });
productSchema.index({ isDeleted: 1, isVisible: 1, displayOrder: 1, createdAt: -1, _id: -1 });
productSchema.index({ isDeleted: 1, waiterVisible: 1, displayOrder: 1, productName: 1 });
productSchema.index({ createdAt: -1 });
productSchema.index({ productName: 'text', description: 'text' });
productSchema.index(
  { productNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { productNumber: { $type: 'number' } },
  }
);
productSchema.index({ productNumberCode: 1 });

export const Product = mongoose.models.Product || mongoose.model('Product', productSchema);
