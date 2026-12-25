import { Router } from 'express';
import {
  changeOwnPassword,
  createAdminBillingAccount,
  createChefAccount,
  createWaiterAccount,
  deleteChefAccount,
  deleteWaiterAccount,
  getCurrentUser,
  getSetupStatus,
  initializeOwnerSetup,
  listAdminBillingAccounts,
  listChefAccounts,
  listWaiterAccounts,
  login,
  logout,
  updateAdminBillingAccount,
  updateChefAccount,
  updateSessionBillingDisplayName,
  updateWaiterAccount,
} from '../controllers/authController.js';
import { requireAdminOnly, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/setup-status', getSetupStatus);
router.post('/setup', initializeOwnerSetup);
router.post('/login', login);
router.post('/logout', logout);
router.get('/me', requireAuth, getCurrentUser);
router.patch('/password', requireAuth, changeOwnPassword);
router.put('/billing-display-name', requireAuth, requireAdminOnly, updateSessionBillingDisplayName);

// Strictly Admin-only Billing / Admin staff accounts
router.get('/staff', requireAuth, requireAdminOnly, listAdminBillingAccounts);
router.post('/staff', requireAuth, requireAdminOnly, createAdminBillingAccount);
router.patch('/staff/:id', requireAuth, requireAdminOnly, updateAdminBillingAccount);

// Strictly Admin-only Chef access management routes
router.get('/chefs', requireAuth, requireAdminOnly, listChefAccounts);
router.post('/chefs', requireAuth, requireAdminOnly, createChefAccount);
router.patch('/chefs/:id', requireAuth, requireAdminOnly, updateChefAccount);
router.delete('/chefs/:id', requireAuth, requireAdminOnly, deleteChefAccount);

// Strictly Admin-only Waiter access management routes
router.get('/waiters', requireAuth, requireAdminOnly, listWaiterAccounts);
router.post('/waiters', requireAuth, requireAdminOnly, createWaiterAccount);
router.patch('/waiters/:id', requireAuth, requireAdminOnly, updateWaiterAccount);
router.delete('/waiters/:id', requireAuth, requireAdminOnly, deleteWaiterAccount);

export default router;
