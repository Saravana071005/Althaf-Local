import { io } from 'socket.io-client';

const DEFAULT_PROD_BACKEND = 'https://althaf-local-backend.onrender.com';

const LOOPBACK_OVERRIDE =
  typeof window !== 'undefined' &&
  window.__ALTAF_TEST_API_URL__ &&
  (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
    ? String(window.__ALTAF_TEST_API_URL__)
    : '';

export const API_BASE_URL = (
  LOOPBACK_OVERRIDE ||
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? 'http://localhost:5000' : DEFAULT_PROD_BACKEND)
).replace(/\/+$/, '');

export async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const payload = await response.json().catch(() => ({
    ok: false,
    message: `Server returned status ${response.status}`,
  }));

  if (!response.ok || payload.ok === false) {
    const err = new Error(payload.message || `API request failed (${response.status})`);
    err.status = response.status;
    err.details = payload.details || null;
    throw err;
  }

  return payload.data;
}

export function createRealtimeSocket() {
  return io(API_BASE_URL, {
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 8000,
    timeout: 10000,
  });
}
