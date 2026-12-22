import { ensureDatabaseReady, getDatabaseHealth } from '../config/db.js';
import { seedInitialDatabase } from '../services/seedService.js';
import { sendError } from '../utils/apiResponse.js';

export async function requireDatabase(req, res, next) {
  try {
    await ensureDatabaseReady(seedInitialDatabase);
  } catch (error) {
    console.error('[MongoMiddleware] Connection check error:', error.message);
  }

  const health = getDatabaseHealth();
  if (!health.connected) {
    return sendError(
      res,
      health.error ||
        'MongoDB Atlas database is not connected. Verify MONGODB_URI in backend/.env or Desktop Settings.',
      503,
      health
    );
  }
  return next();
}
