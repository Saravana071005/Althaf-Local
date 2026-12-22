import mongoose from 'mongoose';
import { withMongoTransaction } from '../config/db.js';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { recordAuditLog } from '../services/auditService.js';
import { recalculateCustomerTotals } from '../services/customerService.js';
import { emitRoleEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { validateCustomerName } from '../utils/phoneValidation.js';
import { roundCurrency } from '../utils/pricing.js';
import { sanitizeOrderForResponse } from './orderController.js';

function formatCustomerDoc(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    _id: String(plain._id),
    name: plain.name,
    alternateNames: Array.isArray(plain.alternateNames) ? plain.alternateNames : [],
    mobileNumber: plain.mobileNumber,
    firstOrderDate: plain.firstOrderDate,
    lastOrderDate: plain.lastOrderDate,
    totalOrders: Number(plain.totalOrders || 0),
    totalAmountSpent: roundCurrency(plain.totalAmountSpent || 0),
    orderUpdatesConsent: plain.orderUpdatesConsent !== false,
    marketingConsent: Boolean(plain.marketingConsent),
    marketingConsentUpdatedAt: plain.marketingConsentUpdatedAt || null,
    privacyPolicyAcceptedAt: plain.privacyPolicyAcceptedAt || null,
    privacyPolicyVersion: plain.privacyPolicyVersion || '2026-01',
    preferences: plain.preferences || { spiceLevel: '', dietaryNotes: '', preferredOrderType: '' },
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

export const listCustomers = asyncHandler(async (req, res) => {
  const rawSearch = String(req.query.search || '').trim();
  const filter = {};

  if (rawSearch) {
    const escaped = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    const compactDigits = rawSearch.replace(/[\s+-]/g, '').replace(/^91(?=[6-9]\d{9}$)/, '');
    filter.$or = [{ name: regex }, { alternateNames: regex }, { mobileNumber: regex }];
    if (compactDigits && /^\d+$/.test(compactDigits)) {
      filter.$or.push({ mobileNumber: new RegExp(compactDigits) });
    }
  }

  const pageParam = Number(req.query.page || 0);
  const limitParam = Number(req.query.limit || 0);
  const usePagination =
    Number.isInteger(pageParam) &&
    pageParam > 0 &&
    Number.isInteger(limitParam) &&
    limitParam > 0;
  const safeLimit = usePagination ? Math.min(200, Math.max(1, limitParam)) : 0;

  const [allMatchingAgg, customerDocs] = await Promise.all([
    Customer.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          totalCustomers: { $sum: 1 },
          totalOrders: { $sum: '$totalOrders' },
          totalRevenue: { $sum: '$totalAmountSpent' },
          repeatCustomers: {
            $sum: { $cond: [{ $gt: ['$totalOrders', 1] }, 1, 0] },
          },
        },
      },
    ]),
    usePagination
      ? Customer.find(filter)
          .sort({ lastOrderDate: -1, createdAt: -1 })
          .skip((pageParam - 1) * safeLimit)
          .limit(safeLimit)
          .lean()
      : Customer.find(filter).sort({ lastOrderDate: -1, createdAt: -1 }).lean(),
  ]);

  const customers = customerDocs.map(formatCustomerDoc);
  const agg = allMatchingAgg[0] || {
    totalCustomers: 0,
    totalOrders: 0,
    totalRevenue: 0,
    repeatCustomers: 0,
  };

  const summary = {
    totalCustomers: Number(agg.totalCustomers || 0),
    totalOrders: Number(agg.totalOrders || 0),
    totalRevenue: roundCurrency(agg.totalRevenue || 0),
    repeatCustomers: Number(agg.repeatCustomers || 0),
  };

  const pagination = usePagination
    ? {
        page: pageParam,
        limit: safeLimit,
        total: summary.totalCustomers,
        totalPages: Math.max(1, Math.ceil(summary.totalCustomers / safeLimit)),
      }
    : {
        page: 1,
        limit: customers.length || 1,
        total: summary.totalCustomers,
        totalPages: 1,
      };

  return sendSuccess(res, { customers, summary, pagination });
});

export const getCustomerOrderHistory = asyncHandler(async (req, res) => {
  const custId = String(req.params.customerId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(custId)) {
    return sendError(res, 'Valid customer ID is required.', 400);
  }

  const customerDoc = await recalculateCustomerTotals(custId);
  if (!customerDoc) {
    return sendError(res, 'Customer record not found.', 404);
  }

  const rawOrders = await Order.find({
    $or: [{ customer: customerDoc._id }, { customerMobile: customerDoc.mobileNumber }],
  })
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  return sendSuccess(res, {
    customer: formatCustomerDoc(customerDoc),
    orders: rawOrders.map(sanitizeOrderForResponse),
  });
});

