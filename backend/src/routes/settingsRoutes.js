import { Router } from 'express';
import {
  getSettings,
  getTableReleasePasswordStatus,
  updateSettings,
  updateTableReleasePassword,
} from '../controllers/settingsController.js';
import { requireAdminOnly, requireAdminRole, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/', getSettings);
router.put('/', requireAuth, requireAdminRole, uploadSingleImage, updateSettings);
router.get(
  '/table-release-password/status',
  requireAuth,
  requireAdminOnly,
  getTableReleasePasswordStatus
);
router.put(
  '/table-release-password',
  requireAuth,
  requireAdminOnly,
  updateTableReleasePassword
);

export default router;
