import { io } from 'socket.io-client';

const isServingFromBackendPort =
  typeof window !== 'undefined' &&
  /^(127\.0\.0\.1|localhost)$/i.test(window.location.hostname) &&
  Boolean(window.location.port) &&
  !['5173', '5174', '5175', '4173', '4174', '4175'].includes(window.location.port);

export const IS_DEV = import.meta.env.DEV;
export const IS_PRODUCTION = import.meta.env.PROD;
export const IS_DESKTOP_SHELL =
  isServingFromBackendPort ||
  (typeof window !== 'undefined' && Boolean(window.__ALTAF_DESKTOP__?.isDesktop));

function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

export function isLocalOrPrivateUrl(rawUrl) {
  const url = normalizeBaseUrl(rawUrl);
  if (!url) return false;
  try {
    const parsed = new URL(url);
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) {
      host = host.slice(1, -1);
    }
    if (
      host === 'localhost' ||
      host === 'localhost.localdomain' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      host === '::' ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host)
    ) {
      return true;
    }
    const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const [a, b] = ipv4Match.slice(1).map(Number);
      return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      );
    }
    return !host.includes('.');
  } catch {
    return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)(:\d+)?(\/|$)/i.test(
      url
    );
  }
}

export function isLocalhostUrl(rawUrl) {
  return isLocalOrPrivateUrl(rawUrl);
}

export function isValidHttpUrl(rawUrl) {
  const url = normalizeBaseUrl(rawUrl);
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function canRenderQrUrl(rawUrl, { requirePublic = false } = {}) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (/^upi:\/\/pay\?/i.test(clean)) return true;
  if (!isValidHttpUrl(clean)) return false;
  if ((requirePublic || (IS_PRODUCTION && !IS_DESKTOP_SHELL)) && isLocalOrPrivateUrl(clean)) {
    return false;
  }
  return true;
}

export const DEFAULT_AVAILABILITY_APP_URL = 'https://althaf-website.vercel.app';
// Verified deployed Customer Dining Ordering Website (apps/ordering). Customer Dining QRs must open this site.
export const DEFAULT_DINING_APP_URL = 'https://altaf-food-court-ordering.vercel.app';
export const ENV_ORDERING_APP_URL = normalizeBaseUrl(import.meta.env.VITE_ORDERING_APP_URL);
export const ENV_WAITER_APP_URL = normalizeBaseUrl(import.meta.env.VITE_WAITER_APP_URL);
export const ENV_AVAILABILITY_APP_URL = normalizeBaseUrl(import.meta.env.VITE_AVAILABILITY_APP_URL);

const CUSTOM_API_STORAGE_KEY = 'altaf_admin_custom_api_url';

export const DEFAULT_RENDER_API_URL = 'https://althaf-local-backend.onrender.com';

