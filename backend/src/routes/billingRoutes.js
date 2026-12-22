import { Router } from 'express';
import { getBilling, markOrderPaymentPaid } from '../controllers/billingController.js';
import { requireAdminRole, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/', requireAuth, requireAdminRole, getBilling);
router.patch('/:orderId/payment', requireAuth, requireAdminRole, markOrderPaymentPaid);

export default router;
