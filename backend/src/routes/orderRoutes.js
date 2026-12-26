import { Router } from 'express';
import {
  cancelOrderByCustomer,
  createOrder,
  getOrderById,
  listKitchenOrders,
  listOrders,
  listPublicActiveTables,
  markKitchenOrdersReceived,
  markOrderAdminReceived,
  markOrderItemServedByAdmin,
  updateKitchenOrderItemStatus,
  updateKitchenOrderStatus,
  updateOrderStatus,
  validateDiningTableQr,
} from '../controllers/orderController.js';
import {
  requireAdminOnly,
  requireAuth,
  requireKitchenRole,
} from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/dining-qr/validate', validateDiningTableQr);
router.get('/public-tables', listPublicActiveTables);
router.post('/', createOrder);
router.post('/:id/cancel', cancelOrderByCustomer);

// Chef + Admin kitchen queue strictly filtered to ACCEPTED | PREPARING | READY
router.get('/kitchen', requireAuth, requireKitchenRole, listKitchenOrders);
router.post('/kitchen/received', requireAuth, requireKitchenRole, markKitchenOrdersReceived);
router.patch('/:id/kitchen-status', requireAuth, requireKitchenRole, updateKitchenOrderStatus);
router.put('/:id/kitchen-status', requireAuth, requireKitchenRole, updateKitchenOrderStatus);
router.patch('/:id/items/:itemId/kitchen-status', requireAuth, requireKitchenRole, updateKitchenOrderItemStatus);
router.put('/:id/items/:itemId/kitchen-status', requireAuth, requireKitchenRole, updateKitchenOrderItemStatus);
router.patch('/:id/items/:itemId/ready', requireAuth, requireKitchenRole, (req, res, next) => {
  if (!req.body?.status && !req.body?.orderStatus) {
    req.body = { ...(req.body || {}), status: 'READY' };
  }
  return updateKitchenOrderItemStatus(req, res, next);
});
router.put('/:id/items/:itemId/ready', requireAuth, requireKitchenRole, (req, res, next) => {
  if (!req.body?.status && !req.body?.orderStatus) {
    req.body = { ...(req.body || {}), status: 'READY' };
  }
  return updateKitchenOrderItemStatus(req, res, next);
});
// Graceful handler if legacy/stale client hits double-slash /items//kitchen-status (normalized to /items/kitchen-status)
router.patch('/:id/items/kitchen-status', requireAuth, requireKitchenRole, updateKitchenOrderItemStatus);
router.put('/:id/items/kitchen-status', requireAuth, requireKitchenRole, updateKitchenOrderItemStatus);

// Full order listing and full Admin transitions strictly locked to ADMIN only
router.get('/', requireAuth, requireAdminOnly, listOrders);
router.patch('/:id/status', requireAuth, requireAdminOnly, updateOrderStatus);
router.post('/:id/admin-received', requireAuth, requireAdminOnly, markOrderAdminReceived);
router.patch('/:id/items/:itemId/serve', requireAuth, requireAdminOnly, markOrderItemServedByAdmin);

// Public confirmation lookup for customer tracking (placed after specific routes like /kitchen)
router.get('/:id', getOrderById);

export default router;
