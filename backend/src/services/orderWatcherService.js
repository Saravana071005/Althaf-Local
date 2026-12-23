import mongoose from 'mongoose';
import { ORDER_STATUS, ITEM_STATUS } from '../constants/orderStatus.js';
import {
  sanitizeOrderForResponse,
  syncOrderRealtimeEvents,
} from '../controllers/orderController.js';
import { Order } from '../models/Order.js';
import { invalidateOperationalCaches } from './catalogCacheService.js';
import {
  emitRealtimeEvent,
  emitRoleEvent,
  emitWaiterEvent,
  wasRecentlyEmittedLocally,
} from './socketService.js';
import { evaluateDelayAndPaymentNotifications } from './notificationService.js';
import { syncTableStateDoc } from './tableQrService.js';

let activeStream = null;
let retryTimer = null;
let delaySweepTimer = null;
let retryAttempt = 0;
let stopping = false;
let connectionHookAttached = false;
let unsupportedLogged = false;

function scheduleRestart() {
  if (stopping || retryTimer) return;
  if (mongoose.connection.readyState !== 1) return;

  const delayMs = Math.min(30000, 3000 * 2 ** Math.min(retryAttempt, 3));
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    startOrderChangeStream();
  }, delayMs);
}

function isChangeStreamUnsupported(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === 40573 ||
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    msg.includes('only supported on replica sets') ||
    msg.includes('not supported')
  );
}

export function startOrderChangeStream() {
  if (stopping) return;
  if (activeStream) return;
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return;

  try {
    const ordersCollection = mongoose.connection.db.collection('orders');
    const stream = ordersCollection.watch([], { fullDocument: 'updateLookup' });
    activeStream = stream;

    stream.on('change', (change) => {
      retryAttempt = 0;
      const doc = change?.fullDocument;
      if (!doc || !doc._id) return;

      const orderId = String(doc._id);
      if (change.operationType === 'insert') {
        if (wasRecentlyEmittedLocally(orderId, 'created')) {
          return;
        }
        invalidateOperationalCaches().catch(() => {});
        const sanitizedAdmin = sanitizeOrderForResponse(doc);
        if (!sanitizedAdmin) return;
        emitRoleEvent(['ADMIN'], 'new_order', { order: sanitizedAdmin });
        emitRoleEvent(['ADMIN'], 'order:created', { order: sanitizedAdmin });
        if (doc.customer) {
          emitRoleEvent(['ADMIN'], 'customers:updated', { customerId: String(doc.customer) });
        }
        if (doc.tableNumber) {
          syncTableStateDoc(doc.tableNumber).catch(() => {});
          emitRealtimeEvent('table:updated', { tableNumber: doc.tableNumber });
          emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
            tableNumber: doc.tableNumber,
          });
        }
        return;
      }

      if (change.operationType === 'update' || change.operationType === 'replace') {
        if (
          wasRecentlyEmittedLocally(orderId, 'updated') ||
          wasRecentlyEmittedLocally(orderId, 'created')
        ) {
          return;
        }
        invalidateOperationalCaches().catch(() => {});

        if (
          (doc.orderStatus === ORDER_STATUS.ACCEPTED || doc.orderStatus === ORDER_STATUS.REJECTED) &&
          !doc.adminReceivedAt
        ) {
          const stampedAdminAt = doc.acceptedAt || doc.rejectedAt || new Date();
          doc.adminReceivedAt = stampedAdminAt;
          Order.updateOne(
            { _id: doc._id, adminReceivedAt: null },
            { $set: { adminReceivedAt: stampedAdminAt } }
          ).catch(() => {});
        }

        syncOrderRealtimeEvents(doc);

        const updatedFields = change.updateDescription?.updatedFields || null;
        if (doc.assignedWaiter) {
          const waiterIdStr = String(doc.assignedWaiter?._id || doc.assignedWaiter);
          if (
            doc.orderStatus === ORDER_STATUS.ACCEPTED &&
            (!updatedFields ||
              updatedFields.orderStatus === ORDER_STATUS.ACCEPTED ||
              updatedFields.acceptedAt)
          ) {
            emitWaiterEvent(waiterIdStr, 'waiter:order:confirmed', {
              orderId,
              orderCode: doc.orderCode,
              tableNumber: doc.tableNumber,
              acceptedAt: doc.acceptedAt || null,
              kitchenSentAt: doc.kitchenSentAt || doc.acceptedAt || null,
            });
          } else if (
            doc.orderStatus === ORDER_STATUS.REJECTED &&
            (!updatedFields ||
              updatedFields.orderStatus === ORDER_STATUS.REJECTED ||
              updatedFields.rejectedAt)
          ) {
            emitWaiterEvent(waiterIdStr, 'waiter:order:rejected', {
              orderId,
              orderCode: doc.orderCode,
              tableNumber: doc.tableNumber,
              rejectedAt: doc.rejectedAt || null,
              rejectedReason: doc.rejectedReason || '',
            });
          } else if (Array.isArray(doc.items)) {
            const hasReadyTouch =
              !updatedFields ||
              Object.keys(updatedFields).some(
                (k) => k === 'items' || k.endsWith('.kitchenReadyAt') || updatedFields[k] === ITEM_STATUS.READY
              );
            if (hasReadyTouch) {
              const readyItem = doc.items.find((it) => it.itemStatus === ITEM_STATUS.READY);
              if (readyItem) {
                emitWaiterEvent(waiterIdStr, 'waiter:item:ready', {
                  orderId,
                  orderCode: doc.orderCode,
                  tableNumber: doc.tableNumber,
                  item: {
                    itemId: readyItem.itemId || String(readyItem._id || ''),
                    productName: readyItem.productName,
                    quantity: readyItem.quantity,
                    itemStatus: readyItem.itemStatus,
                    kitchenReadyAt: readyItem.kitchenReadyAt || null,
                  },
                });
              }
            }
          }
        }

        if (doc.tableNumber) {
          syncTableStateDoc(doc.tableNumber).catch(() => {});
          emitRealtimeEvent('table:updated', { tableNumber: doc.tableNumber });
          emitRoleEvent(['ADMIN', 'WAITER'], 'table:monitoring:updated', {
            tableNumber: doc.tableNumber,
          });
        }
      }
    });

    stream.on('error', (err) => {
      if (activeStream === stream) {
        activeStream = null;
      }
      if (stopping) return;

      if (isChangeStreamUnsupported(err)) {
        if (!unsupportedLogged) {
          unsupportedLogged = true;
          console.warn(
            '[OrderWatcher] MongoDB Change Streams unavailable on this topology; falling back to polling.'
          );
        }
        return;
      }

      console.warn('[OrderWatcher] Change stream interrupted, scheduling reconnect:', err.message);
      scheduleRestart();
    });

    stream.on('close', () => {
      if (activeStream === stream) {
        activeStream = null;
      }
      if (!stopping && mongoose.connection.readyState === 1) {
        scheduleRestart();
      }
    });

    console.log('[OrderWatcher] Watching MongoDB orders collection for real-time updates.');
  } catch (err) {
    activeStream = null;
    if (isChangeStreamUnsupported(err)) {
      if (!unsupportedLogged) {
        unsupportedLogged = true;
        console.warn('[OrderWatcher] Change streams unsupported; polling active.');
      }
      return;
    }
    console.warn('[OrderWatcher] Failed to start change stream:', err.message);
    scheduleRestart();
  }
}

