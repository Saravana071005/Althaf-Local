import { AsyncLocalStorage } from 'node:async_hooks';

const requestTimingStorage = new AsyncLocalStorage();

function getTimingStore() {
  return requestTimingStorage.getStore() || null;
}

export function recordDbTiming(durationMs) {
  const store = getTimingStore();
  if (!store || !Number.isFinite(durationMs)) return;
  store.dbMs += durationMs;
  store.dbOps += 1;
}

export function recordRedisTiming(durationMs, { hit = null } = {}) {
  const store = getTimingStore();
  if (!store || !Number.isFinite(durationMs)) return;
  store.redisMs += durationMs;
  store.redisOps += 1;
  if (hit === true) store.cacheHits += 1;
  if (hit === false) store.cacheMisses += 1;
}

export async function measureDbCall(fn) {
  const start = process.hrtime.bigint();
  try {
    return await fn();
  } finally {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    recordDbTiming(elapsedMs);
  }
}

export async function measureRedisCall(fn) {
  const start = process.hrtime.bigint();
  try {
    return await fn();
  } finally {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    recordRedisTiming(elapsedMs);
  }
}

export function getCurrentRequestTiming() {
  const store = getTimingStore();
  if (!store) return null;
  const totalMs = Number(process.hrtime.bigint() - store.startNs) / 1e6;
  return {
    totalMs: Number(totalMs.toFixed(2)),
    dbMs: Number(store.dbMs.toFixed(2)),
    dbOps: store.dbOps,
    redisMs: Number(store.redisMs.toFixed(2)),
    redisOps: store.redisOps,
    cacheHits: store.cacheHits,
    cacheMisses: store.cacheMisses,
  };
}

export function perfMiddleware(req, res, next) {
  const store = {
    startNs: process.hrtime.bigint(),
    dbMs: 0,
    dbOps: 0,
    redisMs: 0,
    redisOps: 0,
    cacheHits: 0,
    cacheMisses: 0,
  };

  requestTimingStorage.run(store, () => {
    let timingApplied = false;

    const applyTimingHeaders = () => {
      if (timingApplied || res.headersSent) return;
      timingApplied = true;
      const totalMs = Number(process.hrtime.bigint() - store.startNs) / 1e6;
      const appMs = Math.max(0, totalMs - store.dbMs - store.redisMs);
      const serverTiming = [
        `total;dur=${totalMs.toFixed(2)}`,
        `app;dur=${appMs.toFixed(2)}`,
        `db;dur=${store.dbMs.toFixed(2)}`,
        `redis;dur=${store.redisMs.toFixed(2)}`,
      ].join(', ');
      res.setHeader('Server-Timing', serverTiming);
      res.setHeader('X-Response-Time-Ms', totalMs.toFixed(2));
    };

    const origJson = res.json.bind(res);
    res.json = (body) => {
      applyTimingHeaders();
      return origJson(body);
    };

    const origSend = res.send.bind(res);
    res.send = (body) => {
      applyTimingHeaders();
      return origSend(body);
    };

    res.on('finish', () => {
      const totalMs = Number(process.hrtime.bigint() - store.startNs) / 1e6;
      const logLine = `[Perf] ${req.method} ${req.originalUrl} -> ${res.statusCode} | total=${totalMs.toFixed(1)}ms | app=${Math.max(0, totalMs - store.dbMs - store.redisMs).toFixed(1)}ms | db=${store.dbMs.toFixed(1)}ms(${store.dbOps}) | redis=${store.redisMs.toFixed(1)}ms(${store.redisOps},hit=${store.cacheHits}/miss=${store.cacheMisses})`;
      if (totalMs >= 500 || res.statusCode >= 500) {
        console.warn(logLine);
      } else if (process.env.PERF_DEBUG_LOG === 'true') {
        console.log(logLine);
      }
    });

    next();
  });
}
