import { Router } from 'express';
import {
  getSystemStatus,
  runFreshBusinessReset,
  runMongoBackup,
  runMongoRestore,
} from '../controllers/systemController.js';
import { requireAdminOnly, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase, requireAuth, requireAdminOnly);
router.get('/status', getSystemStatus);
router.post('/backup', runMongoBackup);
router.post('/restore', runMongoRestore);
router.post('/fresh-reset', runFreshBusinessReset);

export default router;
