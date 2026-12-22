import { Router } from 'express';
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '../controllers/categoryController.js';
import { requireAdminRole, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/', listCategories);
router.post('/', requireAuth, requireAdminRole, createCategory);
router.put('/:id', requireAuth, requireAdminRole, updateCategory);
router.delete('/:id', requireAuth, requireAdminRole, deleteCategory);

export default router;
