import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from './perfMiddleware.js';
import { User } from '../models/User.js';
import { sendError } from '../utils/apiResponse.js';
import { normalizeUserRole } from '../utils/userRoles.js';

const USER_AUTH_CACHE_TTL_SEC = 45;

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

    const cacheKey = `user:auth:${userId}`;
    let cachedUser = await cacheGetJson(cacheKey);
    if (!cachedUser) {
      const user = await measureDbCall(() =>
        User.findById(userId).select('_id adminId name role isActive').lean()
      );
      if (!user) {
        return sendError(res, 'Authenticated account no longer exists.', 401);
      }
      cachedUser = {
        _id: String(user._id),
        adminId: user.adminId,
        name: user.name,
        role: normalizeUserRole(user.role),
        isActive: user.isActive !== false,
      };
      await cacheSetJson(cacheKey, cachedUser, USER_AUTH_CACHE_TTL_SEC);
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
