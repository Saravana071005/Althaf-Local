import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  deriveOrderItemStatus,
  ITEM_STATUS,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import {
  apiRequest,
  createWaiterSocket,
  getWaiterToken,
  setWaiterToken,
} from '../api/client';

const WaiterContext = createContext(null);

export function WaiterProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [tables, setTables] = useState([]);
  const [businessDate, setBusinessDate] = useState('');
  const [completedOrdersCount, setCompletedOrdersCount] = useState(0);
  const [servingDelayThresholdMinutes, setServingDelayThresholdMinutes] = useState(8);
  const [notifications, setNotifications] = useState([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [toasts, setToasts] = useState([]);
  const refreshInFlightRef = useRef(false);

  const showToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshTables = useCallback(async () => {
    if (!getWaiterToken()) return [];
    if (refreshInFlightRef.current) return null;
    refreshInFlightRef.current = true;
    setTablesLoading(true);
    try {
      const data = await apiRequest('/api/waiter/tables');
      const nextTables = data.tables || [];
      setTables(nextTables);
      if (data.businessDate) setBusinessDate(data.businessDate);
      if (Number.isFinite(Number(data.servingDelayThresholdMinutes))) {
        setServingDelayThresholdMinutes(Number(data.servingDelayThresholdMinutes));
      }
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      setCompletedOrdersCount(Number(data.completedOrdersCount || 0));
      setLastSyncedAt(data.generatedAt || new Date().toISOString());
      return nextTables;
    } catch (err) {
      if (err.status === 401) {
        setWaiterToken('');
        setUser(null);
      }
      return [];
    } finally {
      refreshInFlightRef.current = false;
      setTablesLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = getWaiterToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }

    apiRequest('/api/auth/me')
      .then((res) => {
        const u = res?.user;
        if (u && (u.role === 'WAITER' || u.role === 'ADMIN')) {
          setUser(u);
        } else {
          setWaiterToken('');
          setUser(null);
        }
      })
      .catch(() => {
        setWaiterToken('');
        setUser(null);
      })
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setTables([]);
      setSocketConnected(false);
      return undefined;
    }

    let mounted = true;
    let lastSyncedMs = Date.now();
    let syncTimerId = null;
    refreshTables();

    const socket = createWaiterSocket();
    const syncNow = () => {
      if (!mounted) return;
      if (syncTimerId) return;
      syncTimerId = window.setTimeout(() => {
        syncTimerId = null;
        if (mounted) {
          lastSyncedMs = Date.now();
          refreshTables();
        }
      }, 220);
    };

    const handleConnect = () => {
      if (mounted) {
        setSocketConnected(true);
        if (Date.now() - lastSyncedMs > 2500) {
          syncNow();
        }
      }
    };
    const handleDisconnect = () => {
      if (mounted) setSocketConnected(false);
    };
    const handleReconnect = () => {
      if (mounted) {
        setSocketConnected(true);
        syncNow();
      }
    };
    const handleVisibility = () => {
      if (mounted && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        if (Date.now() - lastSyncedMs > 2500) {
          syncNow();
        }
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.io.on('reconnect', handleReconnect);
    socket.on('table:updated', syncNow);
    socket.on('table:monitoring:updated', syncNow);
    socket.on('new_order', syncNow);
    socket.on('order:created', syncNow);
    socket.on('order_updated', syncNow);
    socket.on('order:updated', syncNow);
    socket.on('kitchen:order:updated', syncNow);
    socket.on('kitchen:order:removed', syncNow);
    socket.on('waiter:order:served', syncNow);
    socket.on('waiter:order:cancelled', syncNow);
    socket.on('waiter:table:closed', syncNow);
    socket.on('waiter:item:ready', syncNow);
    socket.on('notification:created', (payload) => {
      if (!mounted) return;
      const n = payload?.notification;
      if (n?._id) {
        setNotifications((prev) => {
          if (prev.some((x) => x._id === n._id)) {
            return prev.map((x) => (x._id === n._id ? n : x));
          }
          return [n, ...prev];
        });
      }
      syncNow();
    });
    socket.on('notification:updated', (payload) => {
      if (!mounted) return;
      const n = payload?.notification;
      if (n?._id) {
        setNotifications((prev) => {
          if (n.status !== 'ACTIVE') {
            return prev.filter((x) => x._id !== n._id);
          }
          return prev.map((x) => (x._id === n._id ? n : x));
        });
      }
    });
    socket.on('settings:updated', syncNow);
    socket.on('waiter:assignment:changed', (payload) => {
      if (!mounted) return;
      syncNow();
      if (payload?.action === 'ASSIGNED') {
        showToast(`Admin assigned you to Table 0${payload.tableNumber}.`, 'success');
      } else if (payload?.action === 'REMOVED') {
        showToast(`Assignment on Table 0${payload.tableNumber} updated by Admin.`, 'info');
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', syncNow);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    let pollTick = 0;
    const poll = window.setInterval(() => {
      pollTick += 1;
      // 4.5s fallback polling while socket disconnected; 22.5s drift reconcile when live socket active
      if (!socket.connected || pollTick % 5 === 0) {
        syncNow();
      }
    }, 4500);

    return () => {
      mounted = false;
      if (syncTimerId) window.clearTimeout(syncTimerId);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.io.off('reconnect', handleReconnect);
      socket.off('table:updated', syncNow);
      socket.off('table:monitoring:updated', syncNow);
      socket.off('new_order', syncNow);
      socket.off('order:created', syncNow);
      socket.off('order_updated', syncNow);
      socket.off('order:updated', syncNow);
      socket.off('kitchen:order:updated', syncNow);
      socket.off('kitchen:order:removed', syncNow);
      socket.off('waiter:order:served', syncNow);
      socket.off('waiter:order:cancelled', syncNow);
      socket.off('waiter:table:closed', syncNow);
      socket.off('waiter:item:ready');
      socket.off('notification:created');
      socket.off('notification:updated');
      socket.off('settings:updated', syncNow);
      socket.off('waiter:assignment:changed');
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', syncNow);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      socket.disconnect();
      window.clearInterval(poll);
    };
  }, [user, refreshTables, showToast]);

  const login = useCallback(async (waiterId, password) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        adminId: waiterId,
        password,
        expectedRole: 'WAITER',
      }),
    });
    setWaiterToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error
    }
    setWaiterToken('');
    setUser(null);
    setTables([]);
    setCompletedOrdersCount(0);
  }, []);

  const scanQrToken = useCallback(
    async (rawQrInput, overrideAssignment = false) => {
      const result = await apiRequest('/api/waiter/qr/scan', {
        method: 'POST',
        body: JSON.stringify({
          qrValue: rawQrInput,
          overrideAssignment,
        }),
      });
      await refreshTables();
      return result;
    },
    [refreshTables]
  );

  const optimisticAppendOrder = useCallback((tableNum, createdOrder) => {
    if (!createdOrder?._id) return;
    const tblNum = Number(tableNum);
    setTables((prev) =>
      prev.map((t) => {
        if (Number(t.tableNumber) !== tblNum) return t;
        const existing = t.activeOrders || [];
        if (existing.some((o) => String(o._id) === String(createdOrder._id))) {
          return t;
        }
        return {
          ...t,
          isAssignedToMe: true,
          isAuthorizedToday: true,
          activeOrders: [createdOrder, ...existing],
        };
      })
    );
  }, []);

  const markOrderServed = useCallback(
    async (order) => {
      const updated = await apiRequest(`/api/waiter/orders/${order._id}/serve`, {
        method: 'PATCH',
      });
      showToast(`Order ${order.orderCode} marked SERVED.`, 'success');
      refreshTables();
      return updated;
    },
    [refreshTables, showToast]
  );

  const markOrderItemServed = useCallback(
    async (orderId, itemId, quantity = null) => {
      const res = await apiRequest(
        `/api/waiter/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/serve`,
        {
          method: 'PATCH',
          body: JSON.stringify(quantity !== null ? { quantity } : {}),
        }
      );
      const updatedOrd = res?.order;
      const updatedIt = res?.item;
      if (updatedOrd?._id) {
        setTables((prev) =>
          prev.map((t) => ({
            ...t,
            activeOrders: (t.activeOrders || []).map((o) =>
              String(o._id) === String(updatedOrd._id) ? updatedOrd : o
            ),
          }))
        );
      }
      if (updatedIt) {
        showToast(
          `${updatedIt.productName} (${updatedIt.servedQuantity}/${updatedIt.quantity}) marked Served.`,
          'success'
        );
      }
      refreshTables();
      return res;
    },
    [refreshTables, showToast]
  );

  const acknowledgeNotification = useCallback(async (notificationId) => {
    const updated = await apiRequest(
      `/api/notifications/${encodeURIComponent(notificationId)}/acknowledge`,
      { method: 'PATCH' }
    );
    setNotifications((prev) =>
      prev.map((n) => (String(n._id) === String(notificationId) ? { ...n, ...updated } : n))
    );
    return updated;
  }, []);

  const cancelOrder = useCallback(
    async (order, reason) => {
      const cancelled = await apiRequest(`/api/waiter/orders/${order._id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setTables((prev) =>
        prev.map((t) => ({
          ...t,
          activeOrders: (t.activeOrders || []).filter((o) => String(o._id) !== String(order._id)),
        }))
      );
      showToast(`Order ${order.orderCode} cancelled cleanly.`, 'info');
      refreshTables();
      return cancelled;
    },
    [refreshTables, showToast]
  );

  const closeTableSession = useCallback(
    async (tableNumber) => {
      const tblNum = Number(tableNumber);
      const res = await apiRequest(`/api/waiter/tables/${tblNum}/close`, {
        method: 'POST',
      });
      setTables((prev) =>
        prev.map((t) =>
          Number(t.tableNumber) === tblNum
            ? {
                ...t,
                activeOrders: [],
                isAuthorizedToday: true,
              }
            : t
        )
      );
      showToast(
        res?.closedCount > 0
          ? `Closed Table 0${tblNum} session (${res.closedCount} order(s)).`
          : `Closed Table 0${tblNum} session.`,
        'success'
      );
      refreshTables();
      return res;
    },
    [refreshTables, showToast]
  );

  const derivedStats = useMemo(() => {
    const ACTIVE_WAITER_STATUSES = [
      ORDER_STATUS.NEW,
      ORDER_STATUS.PENDING,
      ORDER_STATUS.ACCEPTED,
      ORDER_STATUS.PREPARING,
      ORDER_STATUS.READY,
      ORDER_STATUS.SERVED,
      ORDER_STATUS.COMPLETED,
    ];

    const assignedTables = tables
      .filter((t) => user?.role === 'ADMIN' || t.isAssignedToMe || t.isAuthorizedToday)
      .map((t) => ({
        ...t,
        activeOrders: (t.activeOrders || [])
          .filter((ord) => !ord.sessionClosedAt && ACTIVE_WAITER_STATUSES.includes(ord.orderStatus))
          .map((ord) => ({
            ...ord,
            tableNumber: ord.tableNumber || t.tableNumber,
          }))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      }));

    // Strictly authorized tables unlocked for today's business day
    const authorizedTablesToday = tables.filter(
      (t) => user?.role === 'ADMIN' || t.isAuthorizedToday || t.isAssignedToMe
    );

    // Waiter Home Dashboard shows ONLY scanned tables that currently have active/unpaid orders
    const activeTablesWithOrders = assignedTables
      .filter((t) => t.activeOrders.length > 0)
      .sort((a, b) => Number(a.tableNumber) - Number(b.tableNumber));

    const activeOrders = activeTablesWithOrders
      .flatMap((t) => t.activeOrders)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const readyOrders = activeOrders.filter((o) => o.orderStatus === ORDER_STATUS.READY);
    const readyFoodItems = [];
    for (const ord of activeOrders) {
      (ord.items || []).forEach((it, idx) => {
        const st = deriveOrderItemStatus(it, ord.orderStatus);
        const totalQty = Math.max(1, Number(it.quantity || 1));
        const servedQty = Math.min(totalQty, Math.max(0, Number(it.servedQuantity || 0)));
        const remainingQty = totalQty - servedQty;
        if (st === ITEM_STATUS.READY && remainingQty > 0) {
          readyFoodItems.push({
            key: `${ord._id}-${it.itemId || idx}`,
            orderId: ord._id,
            orderCode: ord.orderCode,
            tableNumber: ord.tableNumber,
            itemId: it.itemId || it.productId || `idx-${idx}`,
            productName: it.productName,
            quantity: totalQty,
            servedQuantity: servedQty,
            remainingQuantity: remainingQty,
            kitchenReadyAt: it.kitchenReadyAt || ord.readyAt || ord.updatedAt || ord.createdAt,
            delayExceeded: Boolean(it.delayExceeded),
            item: it,
          });
        }
      });
    }
    readyFoodItems.sort(
      (a, b) => Date.parse(a.kitchenReadyAt || 0) - Date.parse(b.kitchenReadyAt || 0)
    );

    const activeNotifications = notifications.filter((n) => n.status === 'ACTIVE');

    return {
      assignedTables,
      authorizedTablesToday,
      activeTablesWithOrders,
      activeOrders,
      readyOrders,
      readyFoodItems,
      activeNotifications,
    };
  }, [tables, user, notifications]);

  // Raise "Ready to serve" and new-alert toasts from polled data (works with or without Socket.IO).
  const seenReadyKeysRef = useRef(null);
  const seenNotificationIdsRef = useRef(null);
  useEffect(() => {
    if (!user) {
      seenReadyKeysRef.current = null;
      seenNotificationIdsRef.current = null;
      return;
    }
    if (!lastSyncedAt) return;
    const readyKeys = new Set(derivedStats.readyFoodItems.map((rf) => rf.key));
    const activeNotifs = derivedStats.activeNotifications;
    const notifIds = new Set(activeNotifs.map((n) => n._id));
    if (seenReadyKeysRef.current) {
      derivedStats.readyFoodItems
        .filter((rf) => !seenReadyKeysRef.current.has(rf.key))
        .forEach((rf) => {
          showToast(`${rf.productName} for Table 0${rf.tableNumber} is Ready to serve.`, 'success');
        });
    }
    if (seenNotificationIdsRef.current) {
      activeNotifs
        .filter((n) => n._id && !seenNotificationIdsRef.current.has(n._id))
        .forEach((n) => {
          showToast(n.message || n.title, n.type === 'FOOD_SERVING_DELAY' ? 'error' : 'info');
        });
    }
    seenReadyKeysRef.current = readyKeys;
    seenNotificationIdsRef.current = notifIds;
  }, [user, lastSyncedAt, derivedStats.readyFoodItems, derivedStats.activeNotifications, showToast]);

  const value = {
    user,
    authChecking,
    tables,
    businessDate,
    completedOrdersCount,
    servingDelayThresholdMinutes,
    notifications,
    tablesLoading,
    lastSyncedAt,
    socketConnected,
    toasts,
    showToast,
    dismissToast,
    login,
    logout,
    refreshTables,
    scanQrToken,
    optimisticAppendOrder,
    markOrderServed,
    markOrderItemServed,
    acknowledgeNotification,
    cancelOrder,
    closeTableSession,
    ...derivedStats,
  };

  return <WaiterContext.Provider value={value}>{children}</WaiterContext.Provider>;
}

export function useWaiter() {
  const ctx = useContext(WaiterContext);
  if (!ctx) throw new Error('useWaiter must be used inside WaiterProvider');
  return ctx;
}
