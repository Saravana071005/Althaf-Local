import Redis from 'ioredis';
import { createAdapter } from '@socket.io/redis-adapter';
import { env } from './env.js';
import { recordRedisTiming } from '../middleware/perfMiddleware.js';

const MAX_L1_ENTRIES = 600;
const INVALIDATE_CHANNEL = 'cache:invalidate';

const l1Cache = new Map();
const localLocks = new Map();

let redisClient = null;
let subClient = null;
let ioAdapterPub = null;
let ioAdapterSub = null;
let lastRedisError = null;
let lastStatusLog = '';
let initPromise = null;

export function redactRedisUrl(rawUrl = env.redisUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return null;
  try {
    const parsed = new URL(input);
    const portPart = parsed.port ? `:${parsed.port}` : '';
    const dbPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return `${parsed.protocol}//${parsed.hostname}${portPart}${dbPart}`;
  } catch {
    return '[configured-unparseable-url]';
  }
}

export function isRedisConfigured() {
  return Boolean(String(env.redisUrl || '').trim());
}

export function isRedisReady() {
  return Boolean(redisClient && redisClient.status === 'ready');
}

function logStatusOnce(statusMsg) {
  if (lastStatusLog === statusMsg) return;
  lastStatusLog = statusMsg;
  console.log(statusMsg);
}

function buildRedisOptions(extra = {}) {
  const isTls = /^rediss:\/\//i.test(String(env.redisUrl || ''));
  return {
    keyPrefix: env.redisPrefix || 'althaf:',
    lazyConnect: true,
    enableOfflineQueue: false,
    enableReadyCheck: true,
    maxRetriesPerRequest: 1,
    connectTimeout: env.redisConnectTimeoutMs || 2500,
    keepAlive: 15000,
    retryStrategy: (times) => {
      if (times > 8) return 15000;
      return Math.min(300 * Math.pow(2, times - 1), 15000);
    },
    ...(isTls ? { tls: { rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== 'false' } } : {}),
    ...extra,
  };
}

function pruneL1(now = Date.now()) {
  for (const [k, entry] of l1Cache.entries()) {
    if (!entry || entry.expiresAt <= now) {
      l1Cache.delete(k);
    }
  }
  while (l1Cache.size > MAX_L1_ENTRIES) {
    const oldestKey = l1Cache.keys().next().value;
    if (oldestKey === undefined) break;
    l1Cache.delete(oldestKey);
  }
}

function setL1(key, value, ttlMs) {
  if (ttlMs <= 0) return;
  const now = Date.now();
  pruneL1(now);
  l1Cache.set(key, {
    value,
    expiresAt: now + ttlMs,
  });
}

function getL1(key) {
  const entry = l1Cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    l1Cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function deleteL1Prefix(prefixOrKeys) {
  const list = Array.isArray(prefixOrKeys) ? prefixOrKeys : [prefixOrKeys];
  for (const pattern of list) {
    const str = String(pattern || '');
    if (!str) continue;
    if (str.endsWith('*')) {
      const prefix = str.slice(0, -1);
      for (const key of l1Cache.keys()) {
        if (key.startsWith(prefix)) {
          l1Cache.delete(key);
        }
      }
    } else {
      l1Cache.delete(str);
    }
  }
}

function attachSafeListeners(client, name) {
  client.on('ready', () => {
    lastRedisError = null;
    logStatusOnce(`[Redis] ${name} connected (${redactRedisUrl()}).`);
  });
  client.on('error', (err) => {
    const msg = String(err?.message || 'Redis connection error').slice(0, 180);
    lastRedisError = msg;
    logStatusOnce(`[Redis] ${name} fallback active (${msg}).`);
  });
  client.on('end', () => {
    logStatusOnce(`[Redis] ${name} connection closed; using L1/MongoDB fallback.`);
  });
}

function awaitWithTimeout(promise, ms) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function initRedis() {
  if (!isRedisConfigured()) {
    logStatusOnce('[Redis] REDIS_URL not set; running cleanly on MongoDB Atlas + in-process L1 cache fallback.');
    return false;
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      redisClient = new Redis(env.redisUrl, buildRedisOptions());
      attachSafeListeners(redisClient, 'primary');

      // Subscribe to cache invalidations from peer instances (never shares keyPrefix for pub/sub channel names clarity)
      subClient = new Redis(env.redisUrl, buildRedisOptions({ keyPrefix: '' }));
      attachSafeListeners(subClient, 'invalidator');

      await awaitWithTimeout(redisClient.connect(), env.redisConnectTimeoutMs || 2500);

      try {
        await awaitWithTimeout(subClient.connect(), env.redisConnectTimeoutMs || 2500);
        const channel = `${env.redisPrefix || 'althaf:'}${INVALIDATE_CHANNEL}`;
        await subClient.subscribe(channel);
        subClient.on('message', (_chan, message) => {
          try {
            const parsed = JSON.parse(message);
            if (Array.isArray(parsed?.keys)) {
              deleteL1Prefix(parsed.keys);
            }
          } catch {
            // ignore malformed pub/sub message
          }
        });
      } catch {
        // Primary cache still works even if pub/sub invalidator failed
      }

      return isRedisReady();
    } catch (err) {
      lastRedisError = String(err?.message || 'Redis init failed').slice(0, 180);
      logStatusOnce(`[Redis] Init error (${lastRedisError}); running with MongoDB + L1 fallback.`);
      return false;
    }
  })();

  return initPromise;
}

