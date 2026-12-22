import { ORDER_STATUS } from '../constants/orderStatus.js';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { roundCurrency } from '../utils/pricing.js';

/**
 * Race-safe MongoDB customer upsert keyed uniquely on canonical 10-digit mobileNumber.
 * Runs inside a MongoDB session/transaction when available.
 */
export async function upsertCustomerOnOrderCreate(
  {
    name,
    mobileNumber,
    orderTotal,
    orderDate = new Date(),
    orderUpdatesConsent,
    marketingConsent,
    privacyAccepted = false,
    preferences,
  },
  session = null
) {
  const cleanAmount = roundCurrency(orderTotal || 0);
  const cleanName = String(name || '').trim();
  const setFields = {};
  if (cleanName) {
    setFields.name = cleanName;
  }

  if (orderUpdatesConsent !== undefined) {
    setFields.orderUpdatesConsent = Boolean(orderUpdatesConsent);
  }
  if (marketingConsent !== undefined) {
    setFields.marketingConsent = Boolean(marketingConsent);
    setFields.marketingConsentUpdatedAt = orderDate;
  }
  if (privacyAccepted) {
    setFields.privacyPolicyAcceptedAt = orderDate;
    setFields.privacyPolicyVersion = '2026-01';
  }
  if (preferences && typeof preferences === 'object') {
    if (preferences.spiceLevel !== undefined) {
      setFields['preferences.spiceLevel'] = String(preferences.spiceLevel || '').trim();
    }
    if (preferences.dietaryNotes !== undefined) {
      setFields['preferences.dietaryNotes'] = String(preferences.dietaryNotes || '').trim().slice(0, 240);
    }
    if (preferences.preferredOrderType !== undefined) {
      setFields['preferences.preferredOrderType'] = String(preferences.preferredOrderType || '').trim();
    }
  }

  const updateDoc = {
    $setOnInsert: {
      mobileNumber,
      firstOrderDate: orderDate,
    },
    $max: {
      lastOrderDate: orderDate,
    },
    $inc: {
      totalOrders: 1,
      totalAmountSpent: cleanAmount,
    },
  };
  if (Object.keys(setFields).length > 0) {
    updateDoc.$set = setFields;
  }
  if (cleanName) {
    updateDoc.$addToSet = {
      alternateNames: cleanName,
    };
  }

  return Customer.findOneAndUpdate(
    { mobileNumber },
    updateDoc,
    {
      upsert: true,
      returnDocument: 'after',
      session,
      setDefaultsOnInsert: true,
    }
  );
}

/**
 * Reconciles a customer's persisted summary stats from non-cancelled / non-rejected orders.
 */
export async function recalculateCustomerTotals(customerId, session = null) {
  if (!customerId) return null;

  const customer = await Customer.findById(customerId).session(session);
  if (!customer) return null;

  const orders = await Order.find({
    $or: [{ customer: customer._id }, { customerMobile: customer.mobileNumber }],
  })
    .select('orderStatus totalAmount createdAt')
    .sort({ createdAt: 1 })
    .session(session)
    .lean();

  if (orders.length === 0) {
    return customer.toObject();
  }

  const activeOrders = orders.filter(
    (o) => ![ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED].includes(o.orderStatus)
  );
  const totalOrders = activeOrders.length;
  const totalAmountSpent = roundCurrency(
    activeOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0)
  );
  const firstOrderDate = orders[0].createdAt || customer.firstOrderDate;
  const lastOrderDate = orders[orders.length - 1].createdAt || customer.lastOrderDate;

  const updated = await Customer.findByIdAndUpdate(
    customer._id,
    {
      $set: {
        totalOrders,
        totalAmountSpent,
        firstOrderDate,
        lastOrderDate,
      },
    },
    { returnDocument: 'after', session }
  ).lean();

  return updated || customer.toObject();
}
