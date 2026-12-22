import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env, isOriginAllowed } from '../config/env.js';
import {
  cacheGetJson,
  cacheInvalidate,
  cacheSetJson,
  createSocketIoRedisAdapter,
} from '../config/redis.js';
import { User } from '../models/User.js';
import { normalizeUserRole } from '../utils/userRoles.js';

let ioInstance = null;
const recentLocalOrderEmits = new Map();

function pruneExpiredLocalEmits(now = Date.now()) {
  for (const [key, expiresAt] of recentLocalOrderEmits.entries()) {
    if (expiresAt <= now) {
      recentLocalOrderEmits.delete(key);
    }
  }
}

export function markLocalOrderEmit(orderId, kind = 'updated', ttlMs = 5000) {
  const id = String(orderId || '').trim();
  if (!id) return;
  const now = Date.now();
  pruneExpiredLocalEmits(now);
  recentLocalOrderEmits.set(`${id}:${kind}`, now + ttlMs);
}

export function wasRecentlyEmittedLocally(orderId, kind = 'updated') {
  const id = String(orderId || '').trim();
  if (!id) return false;
  const now = Date.now();
  pruneExpiredLocalEmits(now);
  const key = `${id}:${kind}`;
  const expiresAt = recentLocalOrderEmits.get(key);
  if (!expiresAt) return false;
  return expiresAt > now;
}

export function normalizeOrderRoomKeys(orderOrIdentifiers) {
  const keys = [];
  if (!orderOrIdentifiers) return keys;

  if (typeof orderOrIdentifiers === 'string') {
    const clean = orderOrIdentifiers.trim();
    if (clean) keys.push(`order:${clean.toUpperCase()}`);
    return keys;
  }

  const rawId = orderOrIdentifiers._id || orderOrIdentifiers.orderId;
  if (rawId) {
    const cleanId = String(rawId).trim();
    if (cleanId) keys.push(`order:id:${cleanId}`);
  }

  const rawCode = orderOrIdentifiers.orderCode;
  if (rawCode) {
    const upper = String(rawCode).trim().toUpperCase();
    if (upper) {
      const withHash = upper.startsWith('#') ? upper : `#${upper}`;
      keys.push(`order:code:${withHash}`);
    }
  }

  return Array.from(new Set(keys));
}

export function initSocketServer(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) return callback(null, true);
        return callback(new Error(`Socket origin ${origin} not permitted by CORS.`));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
    },
  });

  // Authenticate JWT during handshake BEFORE joining privileged role rooms
  ioInstance.use(async (socket, next) => {
    socket.data.role = 'PUBLIC';
    socket.data.userId = null;

    const rawToken =
      socket.handshake?.auth?.token ||
      (socket.handshake?.headers?.authorization || '').replace(/^Bearer\s+/i, '');

    if (rawToken) {
      try {
        const decoded = jwt.verify(String(rawToken).trim(), env.jwtSecret);
        const userId = String(decoded?.sub || '').trim();
        if (mongoose.Types.ObjectId.isValid(userId)) {
          const cacheKey = `user:auth:${userId}`;
          let user = await cacheGetJson(cacheKey);
          if (!user) {
            const dbUser = await User.findById(userId)
              .select('_id adminId name role isActive')
              .lean();
            if (dbUser) {
              user = {
                _id: String(dbUser._id),
                adminId: dbUser.adminId,
                name: dbUser.name,
                role: normalizeUserRole(dbUser.role),
                isActive: dbUser.isActive !== false,
              };
              await cacheSetJson(cacheKey, user, 45);
            }
          }
          if (user && user.isActive !== false) {
            socket.data.userId = userId;
            socket.data.role = normalizeUserRole(user.role);
          }
        }
      } catch {
        // Keep socket connected with PUBLIC role when token is invalid or expired
      }
    }

    return next();
  });

  ioInstance.on('connection', (socket) => {
    const normalizedRole = socket.data.role;
    if (normalizedRole === 'ADMIN') {
      socket.join('role:ADMIN');
      socket.join('role:CHEF');
      socket.join('role:WAITER');
    } else if (normalizedRole === 'CHEF') {
      socket.join('role:CHEF');
    } else if (normalizedRole === 'WAITER') {
      socket.join('role:WAITER');
      if (socket.data.userId) {
        socket.join(`waiter:${socket.data.userId}`);
      }
    }

    const handleSubscribeOrder = (payload = {}) => {
      const rooms = normalizeOrderRoomKeys(payload);
      for (const room of rooms) {
        socket.join(room);
      }
    };

    const handleUnsubscribeOrder = (payload = {}) => {
      const rooms = normalizeOrderRoomKeys(payload);
      for (const room of rooms) {
        socket.leave(room);
      }
    };

    socket.on('order:subscribe', handleSubscribeOrder);
    socket.on('join:order', handleSubscribeOrder);
    socket.on('order:unsubscribe', handleUnsubscribeOrder);

    socket.on('disconnect', () => {});
  });

  return ioInstance;
}