export async function createSocketIoRedisAdapter() {
  if (!isRedisConfigured()) return null;
  try {
    if (!isRedisReady()) {
      await initRedis();
    }
    if (!isRedisReady()) return null;

    ioAdapterPub = new Redis(env.redisUrl, buildRedisOptions({ keyPrefix: '' }));
    ioAdapterSub = ioAdapterPub.duplicate();
    attachSafeListeners(ioAdapterPub, 'socket-pub');
    attachSafeListeners(ioAdapterSub, 'socket-sub');

    await Promise.all([
      Promise.race([ioAdapterPub.connect(), new Promise((r) => setTimeout(r, 2500))]),
      Promise.race([ioAdapterSub.connect(), new Promise((r) => setTimeout(r, 2500))]),
    ]);

    if (ioAdapterPub.status === 'ready' && ioAdapterSub.status === 'ready') {
      console.log(`[SocketIO] Attached @socket.io/redis-adapter (${redactRedisUrl()}).`);
      return createAdapter(ioAdapterPub, ioAdapterSub, {
        key: `${env.redisPrefix || 'althaf:'}socket.io`,
      });
    }
  } catch (err) {
    lastRedisError = String(err?.message || 'Socket adapter error').slice(0, 180);
    console.warn(`[SocketIO] Redis adapter skipped (${lastRedisError}); using default memory adapter.`);
  }
  return null;
}

export async function cacheGetJson(key) {
  const start = process.hrtime.bigint();
  const l1Val = getL1(key);
  if (l1Val !== undefined) {
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6, { hit: true });
    return l1Val;
  }

  if (!isRedisReady()) {
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6, { hit: false });
    return null;
  }

  try {
    const raw = await redisClient.get(key);
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    if (!raw) {
      recordRedisTiming(elapsedMs, { hit: false });
      return null;
    }
    const parsed = JSON.parse(raw);
    const l1ReadMs =
      key.startsWith('user:auth:') || key.startsWith('catalog:') ? 15000 : 2500;
    setL1(key, parsed, l1ReadMs);
    recordRedisTiming(elapsedMs, { hit: true });
    return parsed;
  } catch (err) {
    lastRedisError = String(err?.message || 'Redis GET failed').slice(0, 180);
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6, { hit: false });
    return null;
  }
}

export async function cacheSetJson(key, value, ttlSeconds = 30, { l1TtlMs = null } = {}) {
  const start = process.hrtime.bigint();
  const maxL1WhenRedis =
    key.startsWith('user:auth:') || key.startsWith('catalog:') ? 15000 : 3000;
  const effectiveL1Ms = l1TtlMs != null
    ? l1TtlMs
    : isRedisReady()
      ? Math.min(ttlSeconds * 1000, maxL1WhenRedis)
      : ttlSeconds * 1000;
  setL1(key, value, effectiveL1Ms);

  if (!isRedisReady()) {
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6);
    return false;
  }

  try {
    const serialized = JSON.stringify(value);
    if (ttlSeconds > 0) {
      await redisClient.set(key, serialized, 'EX', Math.max(1, Math.round(ttlSeconds)));
    } else {
      await redisClient.set(key, serialized);
    }
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6);
    return true;
  } catch (err) {
    lastRedisError = String(err?.message || 'Redis SET failed').slice(0, 180);
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6);
    return false;
  }
}

