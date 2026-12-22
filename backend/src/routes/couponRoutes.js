import { Router } from 'express';
import {
  createCoupon,
  deleteCoupon,
  getOrdersForCoupon,
  listCoupons,
  updateCoupon,
  updateCouponStatus,
  validateCoupon,
} from '../controllers/couponController.js';
import { requireAuth, requireAdminOnly } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);

// Public / customer route to validate coupon against current cart items
router.post('/validate', validateCoupon);

// Owner Admin only routes (Chef receives 403)
router.get('/', requireAuth, requireAdminOnly, listCoupons);
router.post('/', requireAuth, requireAdminOnly, createCoupon);
router.put('/:id', requireAuth, requireAdminOnly, updateCoupon);
router.patch('/:id/status', requireAuth, requireAdminOnly, updateCouponStatus);
router.delete('/:id', requireAuth, requireAdminOnly, deleteCoupon);
router.get('/:id/orders', requireAuth, requireAdminOnly, getOrdersForCoupon);

export default router;