export const updateCustomerDetails = asyncHandler(async (req, res) => {
  const custId = String(req.params.customerId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(custId)) {
    return sendError(res, 'Valid customer ID is required.', 400);
  }

  const { name, orderUpdatesConsent, marketingConsent, preferences } = req.body || {};

  const updated = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const customer = await Customer.findById(custId).session(session);
    if (!customer) {
      throw Object.assign(new Error('Customer record not found.'), { statusCode: 404 });
    }

    if (name !== undefined) {
      const check = validateCustomerName(name);
      if (!check.valid) {
        throw Object.assign(new Error(check.error), { statusCode: 400 });
      }
      customer.name = check.name;
      if (!customer.alternateNames.includes(check.name)) {
        customer.alternateNames.push(check.name);
      }
    }

    if (orderUpdatesConsent !== undefined) {
      customer.orderUpdatesConsent = Boolean(orderUpdatesConsent);
    }
    if (marketingConsent !== undefined) {
      customer.marketingConsent = Boolean(marketingConsent);
      customer.marketingConsentUpdatedAt = new Date();
    }
    if (preferences && typeof preferences === 'object') {
      customer.preferences = {
        spiceLevel:
          preferences.spiceLevel !== undefined
            ? String(preferences.spiceLevel).trim()
            : customer.preferences?.spiceLevel || '',
        dietaryNotes:
          preferences.dietaryNotes !== undefined
            ? String(preferences.dietaryNotes).trim().slice(0, 240)
            : customer.preferences?.dietaryNotes || '',
        preferredOrderType:
          preferences.preferredOrderType !== undefined
            ? String(preferences.preferredOrderType).trim()
            : customer.preferences?.preferredOrderType || '',
      };
    }

    await customer.save(opts);

    await recordAuditLog(
      {
        actor: req.user,
        action: 'CUSTOMER_UPDATED',
        entityType: 'CUSTOMER',
        entityId: String(customer._id),
        summary: `Updated customer details/consent for "${customer.name}"`,
      },
      session
    );

    return formatCustomerDoc(customer);
  });

  emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: custId });
  return sendSuccess(res, updated, 'Customer details updated.');
});

export const deleteCustomerRecord = asyncHandler(async (req, res) => {
  const custId = String(req.params.customerId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(custId)) {
    return sendError(res, 'Valid customer ID is required.', 400);
  }

  const { deletedName, scrubbedOrdersCount } = await withMongoTransaction(async (session) => {
    const customer = await Customer.findById(custId).session(session);
    if (!customer) {
      throw Object.assign(new Error('Customer record not found.'), { statusCode: 404 });
    }

    const mobile = customer.mobileNumber;
    const custName = customer.name;

    // Anonymize linked orders while keeping bill totals, items, and tax/accounting history intact
    const ordRes = await Order.updateMany(
      { $or: [{ customer: customer._id }, { customerMobile: mobile }] },
      {
        $set: {
          customer: null,
          customerName: 'Deleted Customer',
          customerMobile: '',
          customerNote: '',
        },
      },
      session ? { session } : {}
    );

    await Customer.deleteOne({ _id: customer._id }).session(session);

    await recordAuditLog(
      {
        actor: req.user,
        action: 'CUSTOMER_PII_DELETED',
        entityType: 'CUSTOMER',
        entityId: custId,
        summary: `Deleted customer profile "${custName}" and anonymized ${ordRes.modifiedCount || 0} linked order(s)`,
      },
      session
    );

    return {
      deletedName: custName,
      scrubbedOrdersCount: Number(ordRes.modifiedCount || 0),
    };
  });

  emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: custId, action: 'deleted' });
  return sendSuccess(
    res,
    { deletedId: custId, anonymizedOrders: scrubbedOrdersCount },
    `Deleted PII for "${deletedName}" and preserved ${scrubbedOrdersCount} anonymized billing record(s).`
  );
});

export const exportAllCustomerHistories = asyncHandler(async (req, res) => {
  const [customerDocs, allOrderDocs] = await Promise.all([
    Customer.find().sort({ lastOrderDate: -1, createdAt: -1 }).lean(),
    Order.find({
      $or: [{ customer: { $ne: null } }, { customerMobile: { $nin: ['', null] } }],
    })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
  ]);

  const allOrders = allOrderDocs.map(sanitizeOrderForResponse);
  const ordersByMobile = new Map();
  const ordersByCustomerId = new Map();

  for (const ord of allOrders) {
    if (ord.customer) {
      const cid = String(ord.customer);
      if (!ordersByCustomerId.has(cid)) ordersByCustomerId.set(cid, []);
      ordersByCustomerId.get(cid).push(ord);
    } else if (ord.customerMobile) {
      if (!ordersByMobile.has(ord.customerMobile)) ordersByMobile.set(ord.customerMobile, []);
      ordersByMobile.get(ord.customerMobile).push(ord);
    }
  }

  const entries = customerDocs.map((custDoc) => {
    const customer = formatCustomerDoc(custDoc);
    const byId = ordersByCustomerId.get(customer._id) || [];
    const byMob = ordersByMobile.get(customer.mobileNumber) || [];
    const seen = new Set(byId.map((o) => o._id));
    const merged = [...byId];
    for (const o of byMob) {
      if (!seen.has(o._id)) merged.push(o);
    }
    return {
      customer,
      orders: merged.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    };
  });

  const summary = {
    totalCustomers: customerDocs.length,
    totalOrders: customerDocs.reduce((s, c) => s + Number(c.totalOrders || 0), 0),
    totalRevenue: roundCurrency(
      customerDocs.reduce((s, c) => s + Number(c.totalAmountSpent || 0), 0)
    ),
  };

  return sendSuccess(res, { entries, summary });
});