export function initOrderChangeStream() {
  stopping = false;

  if (!connectionHookAttached) {
    connectionHookAttached = true;
    mongoose.connection.on('connected', () => {
      if (!stopping) {
        startOrderChangeStream();
      }
    });
    mongoose.connection.on('reconnected', () => {
      if (!stopping) {
        startOrderChangeStream();
      }
    });
    mongoose.connection.on('disconnected', async () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (activeStream) {
        const s = activeStream;
        activeStream = null;
        try {
          await s.close();
        } catch {
          // ignore close errors during disconnect
        }
      }
    });
  }

  if (mongoose.connection.readyState === 1) {
    startOrderChangeStream();
  }

  if (!delaySweepTimer && !process.env.VERCEL) {
    delaySweepTimer = setInterval(() => {
      if (stopping || mongoose.connection.readyState !== 1) return;
      evaluateDelayAndPaymentNotifications({ force: true }).catch(() => {});
    }, 15000);
    if (typeof delaySweepTimer.unref === 'function') {
      delaySweepTimer.unref();
    }
  }
}

export async function stopOrderChangeStream() {
  stopping = true;
  if (delaySweepTimer) {
    clearInterval(delaySweepTimer);
    delaySweepTimer = null;
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (activeStream) {
    const s = activeStream;
    activeStream = null;
    try {
      await s.close();
    } catch {
      // ignore close errors on shutdown
    }
  }
}