export async function attachSocketRedisAdapter() {
  if (!ioInstance) return false;
  const adapter = await createSocketIoRedisAdapter();
  if (!adapter || !ioInstance) return false;
  ioInstance.adapter(adapter);
  return true;
}

export function hasConnectedRoleSockets(role) {
  if (!ioInstance || !role) return false;
  const roomName = `role:${normalizeUserRole(role)}`;
  const room = ioInstance.sockets?.adapter?.rooms?.get(roomName);
  return Boolean(room && room.size > 0);
}

function autoInvalidateForSocketEvent(eventName) {
  const name = String(eventName || '');
  if (!name) return;
  if (name.startsWith('order') || name.startsWith('new_order') || name.startsWith('kitchen:')) {
    cacheInvalidate('orders:admin:*', 'orders:kitchen:*', 'tables:admin:*', 'tables:monitoring:*', 'waiter:dashboard:*').catch(() => {});
  } else if (name.startsWith('table:') || name.startsWith('waiter:')) {
    const includeAuth = name === 'table:updated' || name === 'waiter:table:closed' || name === 'waiter:assignment:changed';
    cacheInvalidate(
      'tables:admin:*',
      'tables:monitoring:*',
      'waiter:dashboard:*',
      ...(includeAuth ? ['waiter:authorized:*'] : [])
    ).catch(() => {});
  } else if (name.startsWith('notification:')) {
    cacheInvalidate('notifications:*', 'waiter:dashboard:*').catch(() => {});
  }
}

export function emitRealtimeEvent(eventName, payload = {}) {
  autoInvalidateForSocketEvent(eventName);
  if (!ioInstance) return;
  const nowIso = new Date().toISOString();
  ioInstance.emit(eventName, {
    ...payload,
    emittedAt: nowIso,
    serverNow: nowIso,
  });
}

export function emitRoleEvent(roles, eventName, payload = {}) {
  autoInvalidateForSocketEvent(eventName);
  if (!ioInstance) return;
  const targetRoles = Array.isArray(roles) ? roles : [roles];
  const nowIso = new Date().toISOString();
  const enriched = {
    ...payload,
    emittedAt: nowIso,
    serverNow: nowIso,
  };
  for (const role of targetRoles) {
    ioInstance.to(`role:${normalizeUserRole(role)}`).emit(eventName, enriched);
  }
}

export function emitOrderRoomEvent(orderOrIdentifiers, eventName, payload = {}) {
  if (!ioInstance) return;
  const rooms = normalizeOrderRoomKeys(orderOrIdentifiers);
  if (rooms.length === 0) return;

  const nowIso = new Date().toISOString();
  const enriched = {
    ...payload,
    emittedAt: nowIso,
    serverNow: nowIso,
  };

  let target = ioInstance;
  for (const room of rooms) {
    target = target.to(room);
  }
  target.emit(eventName, enriched);
}

export function emitWaiterEvent(waiterUserId, eventName, payload = {}) {
  autoInvalidateForSocketEvent(eventName);
  if (!ioInstance || !waiterUserId) return;
  const nowIso = new Date().toISOString();
  ioInstance.to(`waiter:${String(waiterUserId)}`).emit(eventName, {
    ...payload,
    emittedAt: nowIso,
    serverNow: nowIso,
  });
}

export async function closeSocketServer() {
  if (!ioInstance) return;
  const current = ioInstance;
  ioInstance = null;
  await new Promise((resolve) => {
    try {
      current.close(() => resolve());
    } catch {
      resolve();
    }
  });
}
