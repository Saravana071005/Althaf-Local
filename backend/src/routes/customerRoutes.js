import { Router } from 'express';
import {
  deleteCustomerRecord,
  exportAllCustomerHistories,
  getCustomerOrderHistory,
  listCustomers,
  updateCustomerDetails,
} from '../controllers/customerController.js';
import { requireAdminOnly, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

// Customer personal details & history strictly protected: ADMIN ONLY (401 unauth, 403 CHEF)
router.use(requireDatabase, requireAuth, requireAdminOnly);

router.get('/', listCustomers);
router.get('/export-history', exportAllCustomerHistories);
router.get('/:customerId/orders', getCustomerOrderHistory);
router.patch('/:customerId', updateCustomerDetails);
router.delete('/:customerId', deleteCustomerRecord);

export default router;
