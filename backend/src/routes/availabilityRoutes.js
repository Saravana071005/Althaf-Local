import { Router } from 'express';
import { getPublicAvailability } from '../controllers/availabilityController.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/', getPublicAvailability);

export default router;
