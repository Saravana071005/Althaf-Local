export const DEFAULT_PUBLIC_AVAILABILITY_URL = 'https://althaf-website.vercel.app';
// Verified deployed Customer Dining Ordering Website (apps/ordering). Customer Dining QRs must open this site.
export const DEFAULT_PUBLIC_DINING_URL = 'https://altaf-food-court-ordering.vercel.app';

function normalizeUrlCandidate(rawUrl) {
  return String(rawUrl || '').trim().replace(/\/+$/, '');
}

export function isLocalOrPrivateHostname(rawHostname) {
  let host = String(rawHostname || '').trim().toLowerCase();
  if (!host) return true;

  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx >= 0) {
    host = host.slice(0, zoneIdx);
  }

  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  if (host === '::1' || host === '::' || /^fe[89ab][0-9a-f]:/i.test(host) || /^f[cd][0-9a-f]{2}:/i.test(host)) {
    return true;
  }

  if (host.startsWith('::ffff:')) {
    return isLocalOrPrivateHostname(host.slice(7));
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
    return false;
  }

  if (!host.includes('.')) {
    return true;
  }

  return false;
}

export function isLocalOrPrivateUrl(rawUrl) {
  const clean = normalizeUrlCandidate(rawUrl);
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    return isLocalOrPrivateHostname(parsed.hostname);
  } catch {
    return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
      clean
    );
  }
}

export function isValidPublicHttpUrl(rawUrl) {
  const clean = normalizeUrlCandidate(rawUrl);
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return !isLocalOrPrivateHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function pickFirstPublicHttpUrl(rawValue) {
  const parts = String(rawValue || '')
    .split(',')
    .map((entry) => normalizeUrlCandidate(entry))
    .filter(Boolean);

  for (const candidate of parts) {
    if (isValidPublicHttpUrl(candidate)) {
      return candidate;
    }
  }
  return '';
}
