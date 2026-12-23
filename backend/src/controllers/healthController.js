import { ensureDatabaseReady, getDatabaseHealth } from '../config/db.js';
import { env, isCloudinaryConfigured, isJwtSecretConfigured } from '../config/env.js';
import { getRedisHealth } from '../config/redis.js';
import { getPerfSnapshot } from '../middleware/perfMiddleware.js';
import { Setting } from '../models/Setting.js';
import { seedInitialDatabase } from '../services/seedService.js';

export async function getHealth(req, res) {
  try {
    await ensureDatabaseReady(seedInitialDatabase);
  } catch (error) {
    console.error('[Health] MongoDB Atlas check failed:', error.message);
  }

  const db = getDatabaseHealth();
  const [redis, settingSummary] = await Promise.all([
    getRedisHealth(),
    db.connected
      ? Setting.findOne({ key: 'restaurant' })
          .select('disableSampleSeed lastFreshResetAt')
          .lean()
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  const statusCode = db.connected ? 200 : 503;

  return res.status(statusCode).json({
    ok: db.connected,
    message: db.connected
      ? 'Backend & MongoDB Atlas database healthy.'
      : db.error || 'Backend running; MongoDB Atlas database not connected.',
    data: {
      service: 'altaf-food-court-backend',
      serverStatus: 'running',
      gitCommit: process.env.RENDER_GIT_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || '',
      disableSampleSeed: Boolean(settingSummary?.disableSampleSeed),
      lastFreshResetAt: settingSummary?.lastFreshResetAt || null,
      status: db.connected ? 'healthy' : 'disconnected',
      runtime: env.desktopMode
        ? 'electron-desktop'
        : env.isRender
          ? 'render-cloud'
          : process.env.VERCEL
            ? 'vercel-serverless'
            : 'node-server',
      realtimeMode: process.env.VERCEL
        ? 'http-polling'
        : redis.connected
          ? 'socket.io+redis'
          : 'socket.io',
      primaryDatabase: 'mongodb-atlas',
      dbConnected: db.connected,
      dbStatus: db.connected ? 'connected' : db.errorCategory || db.state || 'disconnected',
      dbState: db.state,
      dbConfigured: db.configured,
      dbHost: db.host,
      dbName: db.database,
      dbPoolMaxSize: db.poolMaxSize,
      dbTransactionsSupported: db.transactionsSupported,
      dbErrorCategory: db.errorCategory,
      dbError: db.error,
      redisConfigured: redis.configured,
      redisConnected: redis.connected,
      redisStatus: redis.status,
      redisMode: redis.mode,
      redisTarget: redis.target,
      redisLatencyMs: redis.latencyMs,
      redisError: redis.error,
      cacheL1Entries: redis.l1Entries,
      envDiagnostics: db.envDiagnostics,
      cloudinaryConfigured: isCloudinaryConfigured(),
      jwtConfigured: isJwtSecretConfigured(),
      corsConfiguredOrigins: env.allowedOrigins.length,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      serverNow: new Date().toISOString(),
      ...(String(req.query?.metrics || '') === '1' ? { perf: getPerfSnapshot() } : {}),
    },
  });
}
