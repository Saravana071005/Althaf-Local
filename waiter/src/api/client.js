import { io } from 'socket.io-client';

export const DEFAULT_RENDER_API_URL = 'https://altaf-food-court-backend.onrender.com';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? 'http://localhost:5000' : DEFAULT_RENDER_API_URL)
).replace(/\/+$/, '');

const TOKEN_STORAGE_KEY = 'altaf_waiter_token';

export function getWaiterToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setWaiterToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest(path, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const isFormData = fetchOptions.body instanceof FormData;
  const token = getWaiterToken();
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers || {}),
  };

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && timeoutMs > 0
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller ? controller.signal : undefined,
    });
  } catch (networkErr) {
    const isTimeout = networkErr?.name === 'AbortError';
    const err = new Error(
      isTimeout
        ? 'Request timed out waiting for server response. Tap Retry safely without duplicating your order.'
        : `Unable to reach backend API at ${API_BASE_URL}. Please check network connectivity.`
    );
    err.isTransient = true;
    err.isTimeout = isTimeout;
    throw err;
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) {
    if (res.status === 401 && path !== '/api/auth/login') {
      setWaiterToken('');
    }
    const err = new Error(json.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.isTransient = res.status >= 500 || res.status === 429;
    err.payload = json;
    throw err;
  }

  return json.data;
}

export async function postIdempotentRequest(path, body, { retries = 1, timeoutMs = 15000 } = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await apiRequest(path, {
        method: 'POST',
        timeoutMs,
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (attempt < retries && err?.isTransient) {
        attempt += 1;
        await new Promise((resolve) => window.setTimeout(resolve, 450 * attempt));
        continue;
      }
      throw err;
    }
  }
}

export function createWaiterSocket() {
  return io(API_BASE_URL, {
    auth: (cb) => cb({ token: getWaiterToken() }),
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 8000,
    timeout: 10000,
  });
}
