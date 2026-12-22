import { Router } from 'express';
import { getSettings, updateSettings } from '../controllers/settingsController.js';
import { requireAdminRole, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/', getSettings);
router.put('/', requireAuth, requireAdminRole, uploadSingleImage, updateSettings);

export default router;
