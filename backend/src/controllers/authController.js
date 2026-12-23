import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { withMongoTransaction } from '../config/db.js';
import { cacheInvalidate } from '../config/redis.js';
import {
  findUserByLoginId,
  hashUserPassword,
  normalizeUserIdKey,
  User,
  verifyUserPassword,
} from '../models/User.js';
import { Table } from '../models/Table.js';
import { TableAssignment } from '../models/TableAssignment.js';
import { recordAuditLog, recordAuditLogAsync } from '../services/auditService.js';
import { emitRoleEvent } from '../services/socketService.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import { normalizeUserRole } from '../utils/userRoles.js';

function formatUserResponse(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    _id: String(user._id),
    adminId: user.adminId,
    name: user.name,
    role: normalizeUserRole(user.role),
    isActive: Boolean(user.isActive),
    createdBy: user.createdBy || '',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export const getSetupStatus = asyncHandler(async (req, res) => {
  const [adminCount, chefCount] = await Promise.all([
    User.countDocuments({ role: { $in: ['ADMIN', 'OWNER'] } }),
    User.countDocuments({ role: 'CHEF' }),
  ]);

  return sendSuccess(res, {
    needsSetup: adminCount === 0,
    hasAdmin: adminCount > 0,
    hasChef: chefCount > 0,
  });
});

export const initializeOwnerSetup = asyncHandler(async (req, res) => {
  const { adminId, adminName, adminPassword, chefId, chefName, chefPassword } = req.body || {};
  const cleanAdminId = String(adminId || '').trim();
  const cleanAdminPass = String(adminPassword || '');

  if (cleanAdminId.length < 3) {
    return sendError(res, 'Admin ID must be at least 3 characters.', 400);
  }
  if (cleanAdminPass.length < 6) {
    return sendError(res, 'Admin password must be at least 6 characters.', 400);
  }

  const cleanChefId = String(chefId || '').trim();
  const cleanChefPass = String(chefPassword || '');
  if (cleanChefId || cleanChefPass) {
    if (cleanChefId.length < 3) {
      return sendError(res, 'Chef ID must be at least 3 characters.', 400);
    }
    if (cleanChefPass.length < 6) {
      return sendError(res, 'Chef password must be at least 6 characters.', 400);
    }
    if (cleanChefId.toLowerCase() === cleanAdminId.toLowerCase()) {
      return sendError(res, 'Admin ID and Chef ID must be distinct.', 400);
    }
  }

  const adminHash = await hashUserPassword(cleanAdminPass);
  const chefHash = cleanChefId && cleanChefPass ? await hashUserPassword(cleanChefPass) : '';

  const { adminDoc, chefDoc } = await withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const existingAdminCount = await User.countDocuments({
      role: { $in: ['ADMIN', 'OWNER'] },
    }).session(session);
    if (existingAdminCount > 0) {
      throw Object.assign(new Error('Initial setup has already been completed.'), {
        statusCode: 409,
      });
    }

    const [createdAdmin] = await User.create(
      [
        {
          adminId: cleanAdminId,
          name: String(adminName || 'Altaf Owner Admin').trim(),
          role: 'ADMIN',
          passwordHash: adminHash,
          isActive: true,
          createdBy: 'INITIAL_SETUP',
        },
      ],
      opts
    );

    let createdChef = null;
    if (cleanChefId && chefHash) {
      const [cDoc] = await User.create(
        [
          {
            adminId: cleanChefId,
            name: String(chefName || 'Kitchen Chef').trim(),
            role: 'CHEF',
            passwordHash: chefHash,
            isActive: true,
            createdBy: cleanAdminId,
          },
        ],
        opts
      );
      createdChef = cDoc;
    }

    await recordAuditLog(
      {
        actor: { id: String(createdAdmin._id), adminId: cleanAdminId, role: 'ADMIN' },
        action: 'INITIAL_SETUP',
        entityType: 'USER',
        entityId: String(createdAdmin._id),
        summary: `Initialized Owner Admin "${cleanAdminId}"`,
      },
      session
    );

    return { adminDoc: createdAdmin, chefDoc: createdChef };
  });

  const token = jwt.sign(
    { sub: String(adminDoc._id), adminId: adminDoc.adminId, role: 'ADMIN' },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );

  return sendSuccess(
    res,
    {
      token,
      user: formatUserResponse(adminDoc),
      chefCreated: chefDoc ? formatUserResponse(chefDoc) : null,
    },
    'Initial Admin and Chef access configured securely.',
    201
  );
});

