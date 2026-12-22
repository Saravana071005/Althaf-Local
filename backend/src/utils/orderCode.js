import { Order } from '../models/Order.js';

export async function generateUniqueOrderCode(session = null) {
  // Prefer short 4-digit codes; widen to 5 and then 6 digits only when the shorter
  // space is crowded (codes are unique across all historical orders).
  for (const digits of [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]) {
    const min = 10 ** (digits - 1);
    const num = Math.floor(min + Math.random() * (9 * min));
    const code = `#${num}`;
    const existing = await Order.findOne({ orderCode: code })
      .select('_id')
      .session(session)
      .lean();
    if (!existing) return code;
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
