import { Router } from 'express';
import {
  bulkManageProducts,
  createProduct,
  deleteProduct,
  getProductById,
  listProducts,
  updateProduct,
  updateProductAvailability,
  updateProductOffer,
} from '../controllers/productController.js';
import { requireAdminRole, requireAuth } from '../middleware/authMiddleware.js';
import { requireDatabase } from '../middleware/dbReadyMiddleware.js';
import { uploadSingleImage } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(requireDatabase);
router.get('/', listProducts);
router.post('/bulk', requireAuth, requireAdminRole, bulkManageProducts);
router.get('/:id', getProductById);
router.post('/', requireAuth, requireAdminRole, uploadSingleImage, createProduct);
router.put('/:id', requireAuth, requireAdminRole, uploadSingleImage, updateProduct);
router.patch('/:id/availability', requireAuth, requireAdminRole, updateProductAvailability);
router.put('/:id/offer', requireAuth, requireAdminRole, updateProductOffer);
router.delete('/:id', requireAuth, requireAdminRole, deleteProduct);

export default router;
