import { Order } from '../models/Order.js';

export async function generateUniqueOrderCode(session = null) {
  // Batch 6 candidate codes in 1 query instead of up to 30 sequential round-trips
  for (const digits of [4, 5, 6]) {
    const min = 10 ** (digits - 1);
    const candidates = Array.from(
      new Set(Array.from({ length: 6 }, () => `#${Math.floor(min + Math.random() * (9 * min))}`))
    );
    let q = Order.find({ orderCode: { $in: candidates } }).select('orderCode');
    if (session) q = q.session(session);
    const used = await q.lean();
    const usedSet = new Set(used.map((d) => d.orderCode));
    const free = candidates.find((c) => !usedSet.has(c));
    if (free) return free;
  }
  return `#${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 90)}`;
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