export const login = asyncHandler(async (req, res) => {
  const { adminId, waiterId, chefId, username, password, expectedRole } = req.body || {};
  const loginId = String(adminId || waiterId || chefId || username || '').trim();
  if (!loginId || !password) {
    return sendError(res, 'User ID and password are required.', 400);
  }

  const user = await findUserByLoginId(loginId, { lean: true });
  if (!user) {
    return sendError(res, 'Invalid ID or password.', 401);
  }

  const validPassword = await verifyUserPassword(String(password), user.passwordHash);
  if (!validPassword) {
    return sendError(res, 'Invalid ID or password.', 401);
  }

  if (user.isActive === false) {
    return sendError(res, 'This account is deactivated. Contact the Admin.', 403);
  }

  const normalizedRole = normalizeUserRole(user.role);
  if (expectedRole) {
    const targetRole = normalizeUserRole(String(expectedRole).toUpperCase());
    if (normalizedRole !== targetRole) {
      return sendError(
        res,
        `This portal is for ${targetRole} accounts only. Please use the ${normalizedRole} login page.`,
        403
      );
    }
  }

  // Lazily populate normalizedId on legacy records without altering displayed adminId
  const expectedNorm = normalizeUserIdKey(user.adminId);
  if (user.normalizedId !== expectedNorm) {
    User.updateOne({ _id: user._id }, { $set: { normalizedId: expectedNorm } }).catch(() => {});
  }

  const token = jwt.sign(
    { sub: String(user._id), adminId: user.adminId, role: normalizedRole },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );

  recordAuditLogAsync({
    actor: { id: String(user._id), adminId: user.adminId, role: normalizedRole },
    action: 'LOGIN',
    entityType: 'USER',
    entityId: String(user._id),
    summary: `${normalizedRole} signed in`,
  });

  return sendSuccess(
    res,
    {
      token,
      user: formatUserResponse(user),
    },
    'Signed in successfully.'
  );
});

export const logout = asyncHandler(async (req, res) => {
  return sendSuccess(res, { loggedOut: true }, 'Logged out successfully.');
});

export const getCurrentUser = asyncHandler(async (req, res) => {
  return sendSuccess(res, { user: req.user }, 'Authenticated user profile.');
});

export const changeOwnPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    return sendError(res, 'Current password and new password (min 6 chars) are required.', 400);
  }

  const user = await User.findById(req.user.id);
  if (!user) {
    return sendError(res, 'Account not found.', 404);
  }

  const matches = await verifyUserPassword(String(currentPassword), user.passwordHash);
  if (!matches) {
    return sendError(res, 'Current password is incorrect.', 401);
  }

  user.passwordHash = await hashUserPassword(String(newPassword));
  await user.save();
  await cacheInvalidate(`user:auth:${String(user._id)}`);

  await recordAuditLog({
    actor: req.user,
    action: 'PASSWORD_CHANGED',
    entityType: 'USER',
    entityId: String(user._id),
    summary: 'User updated account password',
  });

  return sendSuccess(res, { updated: true }, 'Password updated successfully.');
});

export const listChefAccounts = asyncHandler(async (req, res) => {
  const chefs = await User.find({ role: 'CHEF' })
    .select('-passwordHash')
    .sort({ createdAt: -1 })
    .lean();
  return sendSuccess(res, chefs.map(formatUserResponse));
});

export const createChefAccount = asyncHandler(async (req, res) => {
  const { adminId, chefId, name, password } = req.body || {};
  const cleanId = String(chefId || adminId || '').trim();
  const cleanName = String(name || 'Kitchen Chef').trim();
  const rawPass = String(password || '');

  if (cleanId.length < 3) {
    return sendError(res, 'Chef ID must be at least 3 characters.', 400);
  }
  if (rawPass.length < 6) {
    return sendError(res, 'Chef password must be at least 6 characters.', 400);
  }

  const existing = await findUserByLoginId(cleanId, { select: '_id adminId', lean: true });
  if (existing) {
    return sendError(res, `User ID "${cleanId}" is already in use (${existing.adminId}).`, 409);
  }

  const passwordHash = await hashUserPassword(rawPass);
  const created = await User.create({
    adminId: cleanId,
    normalizedId: normalizeUserIdKey(cleanId),
    name: cleanName,
    role: 'CHEF',
    passwordHash,
    isActive: true,
    createdBy: req.user.adminId,
  });

  await recordAuditLog({
    actor: req.user,
    action: 'CHEF_CREATED',
    entityType: 'USER',
    entityId: String(created._id),
    summary: `Created Chef account "${cleanId}"`,
  });

  return sendSuccess(
    res,
    formatUserResponse(created),
    `Chef account ${cleanId} created.`,
    201
  );
});

