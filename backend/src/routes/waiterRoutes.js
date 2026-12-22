import { Router } from 'express';
import {
  cancelWaiterOrder,
  closeWaiterTable,
  createWaiterBillGroup,
  createWaiterTableOrder,
  getPublicQrNotice,
  getWaiterTableDetails,
  listWaiterTables,
  markWaiterOrderItemServed,
  markWaiterOrderServed,
  moveWaiterTableSeat,
  releaseWaiterTableWithPendingPayment,
  scanWaiterTableQr,
  selectWaiterTable,
} from '../controllers/waiterController.js';
import { requireAuth, requireWaiterRole } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';

const router = Router();

const qrNoticeRateLimit = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  keyPrefix: 'qr-public',
  message: 'Too many QR requests. Please wait before scanning again.',
});

const qrScanRateLimit = createRateLimiter({
  windowMs: 60_000,
  max: 25,
  keyPrefix: 'qr-scan',
  message: 'Too many QR validation attempts. Please wait a minute.',
});

const releasePasswordRateLimit = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 5,
  keyPrefix: 'table-release-pwd',
  message: 'Too many Table Release Password attempts. Please wait 5 minutes before trying again.',
});

router.use(requireDatabase);

// Public unauthenticated QR endpoint for customer phone cameras — exposes zero table/product/order data
router.get('/qr/public-notice', qrNoticeRateLimit, getPublicQrNotice);

// Protected Waiter (and Admin) endpoints
router.post('/qr/scan', requireAuth, requireWaiterRole, qrScanRateLimit, scanWaiterTableQr);
router.get('/tables', requireAuth, requireWaiterRole, listWaiterTables);
router.post('/tables/:tableNumber/select', requireAuth, requireWaiterRole, selectWaiterTable);
router.get('/tables/:tableNumber', requireAuth, requireWaiterRole, getWaiterTableDetails);
router.post('/tables/:tableNumber/orders', requireAuth, requireWaiterRole, createWaiterTableOrder);
router.post('/tables/:tableNumber/bill-groups', requireAuth, requireWaiterRole, createWaiterBillGroup);
router.post('/tables/:tableNumber/bill-groups/move-seat', requireAuth, requireWaiterRole, moveWaiterTableSeat);
router.post('/tables/:tableNumber/close', requireAuth, requireWaiterRole, closeWaiterTable);
router.post(
  '/tables/:tableNumber/release-pending',
  requireAuth,
  requireWaiterRole,
  releasePasswordRateLimit,
  releaseWaiterTableWithPendingPayment
);
router.patch('/orders/:id/serve', requireAuth, requireWaiterRole, markWaiterOrderServed);
router.patch('/orders/:id/items/:itemId/serve', requireAuth, requireWaiterRole, markWaiterOrderItemServed);
router.post('/orders/:id/cancel', requireAuth, requireWaiterRole, cancelWaiterOrder);

export default router;
