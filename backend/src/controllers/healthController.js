import { ensureDatabaseReady, getDatabaseHealth } from '../config/db.js';
import { env, isCloudinaryConfigured, isJwtSecretConfigured } from '../config/env.js';
import { seedInitialDatabase } from '../services/seedService.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function getHealth(req, res) {
  try {
    await ensureDatabaseReady(seedInitialDatabase);
  } catch (error) {
    console.error('[Health] MongoDB Atlas check failed:', error.message);
  }

  const db = getDatabaseHealth();
  const strict =
    req.query?.strict === '1' ||
    req.query?.strict === 'true' ||
    req.baseUrl === '/healthz';

  const statusCode = strict && !db.connected ? 503 : 200;

  return sendSuccess(
    res,
    {
      service: 'altaf-food-court-backend',
      status: db.connected ? 'healthy' : 'degraded',
      runtime: env.desktopMode
        ? 'electron-desktop'
        : env.isRender
          ? 'render-cloud'
          : process.env.VERCEL
            ? 'vercel-serverless'
            : 'node-server',
      realtimeMode: process.env.VERCEL ? 'http-polling' : 'socket.io',
      primaryDatabase: 'mongodb-atlas',
      dbConnected: db.connected,
      dbState: db.state,
      dbConfigured: db.configured,
      dbHost: db.host,
      dbName: db.database,
      dbPoolMaxSize: db.poolMaxSize,
      dbTransactionsSupported: db.transactionsSupported,
      dbErrorCategory: db.errorCategory,
      dbError: db.error,
      envDiagnostics: db.envDiagnostics,
      cloudinaryConfigured: isCloudinaryConfigured(),
      jwtConfigured: isJwtSecretConfigured(),
      corsConfiguredOrigins: env.allowedOrigins.length,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      serverNow: new Date().toISOString(),
    },
    db.connected
      ? 'Backend & MongoDB Atlas database healthy.'
      : db.error || 'Backend running; MongoDB Atlas database not connected.',
    statusCode
  );
}
