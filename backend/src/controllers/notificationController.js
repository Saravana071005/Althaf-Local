import { Notification } from '../models/Notification.js';
import { asyncHandler, sendError, sendSuccess } from '../utils/apiResponse.js';
import {
  emitNotificationRealtime,
  formatNotificationForClient,
  getServingDelayThresholdMinutes,
  listScopedNotifications,
} from '../services/notificationService.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const includeResolved = String(req.query?.includeResolved || '').toLowerCase() === 'true';
  const [notifications, servingDelayThresholdMinutes] = await Promise.all([
    listScopedNotifications({
      user: req.user,
      includeResolved,
      limit: req.query?.limit,
      runSweep: true,
    }),
    getServingDelayThresholdMinutes(),
  ]);

  return sendSuccess(res, {
    notifications,
    activeCount: notifications.filter((n) => n.status === 'ACTIVE').length,
    servingDelayThresholdMinutes,
  });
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

  emitNotificationRealtime(notifDoc, 'notification:updated');
  return sendSuccess(res, formatNotificationForClient(notifDoc), 'Notification acknowledged.');
});
