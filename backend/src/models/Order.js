import mongoose from 'mongoose';
import {
  ITEM_STATUS,
  ITEM_STATUS_LIST,
  ORDER_STATUS,
  ORDER_STATUS_LIST,
} from '../constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';

const orderItemSnapshotSchema = new mongoose.Schema(
  {
    itemId: {
      type: String,
      default: '',
      trim: true,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    productId: {
      type: String,
      required: true,
    },
    productName: {
      type: String,
      required: true,
    },
    categoryName: {
      type: String,
      default: '',
    },
    originalUnitPrice: {
      type: Number,
      default: null,
      min: 0,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    hasOffer: {
      type: Boolean,
      default: false,
    },
    offerLabel: {
      type: String,
      default: '',
    },
    offerSavingsPerUnit: {
      type: Number,
      default: 0,
      min: 0,
    },
    offerSavingsTotal: {
      type: Number,
      default: 0,
      min: 0,
    },
    couponDiscountShare: {
      type: Number,
      default: 0,
      min: 0,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    lineTotal: {
      type: Number,
      required: true,
      min: 0,
    },
    finalLineTotal: {
      type: Number,
      default: null,
      min: 0,
    },
    itemStatus: {
      type: String,
      enum: ITEM_STATUS_LIST,
      default: ITEM_STATUS.PENDING,
    },
    seatId: {
      type: String,
      default: '',
      trim: true,
    },
    billGroupId: {
      type: String,
      default: '',
      trim: true,
    },
    servedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    confirmedBy: {
      type: String,
      default: '',
      trim: true,
    },
    preparingAt: {
      type: Date,
      default: null,
    },
    preparingBy: {
      type: String,
      default: '',
      trim: true,
    },
    kitchenReadyAt: {
      type: Date,
      default: null,
    },
    readyBy: {
      type: String,
      default: '',
      trim: true,
    },
    servedAt: {
      type: Date,
      default: null,
    },
    servedByWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    servedByWaiterName: {
      type: String,
      default: '',
      trim: true,
    },
    delayAlertTriggeredAt: {
      type: Date,
      default: null,
    },
    delayExceeded: {
      type: Boolean,
      default: false,
    },
    delayDurationMs: {
      type: Number,
      default: null,
      min: 0,
    },
    prepToServeDurationMs: {
      type: Number,
      default: null,
      min: 0,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    orderType: {
      type: String,
      enum: ['DINING', 'DINE_IN', 'TAKEAWAY'],
      default: 'DINING',
    },
    tableNumber: {
      type: Number,
      required: function () {
        return this.orderType !== 'TAKEAWAY';
      },
      min: 1,
      max: 999,
      default: null,
    },
    tableSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableAssignment',
      default: null,
      index: true,
    },
    tableSession: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TableSession',
      default: null,
      index: true,
    },
    tableSessionCode: {
      type: String,
      default: '',
      trim: true,
    },
    billGroup: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BillGroup',
      default: null,
      index: true,
    },
    billGroupId: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    billGroupName: {
      type: String,
      default: '',
      trim: true,
    },
    seatIds: {
      type: [String],
      default: [],
    },
    businessDate: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
      index: true,
    },
    customerName: {
      type: String,
      default: null,
      trim: true,
      maxlength: 80,
    },
    customerMobile: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    items: {
      type: [orderItemSnapshotSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Order must contain at least one item.',
      },
    },
    originalSubtotalAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    productOfferDiscountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    eligibleSubtotalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    subtotalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    couponDiscountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalSavingsAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    appliedCoupon: {
      couponId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Coupon',
        default: null,
      },
      code: {
        type: String,
        default: '',
      },
      name: {
        type: String,
        default: '',
      },
      discountType: {
        type: String,
        enum: ['PERCENTAGE', 'FIXED', ''],
        default: '',
      },
      discountValue: {
        type: Number,
        default: 0,
      },
      applicableScope: {
        type: String,
        enum: ['ALL', 'SELECTED', ''],
        default: '',
      },
      eligibleSubtotal: {
        type: Number,
        default: 0,
      },
      discountAmount: {
        type: Number,
        default: 0,
      },
    },
    couponUsageReleased: {
      type: Boolean,
      default: false,
    },
    taxAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMethod: {
      type: String,
      enum: Object.values(PAYMENT_METHODS),
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(PAYMENT_STATUS),
      default: PAYMENT_STATUS.PENDING,
    },
    orderStatus: {
      type: String,
      enum: ORDER_STATUS_LIST,
      default: ORDER_STATUS.NEW,
    },
    customerNote: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    adminReceivedAt: {
      type: Date,
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    acceptedByAdminId: {
      type: String,
      default: '',
      trim: true,
    },
    kitchenSentAt: {
      type: Date,
      default: null,
    },
    chefReceivedAt: {
      type: Date,
      default: null,
    },
    preparingAt: {
      type: Date,
      default: null,
    },
    readyAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectedReason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    cancellationTokenHash: {
      type: String,
      default: '',
      select: false,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancelledBy: {
      type: String,
      enum: ['', 'CUSTOMER', 'ADMIN', 'WAITER'],
      default: '',
    },
    cancelledReason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    cancelledByWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    cancelledByWaiterName: {
      type: String,
      default: '',
      trim: true,
    },
    sessionClosedAt: {
      type: Date,
      default: null,
      index: true,
    },
    closedByRole: {
      type: String,
      enum: ['', 'WAITER', 'ADMIN'],
      default: '',
    },
    closedByWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    submittedByRole: {
      type: String,
      enum: ['', 'CUSTOMER', 'WAITER', 'ADMIN'],
      default: '',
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
    servedAt: {
      type: Date,
      default: null,
    },
    servedByWaiterId: {
      type: String,
      default: '',
      trim: true,
    },
    paymentPendingNotifiedAt: {
      type: Date,
      default: null,
    },
    clientRequestId: {
      type: String,
      default: undefined,
      trim: true,
    },
  },
  { timestamps: true }
);

orderSchema.index({ createdAt: -1, _id: -1 });
orderSchema.index({ assignedWaiter: 1, createdAt: -1 });
orderSchema.index({ submittedByRole: 1, createdAt: -1 });
orderSchema.index({ tableSession: 1, sessionClosedAt: 1, orderStatus: 1, createdAt: 1 });
orderSchema.index({ billGroup: 1, createdAt: 1 });
orderSchema.index({ orderStatus: 1, acceptedAt: 1, createdAt: 1 });
orderSchema.index({ tableNumber: 1, createdAt: -1 });
orderSchema.index({ tableNumber: 1, sessionClosedAt: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ sessionClosedAt: 1, tableNumber: 1, orderStatus: 1 });
orderSchema.index({ orderStatus: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ adminReceivedAt: 1, orderStatus: 1 });
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ assignedWaiter: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1, acceptedAt: 1 });
orderSchema.index({ customerMobile: 1, createdAt: -1 });
orderSchema.index({ 'appliedCoupon.couponId': 1, createdAt: -1 });
orderSchema.index(
  { clientRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientRequestId: { $type: 'string' } },
  }
);

export const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);
