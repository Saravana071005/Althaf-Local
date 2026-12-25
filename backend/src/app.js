import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { env, isOriginAllowed } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';
import { perfMiddleware } from './middleware/perfMiddleware.js';
import authRoutes from './routes/authRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import productRoutes from './routes/productRoutes.js';
import availabilityRoutes from './routes/availabilityRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import tableRoutes from './routes/tableRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import takeawayRoutes from './routes/takeawayRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import couponRoutes from './routes/couponRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import systemRoutes from './routes/systemRoutes.js';
import healthRoutes from './routes/healthRoutes.js';
import waiterRoutes from './routes/waiterRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createExpressApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) return callback(null, true);
        const err = new Error(`Origin ${origin} not permitted by CORS.`);
        err.statusCode = 403;
        return callback(err);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Althaf-Desktop-Client', 'X-Requested-With'],
      optionsSuccessStatus: 204,
    })
  );

  app.use(compression({ threshold: 512 }));
  app.use(perfMiddleware);
  app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Serve starter dish imagery cleanly to all apps
  app.use('/assets/food', express.static(path.resolve(__dirname, '../public/seed-food')));

  // Serve local offline uploaded images cleanly (writable directory in local/desktop mode only)
  if (!process.env.VERCEL) {
    fs.mkdirSync(env.localUploadsDir, { recursive: true });
    app.use('/uploads', express.static(env.localUploadsDir));
  }

  app.use('/api/health', healthRoutes);
  app.use('/healthz', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/availability', availabilityRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/tables', tableRoutes);
  app.use('/api/waiter', waiterRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/takeaway-bills', takeawayRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/coupons', couponRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/system', systemRoutes);

  // When packaged inside the Electron Admin Desktop app, serve Admin SPA directly on localhost
  const desktopAdminDist = (process.env.ALTAF_ADMIN_DIST_DIR || '').trim();
  if (desktopAdminDist && fs.existsSync(desktopAdminDist)) {
    app.use(express.static(desktopAdminDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        return next();
      }
      return res.sendFile(path.join(desktopAdminDist, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res.json({
        ok: true,
        service: 'ALTAF FOOD COURT Shared MongoDB Atlas Backend API',
        health: '/api/health',
      });
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createExpressApp();
export default app;