export async function cacheInvalidate(...keysOrPatterns) {
  const flat = keysOrPatterns.flat().filter(Boolean);
  if (flat.length === 0) return;
  deleteL1Prefix(flat);

  if (!isRedisReady()) return;

  const start = process.hrtime.bigint();
  try {
    const pfx = env.redisPrefix || 'althaf:';
    const literalKeys = [];
    const patterns = [];
    for (const entry of flat) {
      const s = String(entry);
      if (s.endsWith('*')) patterns.push(s);
      else literalKeys.push(s);
    }

    const scannedKeys = await Promise.all(
      patterns.map(async (pat) => {
        const fullPrefix = `${pfx}${pat.slice(0, -1)}*`;
        let cursor = '0';
        let rounds = 0;
        const found = [];
        do {
          const [nextCursor, foundKeys] = await redisClient.scan(cursor, 'MATCH', fullPrefix, 'COUNT', 200);
          cursor = nextCursor;
          rounds += 1;
          for (const fk of foundKeys || []) {
            found.push(fk.startsWith(pfx) ? fk.slice(pfx.length) : fk);
          }
        } while (cursor !== '0' && rounds < 5);
        return found;
      })
    );

    const exactKeys = Array.from(new Set([...literalKeys, ...scannedKeys.flat()]));
    if (exactKeys.length > 0) {
      if (typeof redisClient.unlink === 'function') {
        await redisClient.unlink(...exactKeys);
      } else {
        await redisClient.del(...exactKeys);
      }
    }

    const channel = `${pfx}${INVALIDATE_CHANNEL}`;
    await redisClient.publish(channel, JSON.stringify({ keys: flat })).catch(() => {});
  } catch (err) {
    lastRedisError = String(err?.message || 'Redis DEL failed').slice(0, 180);
  } finally {
    recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6);
  }
}

export async function acquireIdempotencyLock(lockKey, ttlSeconds = 12) {
  const key = `lock:${String(lockKey || '').trim()}`;
  if (!key || key === 'lock:') return { acquired: true, token: '' };
  const token = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  if (isRedisReady()) {
    const start = process.hrtime.bigint();
    try {
      const result = await redisClient.set(key, token, 'EX', Math.max(1, ttlSeconds), 'NX');
      recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6);
      return { acquired: result === 'OK', token };
    } catch (err) {
      lastRedisError = String(err?.message || 'Redis lock error').slice(0, 180);
      recordRedisTiming(Number(process.hrtime.bigint() - start) / 1e6);
    }
  }

  const now = Date.now();
  for (const [k, exp] of localLocks.entries()) {
    if (exp <= now) localLocks.delete(k);
  }
  const existingExp = localLocks.get(key);
  if (existingExp && existingExp > now) {
    return { acquired: false, token: '' };
  }
  localLocks.set(key, now + Math.max(1, ttlSeconds) * 1000);
  return { acquired: true, token };
}

export async function releaseIdempotencyLock(lockKey) {
  const key = `lock:${String(lockKey || '').trim()}`;
  if (!key || key === 'lock:') return;
  localLocks.delete(key);
  if (!isRedisReady()) return;
  try {
    await redisClient.del(key);
  } catch {
    // TTL will clean up
  }
}

export async function getRedisHealth() {
  const configured = isRedisConfigured();
  if (!configured) {
    return {
      configured: false,
      connected: false,
      status: 'disabled',
      mode: 'mongodb-plus-l1-fallback',
      target: null,
      latencyMs: null,
      error: null,
      l1Entries: l1Cache.size,
    };
  }

  let latencyMs = null;
  if (isRedisReady()) {
    const start = process.hrtime.bigint();
    try {
      await redisClient.ping();
      latencyMs = Number((Number(process.hrtime.bigint() - start) / 1e6).toFixed(2));
    } catch (err) {
      lastRedisError = String(err?.message || 'Redis PING failed').slice(0, 180);
    }
  }

  return {
    configured: true,
    connected: isRedisReady(),
    status: redisClient?.status || 'uninitialized',
    mode: isRedisReady() ? 'redis-shared-cache' : 'degraded-l1-fallback',
    target: redactRedisUrl(),
    latencyMs,
    error: isRedisReady() ? null : lastRedisError,
    l1Entries: l1Cache.size,
  };
}

export async function closeRedis() {
  const clients = [redisClient, subClient, ioAdapterPub, ioAdapterSub].filter(Boolean);
  redisClient = null;
  subClient = null;
  ioAdapterPub = null;
  ioAdapterSub = null;
  initPromise = null;
  await Promise.allSettled(
    clients.map((client) =>
      Promise.race([
        client.quit().catch(() => client.disconnect()),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ])
    )
  );
}
