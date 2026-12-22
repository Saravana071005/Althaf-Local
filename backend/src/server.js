import http from 'node:http';
import { pathToFileURL } from 'node:url';
import app from './app.js';
import { closeDatabase, ensureDatabaseReady } from './config/db.js';
import { env } from './config/env.js';
import { closeRedis, initRedis } from './config/redis.js';
import { seedInitialDatabase } from './services/seedService.js';
import { initOrderChangeStream, stopOrderChangeStream } from './services/orderWatcherService.js';
import {
  attachSocketRedisAdapter,
  closeSocketServer,
  initSocketServer,
} from './services/socketService.js';

export async function startBackendServer({ port = env.port, host = env.host } = {}) {
  const server = http.createServer(app);
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  initSocketServer(server);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  console.log(`[Server] ALTAF FOOD COURT API running on http://${host}:${actualPort}`);

  // Initialize Redis cache + Socket.IO Redis adapter in background without delaying HTTP readiness
  initRedis()
    .then(() => attachSocketRedisAdapter())
    .catch((err) => {
      console.warn('[Redis] Startup fallback notice:', err.message);
    });

  ensureDatabaseReady(seedInitialDatabase)
    .then((connected) => {
      if (connected) {
        initOrderChangeStream();
        console.log('[Seed] MongoDB Atlas connection & seed verification complete.');
      }
    })
    .catch((err) => {
      console.error('[Bootstrap] MongoDB Atlas startup warning:', err.message);
    });

  async function shutdown() {
    await stopOrderChangeStream();
    await closeSocketServer();
    await closeRedis();
    await new Promise((resolve) => server.close(() => resolve()));
    await closeDatabase();
  }

  return { server, port: actualPort, host, shutdown };
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry && !process.env.VERCEL) {
  let instance = null;
  startBackendServer().then((inst) => {
    instance = inst;
  });

  const handleSignal = async () => {
    if (instance) {
      await instance.shutdown();
    }
    process.exit(0);
  };
  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);
}

export default app;
