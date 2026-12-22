import { Router } from 'express';
import {
  assignOrReleaseTableWaiter,
  generateCustomerQrCodeForTable,
  generateWaiterQrCodeForTable,
  getTableById,
  getTableMonitoring,
  listAdminCustomerQrCodes,
  listAdminWaiterQrCodes,
  listTables,
  revokeCustomerQrCodeForTable,
  revokeWaiterQrCodeForTable,
  updateCustomerQrCodeStatusForTable,
  updateTableOccupancy,
  updateWaiterQrCodeStatusForTable,
} from '../controllers/tableController.js';
import { requireAdminOnly, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);

// Strictly protected Admin Table Monitoring, Waiter QR & Customer QR Management
router.get('/monitoring', requireAuth, requireAdminOnly, getTableMonitoring);
router.get('/waiter-qr', requireAuth, requireAdminOnly, listAdminWaiterQrCodes);
router.post('/:id/waiter-qr/generate', requireAuth, requireAdminOnly, generateWaiterQrCodeForTable);
router.patch('/:id/waiter-qr/status', requireAuth, requireAdminOnly, updateWaiterQrCodeStatusForTable);
router.post('/:id/waiter-qr/revoke', requireAuth, requireAdminOnly, revokeWaiterQrCodeForTable);

router.get('/customer-qr', requireAuth, requireAdminOnly, listAdminCustomerQrCodes);
router.post('/:id/customer-qr/generate', requireAuth, requireAdminOnly, generateCustomerQrCodeForTable);
router.patch('/:id/customer-qr/status', requireAuth, requireAdminOnly, updateCustomerQrCodeStatusForTable);
router.post('/:id/customer-qr/revoke', requireAuth, requireAdminOnly, revokeCustomerQrCodeForTable);

router.post('/:id/assign-waiter', requireAuth, requireAdminOnly, assignOrReleaseTableWaiter);

// Protected Table CRUD (closed previous public PII leak on GET /api/tables)
router.get('/', requireAuth, requireAdminOnly, listTables);
router.get('/:id', requireAuth, requireAdminOnly, getTableById);
router.patch('/:id/occupancy', requireAuth, requireAdminOnly, updateTableOccupancy);

export default router;
