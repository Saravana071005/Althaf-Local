import { AsyncLocalStorage } from 'node:async_hooks';

const requestTimingStorage = new AsyncLocalStorage();
const MAX_ROUTE_SAMPLES = 120;
const routeTelemetry = new Map();

function normalizeMetricRoute(req) {
  const pathPart = String(req.originalUrl || req.url || '/').split('?')[0];
  return `${req.method} ${pathPart.replace(/[0-9a-f]{24}/gi, ':id')}`;
}

function recordRouteSample(routeKey, totalMs, dbMs, redisMs) {
  let list = routeTelemetry.get(routeKey);
  if (!list) {
    if (routeTelemetry.size > 120) {
      const oldest = routeTelemetry.keys().next().value;
      if (oldest) routeTelemetry.delete(oldest);
    }
    list = [];
    routeTelemetry.set(routeKey, list);
  }
  list.push({ totalMs, dbMs, redisMs });
  if (list.length > MAX_ROUTE_SAMPLES) {
    list.shift();
  }
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function getPerfSnapshot() {
  const routes = {};
  for (const [key, samples] of routeTelemetry.entries()) {
    const totals = samples.map((s) => s.totalMs).sort((a, b) => a - b);
    const dbs = samples.map((s) => s.dbMs).sort((a, b) => a - b);
    const redises = samples.map((s) => s.redisMs).sort((a, b) => a - b);
    routes[key] = {
      n: samples.length,
      totalMs: { p50: pct(totals, 50), p95: pct(totals, 95), p99: pct(totals, 99), max: pct(totals, 100) },
      dbMs: { p50: pct(dbs, 50), p95: pct(dbs, 95) },
      redisMs: { p50: pct(redises, 50), p95: pct(redises, 95) },
    };
  }
  return routes;
}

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
      recordRouteSample(normalizeMetricRoute(req), totalMs, store.dbMs, store.redisMs);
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