function clearLegacyCustomApiUrl() {
  try {
    window.localStorage.removeItem(CUSTOM_API_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

if (typeof window !== 'undefined') {
  clearLegacyCustomApiUrl();
}

export function getApiBaseUrl() {
  const desktopApi =
    typeof window !== 'undefined' &&
    window.__ALTAF_DESKTOP__?.mode === 'remote' &&
    isValidHttpUrl(window.__ALTAF_DESKTOP__?.apiBaseUrl)
      ? normalizeBaseUrl(window.__ALTAF_DESKTOP__.apiBaseUrl)
      : '';
  const envApi = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);

  return (desktopApi || envApi || DEFAULT_RENDER_API_URL).replace(/\/+$/, '');
}

export let API_BASE_URL = getApiBaseUrl();

export async function setCustomApiBaseUrl(nextUrl) {
  const clean = normalizeBaseUrl(nextUrl);
  if (clean && !isValidHttpUrl(clean)) {
    throw new Error('Backend URL must start with https:// or http://');
  }
  try {
    if (clean) {
      window.localStorage.setItem(CUSTOM_API_STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(CUSTOM_API_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }

  if (typeof window !== 'undefined' && window.__ALTAF_DESKTOP__?.setBackendConfig) {
    await window.__ALTAF_DESKTOP__
      .setBackendConfig({
        remoteApiUrl: clean,
        mode: clean ? 'remote' : 'local',
      })
      .catch(() => {});
  }

  API_BASE_URL = getApiBaseUrl();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('altaf:api-url-changed', { detail: { url: API_BASE_URL } }));
  }
  return API_BASE_URL;
}

export async function checkBackendHealth(targetUrl = getApiBaseUrl()) {
  const clean = normalizeBaseUrl(targetUrl);
  if (!isValidHttpUrl(clean)) {
    throw new Error('Enter a valid https:// or http:// server URL.');
  }
  const res = await fetch(`${clean}/api/health`);
  const payload = await res.json().catch(() => ({ ok: false }));
  if (!res.ok || payload.ok === false) {
    throw new Error(payload.message || `Health check returned HTTP ${res.status}`);
  }
  return payload.data;
}

export const ORDERING_APP_URL =
  ENV_ORDERING_APP_URL || (IS_DEV || IS_DESKTOP_SHELL ? 'http://localhost:5173' : '');

export const WAITER_APP_URL =
  ENV_WAITER_APP_URL || (IS_DEV || IS_DESKTOP_SHELL ? 'http://localhost:5176' : '');

export const AVAILABILITY_APP_URL =
  ENV_AVAILABILITY_APP_URL && isValidHttpUrl(ENV_AVAILABILITY_APP_URL) && !isLocalOrPrivateUrl(ENV_AVAILABILITY_APP_URL)
    ? ENV_AVAILABILITY_APP_URL
    : DEFAULT_AVAILABILITY_APP_URL;

export function resolveAvailabilityBaseUrl(settings) {
  const envPublic =
    ENV_AVAILABILITY_APP_URL && isValidHttpUrl(ENV_AVAILABILITY_APP_URL) && !isLocalOrPrivateUrl(ENV_AVAILABILITY_APP_URL)
      ? ENV_AVAILABILITY_APP_URL
      : '';
  const dbRaw = normalizeBaseUrl(settings?.availabilityAppUrl);
  const dbPublic =
    dbRaw && isValidHttpUrl(dbRaw) && !isLocalOrPrivateUrl(dbRaw) ? dbRaw : '';
  const ignoredLocalUrl =
    (ENV_AVAILABILITY_APP_URL && isLocalOrPrivateUrl(ENV_AVAILABILITY_APP_URL) && ENV_AVAILABILITY_APP_URL) ||
    (dbRaw && isLocalOrPrivateUrl(dbRaw) && dbRaw) ||
    '';

  const baseAvailabilityUrl = (envPublic || dbPublic || DEFAULT_AVAILABILITY_APP_URL).replace(/\/+$/, '');
  const source = envPublic ? 'env' : dbPublic ? 'settings' : 'default';

  return {
    baseAvailabilityUrl,
    isValid: true,
    isLocalhost: false,
    ignoredLocalUrl,
    source,
    errorMessage: '',
  };
}

/**
 * Resolves the public Customer Dining Ordering Website URL used by Customer Dining Table QRs.
 * Order: VITE_ORDERING_APP_URL -> saved Settings.orderingAppUrl -> verified production default.
 * localhost / private IPs and the Availability Website are never used, in any build (web, dev or Desktop EXE).
 */
export function resolveCustomerDiningBaseUrl(settings) {
  const availabilityHost = (() => {
    try {
      return new URL(AVAILABILITY_APP_URL).host.toLowerCase();
    } catch {
      return '';
    }
  })();
  const isPublicDining = (url) => {
    if (!url || !isValidHttpUrl(url) || isLocalOrPrivateUrl(url)) return false;
    try {
      return new URL(url).host.toLowerCase() !== availabilityHost;
    } catch {
      return false;
    }
  };
  const envRaw = ENV_ORDERING_APP_URL;
  const dbRaw = normalizeBaseUrl(settings?.orderingAppUrl);
  const envPublic = isPublicDining(envRaw) ? envRaw : '';
  const dbPublic = isPublicDining(dbRaw) ? dbRaw : '';
  const ignoredUrl = (!envPublic && envRaw) || (!dbPublic && dbRaw) || '';

  return {
    baseDiningUrl: (envPublic || dbPublic || DEFAULT_DINING_APP_URL).replace(/\/+$/, ''),
    isValid: true,
    isLocalhost: false,
    ignoredUrl,
    source: envPublic ? 'env' : dbPublic ? 'settings' : 'default',
    errorMessage: '',
  };
}

export function buildTableDiningUrl(baseDiningUrl, tableNumber, rawToken = '') {
  const cleanBase = normalizeBaseUrl(baseDiningUrl);
  const parsedTable = Number(tableNumber);
  if (!cleanBase || isLocalOrPrivateUrl(cleanBase) || !isValidHttpUrl(cleanBase) || !Number.isInteger(parsedTable) || parsedTable < 1) {
    return '';
  }
  const url = new URL(`${cleanBase}/order`);
  url.searchParams.set('table', String(parsedTable));
  if (rawToken) {
    url.searchParams.set('ct', String(rawToken));
  }
  return url.toString();
}

export function resolveWaiterBaseUrl(settings) {
  const envUrl = normalizeBaseUrl(import.meta.env.VITE_WAITER_APP_URL);
  const dbUrl = normalizeBaseUrl(settings?.waiterAppUrl);
  const fallbackUrl = IS_DEV || IS_DESKTOP_SHELL ? 'http://localhost:5176' : '';
  const resolved = (envUrl || dbUrl || fallbackUrl).replace(/\/+$/, '');
  const source = envUrl ? 'env' : dbUrl ? 'settings' : resolved ? 'dev-fallback' : 'missing';

  if (IS_PRODUCTION && !IS_DESKTOP_SHELL) {
    if (!resolved) {
      return {
        baseWaiterUrl: '',
        isValid: false,
        isLocalhost: false,
        source: 'missing',
        errorMessage:
          'Production Waiter Portal URL is missing. Set VITE_WAITER_APP_URL or configure it in Admin Settings.',
      };
    }
    if (!isValidHttpUrl(resolved) || isLocalhostUrl(resolved)) {
      return {
        baseWaiterUrl: '',
        isValid: false,
        isLocalhost: isLocalhostUrl(resolved),
        source,
        errorMessage: `Waiter Portal URL "${resolved}" cannot use localhost in live web production. Configure your deployed https:// Waiter URL.`,
      };
    }
    return {
      baseWaiterUrl: resolved,
      isValid: true,
      isLocalhost: false,
      source,
      errorMessage: '',
    };
  }

  const finalUrl = isValidHttpUrl(resolved) ? resolved : 'http://localhost:5176';
  return {
    baseWaiterUrl: finalUrl,
    isValid: true,
    isLocalhost: isLocalhostUrl(finalUrl),
    source: envUrl ? 'env' : dbUrl ? 'settings' : 'dev-fallback',
    errorMessage: '',
  };
}

/**
 * Resolves the authoritative Ordering Website base URL for Table QR generation.
 * In web production, localhost URLs are blocked; in Desktop Shell or local dev, localhost/LAN URLs are supported.
 */
export function resolveOrderingBaseUrl(settings) {
  const envUrl = normalizeBaseUrl(import.meta.env.VITE_ORDERING_APP_URL);
  const dbUrl = normalizeBaseUrl(settings?.orderingAppUrl);
  const baseOrderUrl = (
    envUrl ||
    dbUrl ||
    (IS_DEV || IS_DESKTOP_SHELL ? 'http://localhost:5173' : '')
  ).replace(/\/+$/, '');

  if (IS_PRODUCTION && !IS_DESKTOP_SHELL) {
    if (!baseOrderUrl) {
      return {
        baseOrderUrl: '',
        isValid: false,
        isLocalhost: false,
        source: 'missing',
        errorMessage:
          'Production Ordering Website URL is missing. Set VITE_ORDERING_APP_URL (for example https://your-ordering-domain.vercel.app) in your Admin deployment environment variables and redeploy.',
      };
    }

    if (!isValidHttpUrl(baseOrderUrl)) {
      return {
        baseOrderUrl: '',
        isValid: false,
        isLocalhost: false,
        source: envUrl ? 'env' : 'settings',
        errorMessage: `Ordering Website URL "${baseOrderUrl}" is invalid. Configure VITE_ORDERING_APP_URL with a valid https:// URL and redeploy.`,
      };
    }

    if (isLocalhostUrl(baseOrderUrl)) {
      return {
        baseOrderUrl: '',
        isValid: false,
        isLocalhost: true,
        source: envUrl ? 'env' : 'settings',
        errorMessage: envUrl
          ? `VITE_ORDERING_APP_URL cannot point to localhost ("${baseOrderUrl}") in production. Set it to your deployed https:// Ordering Website URL and redeploy.`
          : `VITE_ORDERING_APP_URL is not configured in production, and the stored setting points to "${baseOrderUrl}". Set VITE_ORDERING_APP_URL to your deployed https:// Ordering Website URL and redeploy.`,
      };
    }

    return {
      baseOrderUrl,
      isValid: true,
      isLocalhost: false,
      source: envUrl ? 'env' : 'settings',
      errorMessage: '',
    };
  }

  const resolvedDevUrl = isValidHttpUrl(baseOrderUrl) ? baseOrderUrl : 'http://localhost:5173';
  return {
    baseOrderUrl: resolvedDevUrl,
    isValid: true,
    isLocalhost: isLocalhostUrl(resolvedDevUrl),
    source: envUrl ? 'env' : dbUrl ? 'settings' : 'dev-fallback',
    errorMessage: '',
  };
}

export function buildTableAvailabilityUrl(baseAvailabilityUrl, tableNumber, rawToken = '') {
  const cleanBase = normalizeBaseUrl(baseAvailabilityUrl);
  const parsedTable = Number(tableNumber);
  if (!cleanBase || isLocalOrPrivateUrl(cleanBase) || !isValidHttpUrl(cleanBase) || !Number.isInteger(parsedTable) || parsedTable < 1) {
    return '';
  }
  const url = new URL(`${cleanBase}/`);
  url.searchParams.set('table', String(parsedTable));
  if (rawToken) {
    url.searchParams.set('ct', String(rawToken));
  }
  url.hash = 'availability';
  return url.toString();
}

export function buildTableOrderUrl(baseOrderUrl, tableNumber) {
  const cleanBase = normalizeBaseUrl(baseOrderUrl);
  const parsedTable = Number(tableNumber);
  if (!cleanBase || !Number.isInteger(parsedTable) || parsedTable < 1) {
    return '';
  }
  return `${cleanBase}/order?table=${parsedTable}`;
}

const TOKEN_STORAGE_KEY = 'altaf_admin_jwt_token';

export function getAuthToken() {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest(path, options = {}) {
  const { timeoutMs = 25000, ...fetchOptions } = options;
  const token = getAuthToken();
  const isFormData = fetchOptions.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers || {}),
  };

  const controller = typeof AbortController !== 'undefined' && !fetchOptions.signal ? new AbortController() : null;
  const timeoutId =
    controller && timeoutMs > 0
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      cache: fetchOptions.cache || 'no-store',
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal || (controller ? controller.signal : undefined),
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out waiting for server response.');
    }
    throw err;
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }

  const payload = await response.json().catch(() => ({
    ok: false,
    message: `Unexpected server response (${response.status}).`,
  }));

  if (!response.ok || payload.ok === false) {
    const err = new Error(payload.message || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.details = payload.details;
    throw err;
  }

  return payload.data;
}

export function createRealtimeSocket() {
  return io(getApiBaseUrl(), {
    auth: (cb) => cb({ token: getAuthToken() }),
    transports: ['websocket', 'polling'],
    autoConnect: true,
    forceNew: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 10000,
  });
}
