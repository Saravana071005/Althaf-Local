import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from './perfMiddleware.js';
import { User } from '../models/User.js';
import { sendError } from '../utils/apiResponse.js';
import { normalizeUserRole } from '../utils/userRoles.js';

const USER_AUTH_CACHE_TTL_SEC = 180;

export async function resolveAuthenticatedUser(userId) {
  const cleanId = String(userId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(cleanId)) return null;

  const cacheKey = `user:auth:${cleanId}`;
  let cachedUser = await cacheGetJson(cacheKey);
  if (!cachedUser) {
    const user = await measureDbCall(() =>
      User.findById(cleanId).select('_id adminId name role isActive').lean()
    );
    if (!user) return null;
    cachedUser = {
      _id: String(user._id),
      adminId: user.adminId,
      name: user.name,
      role: normalizeUserRole(user.role),
      isActive: user.isActive !== false,
    };
    await cacheSetJson(cacheKey, cachedUser, USER_AUTH_CACHE_TTL_SEC, { l1TtlMs: 15000 });
  }
  return cachedUser;
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return sendError(res, 'Authentication token required.', 401);
    }

    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, env.jwtSecret);
    const userId = String(decoded?.sub || '').trim();
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return sendError(res, 'Invalid or expired authentication session.', 401);
    }

    const cachedUser = await resolveAuthenticatedUser(userId);
    if (!cachedUser) {
      return sendError(res, 'Authenticated account no longer exists.', 401);
    }

    if (cachedUser.isActive === false) {
      return sendError(res, 'This account has been deactivated by the owner.', 403);
    }

    const normalizedRole = normalizeUserRole(cachedUser.role);
    req.user = {
      id: String(cachedUser._id),
      _id: String(cachedUser._id),
      adminId: cachedUser.adminId,
      name: cachedUser.name,
      role: normalizedRole,
      isActive: cachedUser.isActive !== false,
    };
    return next();
  } catch (err) {
    if (err?.statusCode === 503) {
      return sendError(res, err.message, 503);
    }
    return sendError(res, 'Invalid or expired authentication session.', 401);
  }
}

export function requireRole(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map(normalizeUserRole);
  return (req, res, next) => {
    const userRole = req.user ? normalizeUserRole(req.user.role) : '';
    if (!req.user || !normalizedAllowed.includes(userRole)) {
      return sendError(
        res,
        `Forbidden: requires ${normalizedAllowed.join(' or ')} role permission.`,
        403
      );
    }
    return next();
  };
}

export const requireAdminOnly = requireRole('ADMIN');
export const requireKitchenRole = requireRole('ADMIN', 'CHEF');
export const requireWaiterRole = requireRole('ADMIN', 'WAITER');
export const requireWaiterOnly = requireRole('WAITER');
export const requireStaffRole = requireRole('ADMIN', 'CHEF', 'WAITER');
export const requireAdminRole = requireAdminOnly;
