import { Router } from 'express';
import {
  acknowledgeNotification,
  listNotifications,
} from '../controllers/notificationController.js';
import { requireAuth, requireWaiterRole } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);
router.use(requireWaiterRole);

router.get('/', listNotifications);
router.patch('/:id/acknowledge', acknowledgeNotification);

export default router;
