import { Router } from 'express';
import {
  createTakeawayBill,
  getTakeawayBillById,
  listTakeawayBills,
  logTakeawayBillPrint,
  markTakeawayBillPaid,
} from '../controllers/takeawayController.js';
import { requireAdminOnly, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth, requireAdminOnly);

router.get('/', listTakeawayBills);
router.post('/', createTakeawayBill);
router.get('/:id', getTakeawayBillById);
router.patch('/:id/pay', markTakeawayBillPaid);
router.post('/:id/print-log', logTakeawayBillPrint);

export default router;
