import { Counter } from '../models/Counter.js';
import { Product } from '../models/Product.js';

const PRODUCT_NUMBER_COUNTER_ID = 'productNumber';
const TAKEAWAY_BILL_COUNTER_ID = 'takeawayBill';

export function formatProductNumberCode(num) {
  const n = Math.floor(Number(num));
  if (!Number.isFinite(n) || n < 1) return '';
  return String(n).padStart(3, '0');
}

export function formatTakeawayBillNumber(seq) {
  const n = Math.floor(Number(seq));
  if (!Number.isFinite(n) || n < 1) return '';
  return `TA-${String(n).padStart(4, '0')}`;
}

export async function syncProductNumberCounter(session = null) {
  let maxQuery = Product.findOne({ productNumber: { $type: 'number' } })
    .sort({ productNumber: -1 })
    .select('productNumber')
    .lean();
  if (session) maxQuery = maxQuery.session(session);

  const highest = await maxQuery;
  const maxExisting = Number(highest?.productNumber || 0);

  const doc = await Counter.findOneAndUpdate(
    { _id: PRODUCT_NUMBER_COUNTER_ID },
    {
      $setOnInsert: { _id: PRODUCT_NUMBER_COUNTER_ID, prefix: '' },
      $max: { seq: maxExisting },
    },
    { upsert: true, returnDocument: 'after', session: session || undefined }
  ).lean();

  return Number(doc?.seq || maxExisting);
}

export async function allocateNextProductNumber(session = null) {
  await syncProductNumberCounter(session);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const updated = await Counter.findOneAndUpdate(
      { _id: PRODUCT_NUMBER_COUNTER_ID },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after', session: session || undefined }
    ).lean();

    const candidate = Number(updated?.seq || 1);
    let existsQuery = Product.findOne({ productNumber: candidate }).select('_id').lean();
    if (session) existsQuery = existsQuery.session(session);
    const conflict = await existsQuery;
    if (!conflict) {
      return {
        productNumber: candidate,
        productNumberCode: formatProductNumberCode(candidate),
      };
    }
    await syncProductNumberCounter(session);
  }

  throw Object.assign(new Error('Unable to allocate unique sequential Product ID.'), {
    statusCode: 500,
  });
}

let migrationPromise = null;

export async function migrateExistingProductNumbers() {
  if (migrationPromise) return migrationPromise;

  migrationPromise = (async () => {
    await syncProductNumberCounter();

    const unnumberedActive = await Product.find({
      isDeleted: { $ne: true },
      $or: [{ productNumber: null }, { productNumber: { $exists: false } }],
    })
      .select('_id productId productName productNumber productNumberCode createdAt')
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    const missingCodeOnly = await Product.find({
      isDeleted: { $ne: true },
      productNumber: { $type: 'number' },
      $or: [{ productNumberCode: '' }, { productNumberCode: { $exists: false } }],
    })
      .select('_id productNumber')
      .lean();

    const bulkOps = [];

    for (const row of unnumberedActive) {
      const next = await allocateNextProductNumber();
      bulkOps.push({
        updateOne: {
          filter: { _id: row._id, $or: [{ productNumber: null }, { productNumber: { $exists: false } }] },
          update: {
            $set: {
              productNumber: next.productNumber,
              productNumberCode: next.productNumberCode,
            },
          },
        },
      });
    }

    for (const row of missingCodeOnly) {
      const code = formatProductNumberCode(row.productNumber);
      if (code) {
        bulkOps.push({
          updateOne: {
            filter: { _id: row._id },
            update: { $set: { productNumberCode: code } },
          },
        });
      }
    }

    if (bulkOps.length > 0) {
      await Product.bulkWrite(bulkOps, { ordered: true });
      await syncProductNumberCounter();
      console.log(
        `[ProductMigration] Safely assigned numerical Product IDs to ${unnumberedActive.length} existing product(s).`
      );
    }

    return {
      migratedCount: unnumberedActive.length,
      formattedCount: missingCodeOnly.length,
    };
  })();

  try {
    return await migrationPromise;
  } finally {
    migrationPromise = null;
  }
}

export async function allocateNextTakeawayBillNumber(session = null, OrderModel = null) {
  let maxSeq = 0;
  if (OrderModel) {
    let q = OrderModel.findOne({ billSequence: { $type: 'number' } })
      .sort({ billSequence: -1 })
      .select('billSequence')
      .lean();
    if (session) q = q.session(session);
    const highest = await q;
    maxSeq = Number(highest?.billSequence || 0);
  }

  await Counter.findOneAndUpdate(
    { _id: TAKEAWAY_BILL_COUNTER_ID },
    {
      $setOnInsert: { _id: TAKEAWAY_BILL_COUNTER_ID, prefix: 'TA-' },
      $max: { seq: maxSeq },
    },
    { upsert: true, returnDocument: 'after', session: session || undefined }
  );

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const updated = await Counter.findOneAndUpdate(
      { _id: TAKEAWAY_BILL_COUNTER_ID },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after', session: session || undefined }
    ).lean();

    const billSequence = Number(updated?.seq || 1);
    const billNumber = formatTakeawayBillNumber(billSequence);

    if (!OrderModel) {
      return { billSequence, billNumber };
    }

    let existsQ = OrderModel.findOne({
      $or: [{ billNumber }, { orderCode: billNumber }],
    })
      .select('_id')
      .lean();
    if (session) existsQ = existsQ.session(session);
    const conflict = await existsQ;
    if (!conflict) {
      return { billSequence, billNumber };
    }
  }

  throw Object.assign(new Error('Unable to allocate unique sequential Takeaway bill number.'), {
    statusCode: 500,
  });
}
