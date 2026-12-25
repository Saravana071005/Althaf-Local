import bcrypt from 'bcryptjs';
import { AVAILABILITY } from '../constants/availability.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/payment.js';
import { TABLE_CAPACITY, TABLE_COUNT, TABLE_OCCUPANCY } from '../constants/tables.js';
import { env } from '../config/env.js';
import { withMongoTransaction } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { Setting } from '../models/Setting.js';
import { Table } from '../models/Table.js';
import { findUserByLoginId, hashUserPassword, User } from '../models/User.js';
import {
  ensureTableHasCustomerQr,
  ensureTableHasWaiterQr,
  migrateTableQrRecordsSafe,
} from './tableQrService.js';
import {
  allocateNextProductNumber,
  migrateExistingProductNumbers,
} from './productNumberService.js';

const INITIAL_CATEGORIES = [
  'Rice',
  'Fried Rice',
  'Noodles',
  'Grill',
  'Chicken 65',
  'Starters',
  'Vegetarian',
  'Beverages',
];

const SEED_PRODUCTS = [
  { productId: 'AFC-101', productName: 'Chicken Dum Biryani', category: 'Rice', price: 240, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/biryani-rice.jpg', description: 'Long-grain saffron basmati rice slow-cooked on dum with spiced marinated chicken, caramelized onions, and fresh mint.' },
  { productId: 'AFC-102', productName: 'Jeera Ghee Rice', category: 'Rice', price: 150, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/veg-fried-rice.svg', description: 'Fragrant basmati rice tempered with roasted cumin seeds, pure cow ghee, and toasted cashews.' },
  { productId: 'AFC-103', productName: 'Mutton Pulao', category: 'Rice', price: 310, availability: AVAILABILITY.LIMITED, isVeg: false, imageUrl: '/assets/food/biryani-rice.jpg', description: 'Aromatic house-spiced mutton yakhni pulao simmered with whole garam masala and saffron.' },

  { productId: 'AFC-104', productName: 'Chicken Fried Rice', category: 'Fried Rice', price: 190, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/fried-rice.svg', description: 'High-flame wok-tossed basmati rice with juicy shredded chicken, egg ribbons, spring onions, and soy glaze.' },
  { productId: 'AFC-105', productName: 'Egg Fried Rice', category: 'Fried Rice', price: 160, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/fried-rice.svg', description: 'Classic wok-seared rice folded with fluffy scrambled farm eggs, cracked black pepper, and scallions.' },
  { productId: 'AFC-106', productName: 'Veg Fried Rice', category: 'Fried Rice', price: 140, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/veg-fried-rice.svg', description: 'Crisp garden carrots, French beans, sweet corn, and spring onions tossed with aromatic rice.' },
  { productId: 'AFC-107', productName: 'Schezwan Fried Rice', category: 'Fried Rice', price: 180, availability: AVAILABILITY.LIMITED, isVeg: true, imageUrl: '/assets/food/fried-rice.svg', description: 'Fiery red Schezwan chili-garlic tossed rice packed with roasted peppers and smoky wok aroma.' },
  { productId: 'AFC-108', productName: 'Paneer Fried Rice', category: 'Fried Rice', price: 175, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/veg-fried-rice.svg', description: 'Golden pan-seared paneer cubes tossed into seasoned basmati rice with bell peppers and mild soy.' },

  { productId: 'AFC-109', productName: 'Chicken Noodles', category: 'Noodles', price: 190, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/noodles.svg', description: 'Wok-charred Hakka noodles tossed with spiced chicken strips, cabbage, carrots, and garlic soy.' },
  { productId: 'AFC-110', productName: 'Egg Noodles', category: 'Noodles', price: 160, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/noodles.svg', description: 'Silky street-style noodles stir-fried with double scrambled eggs, scallions, and white pepper.' },
  { productId: 'AFC-111', productName: 'Veg Noodles', category: 'Noodles', price: 145, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/noodles.svg', description: 'Crisp julienned vegetables and springy Hakka noodles finished with toasted sesame oil.' },
  { productId: 'AFC-112', productName: 'Schezwan Hakka Noodles', category: 'Noodles', price: 175, availability: AVAILABILITY.UNAVAILABLE, isVeg: true, imageUrl: '/assets/food/noodles.svg', description: 'Extra-spicy Schezwan chili paste tossed noodles with crunchy capsicum and fried garlic.' },

  { productId: 'AFC-113', productName: 'Grill Chicken', category: 'Grill', price: 260, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/grill-chicken.jpg', description: 'Signature charcoal-roasted half chicken marinated in Arabic spices, garlic toum, and mint chutney.' },
  { productId: 'AFC-114', productName: 'Pepper BBQ Grill Chicken', category: 'Grill', price: 290, availability: AVAILABILITY.LIMITED, isVeg: false, imageUrl: '/assets/food/grill-chicken.jpg', description: 'Flame-kissed chicken basted with freshly crushed Tellicherry black pepper and smoky butter glaze.' },
  { productId: 'AFC-115', productName: 'Tandoori Masala Grill Platter', category: 'Grill', price: 360, availability: AVAILABILITY.UNAVAILABLE, isVeg: false, imageUrl: '/assets/food/grill-chicken.jpg', description: 'Assorted charcoal chicken cuts with spiced onions, pickled chilies, and warm kuboos.' },

  { productId: 'AFC-116', productName: 'Chicken 65', category: 'Chicken 65', price: 220, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/chicken-65.svg', description: 'Crispy South Indian boneless chicken bites tossed with curry leaves, red chili, and tangy yogurt spices.' },
  { productId: 'AFC-117', productName: 'Hyderabadi Spicy Chicken 65', category: 'Chicken 65', price: 240, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/chicken-65.svg', description: 'Double-fried chicken medallions finished in a fiery Hyderabadi chili-garlic tempering.' },
  { productId: 'AFC-118', productName: 'Crispy Garlic Chicken 65', category: 'Chicken 65', price: 235, availability: AVAILABILITY.LIMITED, isVeg: false, imageUrl: '/assets/food/chicken-65.svg', description: 'Crunchy golden chicken 65 infused with crisp fried garlic cloves and green chilies.' },

  { productId: 'AFC-119', productName: 'Chicken Lollipop', category: 'Starters', price: 230, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/chicken-lollipop.svg', description: 'Six crispy French-cut chicken drumettes glazed in sweet-spicy Schezwan garlic sauce.' },
  { productId: 'AFC-120', productName: 'Chilli Chicken Dry', category: 'Starters', price: 210, availability: AVAILABILITY.AVAILABLE, isVeg: false, imageUrl: '/assets/food/chicken-65.svg', description: 'Wok-tossed diced chicken with crunchy capsicum, onions, green chilies, and dark soy.' },
  { productId: 'AFC-121', productName: 'Crispy Honey Garlic Wings', category: 'Starters', price: 220, availability: AVAILABILITY.UNAVAILABLE, isVeg: false, imageUrl: '/assets/food/chicken-lollipop.svg', description: 'Golden-fried chicken wings glazed with caramelized honey, garlic, and toasted sesame.' },

  { productId: 'AFC-122', productName: 'Paneer Butter Masala', category: 'Vegetarian', price: 210, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/paneer-masala.jpg', description: 'Soft malai paneer cubes simmered in rich velvety tomato-cashew butter gravy finished with kasuri methi.' },
  { productId: 'AFC-123', productName: 'Gobi Manchurian Dry', category: 'Vegetarian', price: 165, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/gobi-manchurian.svg', description: 'Crispy cauliflower florets tossed in tangy soy, ginger, garlic, and spring onion glaze.' },
  { productId: 'AFC-124', productName: 'Mushroom Pepper Fry', category: 'Vegetarian', price: 185, availability: AVAILABILITY.LIMITED, isVeg: true, imageUrl: '/assets/food/gobi-manchurian.svg', description: 'Button mushrooms pan-roasted with crushed black pepper, shallots, and fragrant curry leaves.' },

  { productId: 'AFC-125', productName: 'Fresh Lime Juice', category: 'Beverages', price: 60, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/beverages.svg', description: 'Freshly squeezed chilled lime cooler lightly sweetened and served over crushed ice.' },
  { productId: 'AFC-126', productName: 'Mint Lemon Cooler', category: 'Beverages', price: 80, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/beverages.svg', description: 'Refreshing muddled garden mint, fresh lime, sparkling soda, and black salt.' },
  { productId: 'AFC-127', productName: 'Alphonso Mango Lassi', category: 'Beverages', price: 110, availability: AVAILABILITY.UNAVAILABLE, isVeg: true, imageUrl: '/assets/food/beverages.svg', description: 'Thick churned curd blended with ripe Alphonso mango pulp and crushed cardamom.' },
  { productId: 'AFC-128', productName: 'Rose Badam Milk', category: 'Beverages', price: 95, availability: AVAILABILITY.AVAILABLE, isVeg: true, imageUrl: '/assets/food/beverages.svg', description: 'Chilled creamy milk infused with rose syrup, almond slivers, and soaked basil seeds.' },
];

export async function seedInitialDatabase() {
  // 1. Initialize Admin & Chef accounts from backend env ONLY if absent in MongoDB (never overwrite existing passwords)
  if (env.adminUsername && env.adminPassword) {
    const existingAdmin = await findUserByLoginId(env.adminUsername, { select: '_id', lean: true });
    if (!existingAdmin) {
      const passwordHash = await hashUserPassword(env.adminPassword);
      await User.create({
        adminId: env.adminUsername,
        name: 'Altaf Owner Admin',
        role: 'ADMIN',
        passwordHash,
        isActive: true,
        createdBy: 'ENV_INIT',
      });
    }
  }

  if (env.chefUsername && env.chefPassword) {
    const existingChef = await findUserByLoginId(env.chefUsername, { select: '_id', lean: true });
    if (!existingChef) {
      const passwordHash = await hashUserPassword(env.chefPassword);
      await User.create({
        adminId: env.chefUsername,
        name: 'Altaf Kitchen Chef',
        role: 'CHEF',
        passwordHash,
        isActive: true,
        createdBy: 'ENV_INIT',
      });
    }
  }

  if (env.waiterUsername && env.waiterPassword) {
    const existingWaiter = await findUserByLoginId(env.waiterUsername, { select: '_id', lean: true });
    if (!existingWaiter) {
      const passwordHash = await hashUserPassword(env.waiterPassword);
      await User.create({
        adminId: env.waiterUsername,
        name: 'Floor Waiter',
        role: 'WAITER',
        passwordHash,
        isActive: true,
        createdBy: 'ENV_INIT',
      });
    }
  }

  // 2. Default Restaurant Settings & Seed Guard (fail-safe: never seed sample data if check fails)
  let settingDoc = null;
  try {
    settingDoc = await Setting.findOneAndUpdate(
      { key: 'restaurant' },
      { $setOnInsert: { key: 'restaurant' } },
      { upsert: true, new: true }
    )
      .select('key disableSampleSeed lastFreshResetAt')
      .lean();
  } catch (err) {
    console.error('[Seed] Failed to verify Setting.disableSampleSeed; skipping sample seed for safety:', err.message);
    return;
  }

  // Safely assign unique sequential numerical Product IDs to existing active products without altering sample-seed guard
  await migrateExistingProductNumbers().catch((err) => {
    console.error('[ProductMigration] Deferred migration warning:', err?.message || err);
  });

  if (settingDoc?.disableSampleSeed === true) {
    console.log(
      `[Seed] Sample seeding SKIPPED: settings.disableSampleSeed=true (lastFreshResetAt=${settingDoc.lastFreshResetAt || 'configured'}).`
    );
    return;
  }

  console.log('[Seed] settings.disableSampleSeed is false — checking initial starter tables/catalog.');

  // 3. Tables 01 - 06 + Waiter & Customer QR tokens (created only if absent, never overwriting existing statuses)
  for (let num = 1; num <= TABLE_COUNT; num += 1) {
    const tblDoc = await Table.findOneAndUpdate(
      { tableNumber: num },
      {
        $setOnInsert: {
          tableNumber: num,
          capacity: TABLE_CAPACITY,
          occupancyStatus: TABLE_OCCUPANCY.AVAILABLE,
          qrPath: `/order?table=${num}`,
        },
      },
      { upsert: true, new: true }
    );
    await ensureTableHasWaiterQr(tblDoc, 'ENV_INIT');
    await ensureTableHasCustomerQr(tblDoc, 'ENV_INIT');
  }

  await migrateTableQrRecordsSafe();

  // 4. Categories & Products (only if empty so Admin changes persist)
  const catCount = await Category.countDocuments();
  const categoryMap = new Map();

  if (catCount === 0) {
    for (let i = 0; i < INITIAL_CATEGORIES.length; i += 1) {
      const name = INITIAL_CATEGORIES[i];
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const createdCat = await Category.create({
        name,
        slug,
        sortOrder: i + 1,
        isActive: true,
      });
      categoryMap.set(name, createdCat._id);
    }
  } else {
    const allCats = await Category.find().select('_id name').lean();
    allCats.forEach((c) => categoryMap.set(c.name, c._id));
  }

  const prodCount = await Product.countDocuments();
  if (prodCount === 0) {
    await withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      const createdByCode = new Map();

      for (const item of SEED_PRODUCTS) {
        const catId = categoryMap.get(item.category);
        if (!catId) continue;
        const numAlloc = await allocateNextProductNumber(session);
        const [prodDoc] = await Product.create(
          [
            {
              productId: item.productId,
              productNumber: numAlloc.productNumber,
              productNumberCode: numAlloc.productNumberCode,
              productName: item.productName,
              description: item.description,
              categoryId: catId,
              price: item.price,
              stockQuantity: 100,
              imageUrl: item.imageUrl,
              cloudinaryPublicId: '',
              availability: item.availability,
              isVisible: true,
              isVeg: Boolean(item.isVeg),
            },
          ],
          opts
        );
        createdByCode.set(item.productId, { ...item, _id: prodDoc._id });
      }

      const ordCount = await Order.countDocuments().session(session);
      if (ordCount === 0 && createdByCode.size >= 26) {
        const snap = (pid, qty) => {
          const p = createdByCode.get(pid);
          return {
            product: p._id,
            productId: p.productId,
            productName: p.productName,
            categoryName: p.category,
            originalUnitPrice: p.price,
            unitPrice: p.price,
            hasOffer: false,
            offerLabel: '',
            offerSavingsPerUnit: 0,
            offerSavingsTotal: 0,
            couponDiscountShare: 0,
            quantity: qty,
            lineTotal: p.price * qty,
            finalLineTotal: p.price * qty,
          };
        };

        const now = new Date();
        const sampleOrders = [
          {
            orderCode: '#5612',
            orderType: 'DINING',
            tableNumber: 3,
            items: [snap('AFC-104', 1), snap('AFC-110', 2)],
            paymentMethod: PAYMENT_METHODS.CASH,
            paymentStatus: PAYMENT_STATUS.PENDING,
            orderStatus: ORDER_STATUS.PENDING,
            customerNote: 'Medium spice level',
            paidAt: null,
          },
          {
            orderCode: '#5609',
            orderType: 'DINING',
            tableNumber: 1,
            items: [snap('AFC-101', 2), snap('AFC-116', 1), snap('AFC-125', 2)],
            paymentMethod: PAYMENT_METHODS.UPI,
            paymentStatus: PAYMENT_STATUS.PENDING,
            orderStatus: ORDER_STATUS.PENDING,
            customerNote: '',
            paidAt: null,
          },
          {
            orderCode: '#5607',
            orderType: 'DINING',
            tableNumber: 2,
            items: [snap('AFC-113', 1), snap('AFC-119', 1)],
            paymentMethod: PAYMENT_METHODS.CASH,
            paymentStatus: PAYMENT_STATUS.PAID,
            orderStatus: ORDER_STATUS.ACCEPTED,
            customerNote: 'Extra mint chutney',
            acceptedAt: now,
            paidAt: now,
          },
        ];

        for (const ord of sampleOrders) {
          const totalAmount = ord.items.reduce((s, i) => s + i.lineTotal, 0);
          await Order.create(
            [
              {
                ...ord,
                originalSubtotalAmount: totalAmount,
                productOfferDiscountAmount: 0,
                eligibleSubtotalAmount: 0,
                subtotalAmount: totalAmount,
                couponDiscountAmount: 0,
                totalSavingsAmount: 0,
                taxAmount: 0,
                totalAmount,
              },
            ],
            opts
          );

          if (ord.orderStatus === ORDER_STATUS.ACCEPTED || ord.orderStatus === ORDER_STATUS.PENDING) {
            await Table.updateOne(
              { tableNumber: ord.tableNumber },
              { $set: { occupancyStatus: TABLE_OCCUPANCY.HAS_ACTIVE_ORDER } },
              opts
            );
          }
        }
      }
    });
  }
}