export const updateChefAccount = asyncHandler(async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    return sendError(res, 'Chef account not found.', 404);
  }

  const target = await User.findOne({ _id: targetId, role: 'CHEF' });
  if (!target) {
    return sendError(res, 'Chef account not found.', 404);
  }

  const { name, password, isActive } = req.body || {};
  if (name !== undefined && String(name).trim()) {
    target.name = String(name).trim();
  }
  if (isActive !== undefined) {
    target.isActive = Boolean(isActive);
  }
  if (password !== undefined && String(password) !== '') {
    if (String(password).length < 6) {
      return sendError(res, 'New Chef password must be at least 6 characters.', 400);
    }
    target.passwordHash = await hashUserPassword(String(password));
  }

  await target.save();
  await cacheInvalidate(`user:auth:${String(target._id)}`);

  await recordAuditLog({
    actor: req.user,
    action: 'CHEF_UPDATED',
    entityType: 'USER',
    entityId: String(target._id),
    summary: `Updated Chef account "${target.adminId}"`,
  });

  return sendSuccess(
    res,
    formatUserResponse(target),
    `Chef account ${target.adminId} updated.`
  );
});

export const deleteChefAccount = asyncHandler(async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    return sendError(res, 'Chef account not found.', 404);
  }

  const target = await User.findOneAndDelete({ _id: targetId, role: 'CHEF' });
  if (!target) {
    return sendError(res, 'Chef account not found.', 404);
  }
  await cacheInvalidate(`user:auth:${String(target._id)}`);

  await recordAuditLog({
    actor: req.user,
    action: 'CHEF_DELETED',
    entityType: 'USER',
    entityId: String(target._id),
    summary: `Deleted Chef account "${target.adminId}"`,
  });

  return sendSuccess(
    res,
    { deletedId: String(target._id) },
    `Chef account ${target.adminId} deleted.`
  );
});

export const listWaiterAccounts = asyncHandler(async (req, res) => {
  const [waiters, activeAssignments] = await Promise.all([
    User.find({ role: 'WAITER' })
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .lean(),
    TableAssignment.find({ status: 'ACTIVE' })
      .select('waiter tableNumber scannedAt')
      .lean(),
  ]);

  const tablesByWaiter = new Map();
  for (const assign of activeAssignments) {
    const key = String(assign.waiter);
    const list = tablesByWaiter.get(key) || [];
    list.push({ tableNumber: assign.tableNumber, scannedAt: assign.scannedAt });
    tablesByWaiter.set(key, list);
  }

  return sendSuccess(
    res,
    waiters.map((w) => ({
      ...formatUserResponse(w),
      assignedTables: tablesByWaiter.get(String(w._id)) || [],
    }))
  );
});

export const createWaiterAccount = asyncHandler(async (req, res) => {
  const { adminId, waiterId, name, password } = req.body || {};
  const cleanId = String(waiterId || adminId || '').trim();
  const cleanName = String(name || 'Floor Waiter').trim();
  const rawPass = String(password || '');

  if (cleanId.length < 3) {
    return sendError(res, 'Waiter ID must be at least 3 characters.', 400);
  }
  if (rawPass.length < 6) {
    return sendError(res, 'Waiter password must be at least 6 characters.', 400);
  }

  const existing = await findUserByLoginId(cleanId, { select: '_id adminId', lean: true });
  if (existing) {
    return sendError(res, `Waiter ID "${cleanId}" is already in use (${existing.adminId}).`, 409);
  }

  const passwordHash = await hashUserPassword(rawPass);
  const created = await User.create({
    adminId: cleanId,
    normalizedId: normalizeUserIdKey(cleanId),
    name: cleanName,
    role: 'WAITER',
    passwordHash,
    isActive: true,
    createdBy: req.user.adminId,
  });

  await recordAuditLog({
    actor: req.user,
    action: 'WAITER_CREATED',
    entityType: 'USER',
    entityId: String(created._id),
    summary: `Created Waiter account "${cleanId}" (${cleanName})`,
  });

  emitRoleEvent(['ADMIN'], 'staff:updated', { role: 'WAITER' });

  return sendSuccess(
    res,
    formatUserResponse(created),
    `Waiter account ${cleanId} created.`,
    201
  );
});

