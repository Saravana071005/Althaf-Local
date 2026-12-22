import { sendError } from '../utils/apiResponse.js';

/**
 * Lightweight in-memory sliding-window rate limiter with zero external dependencies.
 * Used to protect QR validation & public notice endpoints against brute-force or replay probing.
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 30,
  keyPrefix = 'rl',
  keyGenerator = (req) => `${req.ip || 'unknown'}:${req.user?.id || 'anon'}`,
  message = 'Too many requests. Please wait a moment before trying again.',
} = {}) {
  const hitsByKey = new Map();
  let lastPrune = Date.now();

  return function rateLimiterMiddleware(req, res, next) {
    const now = Date.now();
    if (now - lastPrune > windowMs) {
      for (const [k, entry] of hitsByKey.entries()) {
        if (entry.resetAt <= now) hitsByKey.delete(k);
      }
      lastPrune = now;
    }

    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const existing = hitsByKey.get(key);
    if (!existing || existing.resetAt <= now) {
      hitsByKey.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    existing.count += 1;
    if (existing.count > max) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return sendError(res, message, 429);
    }

    return next();
  };
}
