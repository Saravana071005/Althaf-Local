import { cacheGetJson, cacheInvalidate, cacheSetJson } from '../config/redis.js';
import { Notification } from '../models/Notification.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import {
  emitNotificationRealtime,
  formatNotificationForClient,
  getServingDelayThresholdMinutes,
  listScopedNotifications,
  scheduleBackgroundDelaySweep,
} from '../services/notificationService.js';

export const listNotifications = asyncHandler(async (req, res) => {
  scheduleBackgroundDelaySweep();
  const includeResolved = String(req.query?.includeResolved || '').toLowerCase() === 'true';
  const cacheKey = `notifications:scoped:${req.user.role}:${String(req.user.id)}:${includeResolved ? '1' : '0'}`;
  if (!req.query?.limit) {
    const cached = await cacheGetJson(cacheKey);
    if (cached) {
      return sendSuccess(res, cached);
    }
  }

  const [notifications, servingDelayThresholdMinutes] = await Promise.all([
    listScopedNotifications({
      user: req.user,
      includeResolved,
      limit: req.query?.limit,
      runSweep: false,
    }),
    getServingDelayThresholdMinutes(),
  ]);

  const payload = {
    notifications,
    activeCount: notifications.filter((n) => n.status === 'ACTIVE').length,
    servingDelayThresholdMinutes,
  };
  if (!req.query?.limit) {
    await cacheSetJson(cacheKey, payload, 15);
  }
  return sendSuccess(res, payload);
});

export const acknowledgeNotification = asyncHandler(async (req, res) => {
  const notifDoc = await Notification.findById(req.params.id);
  if (!notifDoc) {
    return sendError(res, 'Notification not found.', 404);
  }

  const isAdmin = req.user.role === 'ADMIN';
  if (
    !isAdmin &&
    notifDoc.assignedWaiter &&
    String(notifDoc.assignedWaiter) !== String(req.user.id)
  ) {
    return sendError(res, 'Forbidden: Not authorized for this notification.', 403);
  }

  const now = new Date();
  if (isAdmin) {
    notifDoc.acknowledgedByAdminAt = notifDoc.acknowledgedByAdminAt || now;
  } else {
    notifDoc.acknowledgedByWaiterAt = notifDoc.acknowledgedByWaiterAt || now;
  }
  await notifDoc.save();

  await cacheInvalidate('notifications:*', 'waiter:dashboard:*');
  emitNotificationRealtime(notifDoc, 'notification:updated');
  return sendSuccess(res, formatNotificationForClient(notifDoc), 'Notification acknowledged.');
});