export const updateWaiterAccount = asyncHandler(async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    return sendError(res, 'Waiter account not found.', 404);
  }

  const target = await User.findOne({ _id: targetId, role: 'WAITER' });
  if (!target) {
    return sendError(res, 'Waiter account not found.', 404);
  }

  const { adminId, waiterId, name, password, isActive } = req.body || {};
  const nextWaiterIdRaw = waiterId !== undefined ? waiterId : adminId;
  if (nextWaiterIdRaw !== undefined) {
    const cleanNextId = String(nextWaiterIdRaw || '').trim();
    if (cleanNextId.length < 3) {
      return sendError(res, 'Waiter ID must be at least 3 characters.', 400);
    }
    if (normalizeUserIdKey(cleanNextId) !== normalizeUserIdKey(target.adminId)) {
      const collision = await findUserByLoginId(cleanNextId, { select: '_id adminId', lean: true });
      if (collision && String(collision._id) !== String(target._id)) {
        return sendError(
          res,
          `Waiter ID "${cleanNextId}" is already in use (${collision.adminId}).`,
          409
        );
      }
    }
    target.adminId = cleanNextId;
    target.normalizedId = normalizeUserIdKey(cleanNextId);
  }
  if (name !== undefined && String(name).trim()) {
    target.name = String(name).trim();
  }
  if (isActive !== undefined) {
    target.isActive = Boolean(isActive);
  }
  if (password !== undefined && String(password) !== '') {
    if (String(password).length < 6) {
      return sendError(res, 'New Waiter password must be at least 6 characters.', 400);
    }
    target.passwordHash = await hashUserPassword(String(password));
  }

  await target.save();
  await cacheInvalidate(`user:auth:${String(target._id)}`);

  // Keep denormalized waiter display fields on Tables & TableAssignments synchronized if name/ID changed
  await Promise.all([
    TableAssignment.updateMany(
      { waiter: target._id, status: 'ACTIVE' },
      { $set: { waiterId: target.adminId, waiterName: target.name } }
    ),
    Table.updateMany(
      { assignedWaiter: target._id },
      { $set: { assignedWaiterId: target.adminId, assignedWaiterName: target.name } }
    ),
  ]);

  await recordAuditLog({
    actor: req.user,
    action: 'WAITER_UPDATED',
    entityType: 'USER',
    entityId: String(target._id),
    summary: `Updated Waiter account "${target.adminId}" (active=${target.isActive})`,
  });

  emitRoleEvent(['ADMIN'], 'staff:updated', { role: 'WAITER' });

  return sendSuccess(
    res,
    formatUserResponse(target),
    `Waiter account ${target.adminId} updated.`
  );
});

export const deleteWaiterAccount = asyncHandler(async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    return sendError(res, 'Waiter account not found.', 404);
  }

  const activeAssignCount = await TableAssignment.countDocuments({
    waiter: targetId,
    status: 'ACTIVE',
  });
  if (activeAssignCount > 0) {
    return sendError(
      res,
      'Cannot delete a waiter currently assigned to an active table. Release or reassign the table first.',
      409
    );
  }

  const target = await User.findOneAndDelete({ _id: targetId, role: 'WAITER' });
  if (!target) {
    return sendError(res, 'Waiter account not found.', 404);
  }
  await cacheInvalidate(`user:auth:${String(target._id)}`);

  await recordAuditLog({
    actor: req.user,
    action: 'WAITER_DELETED',
    entityType: 'USER',
    entityId: String(target._id),
    summary: `Deleted Waiter account "${target.adminId}"`,
  });

  emitRoleEvent(['ADMIN'], 'staff:updated', { role: 'WAITER' });

  return sendSuccess(
    res,
    { deletedId: String(target._id) },
    `Waiter account ${target.adminId} deleted.`
  );
});
