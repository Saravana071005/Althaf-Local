import { Router } from 'express';
import {
  assignOrReleaseTableWaiter,
  closeTableSessionByAdmin,
  createAdminBillGroup,
  createTable,
  deleteTable,
  generateCustomerQrCodeForTable,
  generateWaiterQrCodeForTable,
  getReleasedPendingSessions,
  getTableById,
  getTableMonitoring,
  listAdminCustomerQrCodes,
  listAdminWaiterQrCodes,
  listTables,
  moveAdminTableSeat,
  payTableBillGroup,
  revokeCustomerQrCodeForTable,
  revokeWaiterQrCodeForTable,
  settleReleasedTableSession,
  updateCustomerQrCodeStatusForTable,
  updateTable,
  updateTableOccupancy,
  updateTableSeatCount,
  updateWaiterQrCodeStatusForTable,
} from '../controllers/tableController.js';
import { requireAdminOnly, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);

// Strictly protected Admin Table Monitoring, Waiter QR & Customer QR Management
router.get('/monitoring', requireAuth, requireAdminOnly, getTableMonitoring);
router.get('/sessions/released-pending', requireAuth, requireAdminOnly, getReleasedPendingSessions);
router.post('/sessions/:sessionId/settle', requireAuth, requireAdminOnly, settleReleasedTableSession);
router.get('/waiter-qr', requireAuth, requireAdminOnly, listAdminWaiterQrCodes);
router.post('/:id/waiter-qr/generate', requireAuth, requireAdminOnly, generateWaiterQrCodeForTable);
router.patch('/:id/waiter-qr/status', requireAuth, requireAdminOnly, updateWaiterQrCodeStatusForTable);
router.post('/:id/waiter-qr/revoke', requireAuth, requireAdminOnly, revokeWaiterQrCodeForTable);

router.get('/customer-qr', requireAuth, requireAdminOnly, listAdminCustomerQrCodes);
router.post('/:id/customer-qr/generate', requireAuth, requireAdminOnly, generateCustomerQrCodeForTable);
router.patch('/:id/customer-qr/status', requireAuth, requireAdminOnly, updateCustomerQrCodeStatusForTable);
router.post('/:id/customer-qr/revoke', requireAuth, requireAdminOnly, revokeCustomerQrCodeForTable);

router.post('/:id/assign-waiter', requireAuth, requireAdminOnly, assignOrReleaseTableWaiter);
router.patch('/:id/seat-count', requireAuth, requireAdminOnly, updateTableSeatCount);
router.post('/:id/bill-groups', requireAuth, requireAdminOnly, createAdminBillGroup);
router.post('/:id/bill-groups/move-seat', requireAuth, requireAdminOnly, moveAdminTableSeat);
router.post('/:id/bill-groups/:billGroupId/pay', requireAuth, requireAdminOnly, payTableBillGroup);
router.post('/:id/close-session', requireAuth, requireAdminOnly, closeTableSessionByAdmin);

// Protected Table CRUD (closed previous public PII leak on GET /api/tables)
router.get('/', requireAuth, requireAdminOnly, listTables);
router.post('/', requireAuth, requireAdminOnly, createTable);
router.get('/:id', requireAuth, requireAdminOnly, getTableById);
router.put('/:id', requireAuth, requireAdminOnly, updateTable);
router.delete('/:id', requireAuth, requireAdminOnly, deleteTable);
router.patch('/:id/occupancy', requireAuth, requireAdminOnly, updateTableOccupancy);

export default router;
