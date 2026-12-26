import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CHEF_VISIBLE_STATUSES,
  normalizeOrderStatus,
  ORDER_STATUS,
} from '../../../../shared/constants/orderStatus.js';
import {
  apiRequest,
  checkBackendHealth,
  createRealtimeSocket,
  getApiBaseUrl,
  getAuthToken,
  setAuthToken,
  setCustomApiBaseUrl,
} from '../api/client';
import {
  normalizeCategoryName,
  upsertCategorySorted,
} from '../utils/categoryValidation';
import { ORDER_SOURCE, resolveOrderSource } from '../../../../shared/utils/formatters.js';

const AdminContext = createContext(null);

const STATUS_PROGRESSION_RANK = {
  [ORDER_STATUS.NEW]: 1,
  [ORDER_STATUS.PENDING]: 2,
  [ORDER_STATUS.ACCEPTED]: 3,
  [ORDER_STATUS.PREPARING]: 4,
  [ORDER_STATUS.READY]: 5,
  [ORDER_STATUS.SERVED]: 6,
  [ORDER_STATUS.COMPLETED]: 6,
  [ORDER_STATUS.REJECTED]: 7,
  [ORDER_STATUS.CANCELLED]: 7,
};

function normalizeUserRole(role) {
  if (role === 'OWNER' || role === 'ADMIN') return 'ADMIN';
  if (role === 'CHEF') return 'CHEF';
  return role || '';
}

function normalizeIncomingOrder(order) {
  if (!order) return order;
  const orderSource = resolveOrderSource(order);
  const paymentReference = String(
    order.paymentReference ||
      order.transactionId ||
      order.upiTransactionId ||
      order.razorpayPaymentId ||
      order.utrNumber ||
      ''
  ).trim();
  return {
    ...order,
    orderType: order.orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINING',
    orderSource,
    paymentReference,
    orderStatus: normalizeOrderStatus(order.orderStatus, order.paymentStatus),
  };
}

function pickFresherOrder(current, incoming) {
  const next = normalizeIncomingOrder(incoming);
  if (!current) return next;

  const curTime = Date.parse(current.updatedAt || current.createdAt || 0);
  const incTime = Date.parse(next.updatedAt || next.createdAt || 0);
  if (Number.isFinite(curTime) && Number.isFinite(incTime) && incTime !== curTime) {
    return incTime > curTime ? next : current;
  }

  const curPaid = current.paymentStatus === 'PAID' ? 1 : 0;
  const incPaid = next.paymentStatus === 'PAID' ? 1 : 0;
  if (incPaid !== curPaid) {
    return incPaid > curPaid ? next : current;
  }

  const curRank = STATUS_PROGRESSION_RANK[current.orderStatus] || 0;
  const incRank = STATUS_PROGRESSION_RANK[next.orderStatus] || 0;
  return incRank >= curRank ? next : current;
}

function mergeOrdersSnapshot(prevOrders, incomingList) {
  const now = Date.now();
  const prevMap = new Map(prevOrders.map((o) => [o._id, o]));
  const incomingIds = new Set();
  const merged = incomingList.map((inc) => {
    incomingIds.add(inc._id);
    return pickFresherOrder(prevMap.get(inc._id), inc);
  });

  // Preserve freshly received socket orders that may predate an in-flight GET /api/orders response
  for (const prev of prevOrders) {
    if (
      prev?._id &&
      !incomingIds.has(prev._id) &&
      prev._realtimeReceivedAt &&
      now - prev._realtimeReceivedAt < 15000
    ) {
      merged.unshift(prev);
    }
  }

  return merged;
}

function upsertSingleOrder(prevOrders, incomingOrder) {
  const next = normalizeIncomingOrder(incomingOrder);
  const idx = prevOrders.findIndex((o) => o._id === next._id);
  if (idx < 0) {
    return [next, ...prevOrders];
  }
  const fresher = pickFresherOrder(prevOrders[idx], next);
  if (fresher === prevOrders[idx]) return prevOrders;
  return prevOrders.map((o, i) => (i === idx ? fresher : o));
}

export function AdminProvider({ children }) {
  const [apiVersion, setApiVersion] = useState(0);
  const [currentApiUrl, setCurrentApiUrl] = useState(() => getApiBaseUrl());
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [apiError, setApiError] = useState('');
  const [realtimeStatus, setRealtimeStatus] = useState('connecting');
  const [lastSyncedAt, setLastSyncedAt] = useState(null);

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [tables, setTables] = useState([]);
  const [settings, setSettings] = useState(null);
  const [health, setHealth] = useState(null);
  const [chefAccounts, setChefAccounts] = useState([]);
  const [waiterAccounts, setWaiterAccounts] = useState([]);
  const [tableMonitoring, setTableMonitoring] = useState({
    tables: [],
    waiters: [],
    recentEvents: [],
    generatedAt: null,
  });
  const [customerQrData, setCustomerQrData] = useState({
    diningBaseUrl: '',
    qrCodes: [],
  });
  const [customerQrLoading, setCustomerQrLoading] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [customerSummary, setCustomerSummary] = useState({
    totalCustomers: 0,
    totalOrders: 0,
    totalRevenue: 0,
    repeatCustomers: 0,
  });
  const [customerPagination, setCustomerPagination] = useState({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [coupons, setCoupons] = useState([]);
  const [couponSummary, setCouponSummary] = useState({
    totalCoupons: 0,
    activeCoupons: 0,
    expiredCoupons: 0,
    inactiveCoupons: 0,
    totalUsage: 0,
    totalDiscountGiven: 0,
  });
  const [takeawayBills, setTakeawayBills] = useState([]);
  const [adminStaffAccounts, setAdminStaffAccounts] = useState([]);
  const [systemPrinters, setSystemPrinters] = useState([]);
  const [printQueueState, setPrintQueueState] = useState({ jobs: [], pendingCount: 0 });
  const [printerServiceWarning, setPrinterServiceWarning] = useState('');
  const [printerConfig, setPrinterConfigState] = useState(() => {
    try {
      const raw = localStorage.getItem('altaf_takeaway_printer_config');
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore storage errors
    }
    return {
      printerName: '',
      paperWidthMm: 80,
      silentPrint: true,
      autoPrintOnBill: true,
    };
  });
  const [notifications, setNotifications] = useState([]);
  const [toasts, setToasts] = useState([]);
  const ordersPollInFlightRef = useRef(false);
  const orderMutationEpochRef = useRef(0);
  const lastFullSyncAtRef = useRef(0);
  const refreshAllInFlightRef = useRef(null);
  const recentOrderEventsRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const fetchHealth = useCallback(async () => {
    try {
      const data = await apiRequest('/api/health');
      setHealth(data);
    } catch (err) {
      setHealth({ status: 'unreachable', dbConnected: false, error: err.message });
    }
  }, []);

  const refreshAllData = useCallback(async ({ notify = false } = {}) => {
    if (!getAuthToken() || !user) return false;
    if (refreshAllInFlightRef.current && !notify) {
      return refreshAllInFlightRef.current;
    }
    const role = normalizeUserRole(user.role);
    setLoadingData(true);
    setApiError('');

    const runSync = async () => {
      try {
        if (role === 'CHEF') {
          const [kitchenOrds, hlth] = await Promise.all([
            apiRequest('/api/orders/kitchen'),
            apiRequest('/api/health'),
          ]);
          const normalized = kitchenOrds
            .map(normalizeIncomingOrder)
            .filter((o) => CHEF_VISIBLE_STATUSES.includes(o.orderStatus));
          setOrders(normalized);
          setHealth(hlth);
          if (notify) {
            showToast('Kitchen orders synced with MongoDB Atlas.', 'success');
          }
          return true;
        }

        const [
          prods,
          cats,
          ords,
          tbls,
          monitoringData,
          sett,
          hlth,
          notifData,
        ] = await Promise.all([
          apiRequest('/api/products?includeHidden=true'),
          apiRequest('/api/categories'),
          apiRequest('/api/orders'),
          apiRequest('/api/tables'),
          apiRequest('/api/tables/monitoring').catch(() => null),
          apiRequest('/api/settings'),
          apiRequest('/api/health'),
          apiRequest('/api/notifications').catch(() => null),
        ]);
        setProducts(prods);
        setCategories(cats);
        setOrders((prev) => mergeOrdersSnapshot(prev, ords));
        setTables(tbls);
        if (monitoringData) setTableMonitoring(monitoringData);
        if (Array.isArray(notifData?.notifications)) {
          setNotifications(notifData.notifications);
        }
        setSettings(sett);
        setHealth(hlth);
        lastFullSyncAtRef.current = Date.now();
        setLastSyncedAt(new Date().toISOString());
        setLoadingData(false);

        // Load secondary management datasets asynchronously without delaying live order / menu paint
        Promise.all([
          apiRequest('/api/customers').catch(() => null),
          apiRequest('/api/coupons').catch(() => null),
          apiRequest('/api/auth/chefs').catch(() => null),
          apiRequest('/api/auth/waiters').catch(() => null),
          apiRequest('/api/takeaway-bills?limit=50').catch(() => null),
        ]).then(([custData, coupData, chefsList, waitersList, takeawayData]) => {
          if (Array.isArray(chefsList)) setChefAccounts(chefsList);
          if (Array.isArray(waitersList)) setWaiterAccounts(waitersList);
          if (Array.isArray(takeawayData?.bills)) setTakeawayBills(takeawayData.bills);
          if (custData) {
            setCustomers(custData.customers || []);
            setCustomerSummary(
              custData.summary || {
                totalCustomers: 0,
                totalOrders: 0,
                totalRevenue: 0,
                repeatCustomers: 0,
              }
            );
          }
          if (coupData) {
            setCoupons(coupData.coupons || []);
            setCouponSummary(
              coupData.summary || {
                totalCoupons: 0,
                activeCoupons: 0,
                expiredCoupons: 0,
                inactiveCoupons: 0,
                totalUsage: 0,
                totalDiscountGiven: 0,
              }
            );
          }
        });

        if (notify) {
          showToast('Synced orders, menu & staff accounts from MongoDB Atlas.', 'success');
        }
        return true;
      } catch (err) {
        const msg = err.message || 'Unable to sync data from shared MongoDB Atlas backend.';
        setApiError(msg);
        if (notify) {
          showToast(`Sync failed: ${msg}`, 'error');
        }
        return false;
      } finally {
        refreshAllInFlightRef.current = null;
        setLoadingData(false);
      }
    };

    const promise = runSync();
    refreshAllInFlightRef.current = promise;
    return promise;
  }, [user, showToast]);

  const switchBackendUrl = useCallback(
    async (nextUrl) => {
      const updated = await setCustomApiBaseUrl(nextUrl);
      setCurrentApiUrl(updated);
      setAuthToken('');
      setUser(null);
      setApiVersion((v) => v + 1);
      showToast(`Backend server switched to ${updated}`, 'success');
      return updated;
    },
    [showToast]
  );

  const testBackendUrl = useCallback(async (url) => checkBackendHealth(url), []);

  useEffect(() => {
    let active = true;
    const token = getAuthToken();
    fetchHealth();

    if (!token) {
      setAuthChecking(false);
      return undefined;
    }

    apiRequest('/api/auth/me')
      .then((data) => {
        if (!active) return;
        const u = data.user ? { ...data.user, role: normalizeUserRole(data.user.role) } : null;
        setUser(u);
      })
      .catch(() => {
        if (!active) return;
        setAuthToken('');
        setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    return () => {
      active = false;
    };
  }, [fetchHealth, apiVersion]);

  // Role-isolated Socket.IO subscriptions + 4s HTTP polling fallback
  useEffect(() => {
    if (!user) return undefined;
    const role = normalizeUserRole(user.role);
    let mounted = true;
    refreshAllData();

    const socket = createRealtimeSocket();

    if (role === 'CHEF') {
      const pollKitchen = async () => {
        if (ordersPollInFlightRef.current) return;
        ordersPollInFlightRef.current = true;
        try {
          const kitchenOrds = await apiRequest('/api/orders/kitchen');
          if (!mounted) return;
          setOrders(
            kitchenOrds
              .map(normalizeIncomingOrder)
              .filter((o) => CHEF_VISIBLE_STATUSES.includes(o.orderStatus))
          );
        } catch {
          // retain current kitchen queue cleanly on transient poll error
        } finally {
          ordersPollInFlightRef.current = false;
        }
      };

      const handleKitchenOrderUpdated = (payload) => {
        const inc = normalizeIncomingOrder(payload?.order);
        if (!inc || !mounted) return;
        if (!CHEF_VISIBLE_STATUSES.includes(inc.orderStatus)) {
          setOrders((prev) => prev.filter((o) => o._id !== inc._id));
          return;
        }
        setOrders((prev) => {
          const isNewForChef = !prev.some((o) => o._id === inc._id);
          if (isNewForChef) {
            showToast(`New accepted order ${inc.orderCode} ready to cook!`, 'info');
          }
          return upsertSingleOrder(prev, inc);
        });
      };

      const handleKitchenOrderRemoved = (payload) => {
        if (!payload?.orderId || !mounted) return;
        setOrders((prev) => prev.filter((o) => o._id !== payload.orderId));
      };

      let kitchenInitSkippedFirst = false;
      const handleKitchenConnect = () => {
        if (!mounted) return;
        if (!kitchenInitSkippedFirst && Date.now() - lastFullSyncAtRef.current < 3000) {
          kitchenInitSkippedFirst = true;
          return;
        }
        pollKitchen();
      };
      socket.on('connect', handleKitchenConnect);
      socket.on('kitchen:order:updated', handleKitchenOrderUpdated);
      socket.on('kitchen:order:removed', handleKitchenOrderRemoved);

      let kitchenPollTick = 0;
      const kitchenTimer = window.setInterval(() => {
        kitchenPollTick += 1;
        if (!socket.connected || kitchenPollTick % 8 === 0) {
          pollKitchen();
        }
      }, 3000);

      return () => {
        mounted = false;
        socket.off('connect', handleKitchenConnect);
        socket.off('kitchen:order:updated', handleKitchenOrderUpdated);
        socket.off('kitchen:order:removed', handleKitchenOrderRemoved);
        socket.disconnect();
        window.clearInterval(kitchenTimer);
      };
    }

    // ADMIN role listeners & polling
    let tablesTimer = null;
    let ordersTimer = null;
    let productsTimer = null;

    const reloadProducts = () => {
      if (productsTimer) return;
      productsTimer = window.setTimeout(() => {
        productsTimer = null;
        apiRequest('/api/products?includeHidden=true')
          .then((data) => {
            if (mounted) setProducts(data);
          })
          .catch(() => {});
      }, 180);
    };
    const reloadCategories = () =>
      apiRequest('/api/categories')
        .then((data) => {
          if (mounted) setCategories(data);
        })
        .catch(() => {});
    const reloadTables = () => {
      if (tablesTimer) return;
      tablesTimer = window.setTimeout(() => {
        tablesTimer = null;
        Promise.all([
          apiRequest('/api/tables'),
          apiRequest('/api/tables/monitoring').catch(() => null),
        ])
          .then(([data, mon]) => {
            if (!mounted) return;
            if (data) setTables(data);
            if (mon) setTableMonitoring(mon);
          })
          .catch(() => {});
      }, 200);
    };
    const reloadCustomerQrs = () => {
      apiRequest('/api/tables/customer-qr')
        .then((res) => {
          if (mounted && res) {
            setCustomerQrData({
              diningBaseUrl: res.diningBaseUrl || '',
              qrCodes: Array.isArray(res.qrCodes) ? res.qrCodes : [],
            });
          }
        })
        .catch(() => {});
    };
    const runReloadOrdersAndTables = async () => {
      if (ordersPollInFlightRef.current) return;
      ordersPollInFlightRef.current = true;
      const startEpoch = orderMutationEpochRef.current;
      try {
        const [ords, tbls, mon, notifData] = await Promise.all([
          apiRequest('/api/orders'),
          apiRequest('/api/tables'),
          apiRequest('/api/tables/monitoring').catch(() => null),
          apiRequest('/api/notifications').catch(() => null),
        ]);
        if (!mounted) return;
        setOrders((prev) =>
          startEpoch === orderMutationEpochRef.current
            ? mergeOrdersSnapshot(prev, ords)
            : mergeOrdersSnapshot(prev, ords)
        );
        setTables(tbls);
        if (mon) setTableMonitoring(mon);
        if (Array.isArray(notifData?.notifications)) {
          setNotifications(notifData.notifications);
        }
        setLastSyncedAt(new Date().toISOString());
      } catch {
        // retain current state cleanly
      } finally {
        ordersPollInFlightRef.current = false;
      }
    };
    const reloadOrdersAndTables = () => {
      if (ordersTimer) return;
      ordersTimer = window.setTimeout(() => {
        ordersTimer = null;
        if (mounted) runReloadOrdersAndTables();
      }, 180);
    };

    const toastedOrderIds = new Set();

    const isDuplicateOrderSocketEvent = (kind, ord) => {
      if (!ord?._id) return false;
      const now = Date.now();
      const sig = `${kind}:${ord._id}:${ord.orderStatus}:${ord.paymentStatus}:${ord.updatedAt || ''}`;
      const prevAt = recentOrderEventsRef.current.get(sig);
      if (prevAt && now - prevAt < 800) return true;
      recentOrderEventsRef.current.set(sig, now);
      if (recentOrderEventsRef.current.size > 100) {
        const firstKey = recentOrderEventsRef.current.keys().next().value;
        if (firstKey) recentOrderEventsRef.current.delete(firstKey);
      }
      return false;
    };

    const handleOrderCreated = (payload) => {
      if (!mounted) return;
      if (isDuplicateOrderSocketEvent('create', payload?.order)) return;
      orderMutationEpochRef.current += 1;
      if (payload?.order) {
        const stampedOrder = {
          ...payload.order,
          _realtimeReceivedAt: Date.now(),
        };
        setOrders((prev) => upsertSingleOrder(prev, stampedOrder));
        if (stampedOrder.orderType === 'TAKEAWAY') {
          setTakeawayBills((prev) => upsertSingleOrder(prev, stampedOrder));
        }
        reloadTables();
        const oid = String(payload.order._id || payload.order.orderCode || '');
        if (oid && !toastedOrderIds.has(oid)) {
          toastedOrderIds.add(oid);
          const srcLabel =
            resolveOrderSource(stampedOrder) === ORDER_SOURCE.CUSTOMER_ONLINE
              ? 'Customer Online'
              : stampedOrder.orderType === 'TAKEAWAY'
                ? 'Takeaway'
                : 'Dine-In';
          showToast(
            `New ${srcLabel} order ${payload.order.orderCode || ''} received!`.trim(),
            'info'
          );
        }
      } else {
        reloadOrdersAndTables();
        showToast('New customer order received!', 'info');
      }
    };

    const handleOrderUpdated = (payload) => {
      if (!mounted) return;
      if (isDuplicateOrderSocketEvent('update', payload?.order)) return;
      orderMutationEpochRef.current += 1;
      if (payload?.order) {
        const stampedOrder = {
          ...payload.order,
          _realtimeReceivedAt: Date.now(),
        };
        setOrders((prev) => upsertSingleOrder(prev, stampedOrder));
        if (stampedOrder.orderType === 'TAKEAWAY') {
          setTakeawayBills((prev) => upsertSingleOrder(prev, stampedOrder));
        }
        reloadTables();
      } else {
        reloadOrdersAndTables();
      }
    };

    const handleSettingsUpdated = () =>
      apiRequest('/api/settings')
        .then((data) => {
          if (mounted) setSettings(data);
        })
        .catch(() => {});

    const reloadCustomers = () =>
      apiRequest('/api/customers')
        .then((custData) => {
          if (!mounted || !custData) return;
          setCustomers(custData.customers || []);
          setCustomerSummary(
            custData.summary || {
              totalCustomers: 0,
              totalOrders: 0,
              totalRevenue: 0,
              repeatCustomers: 0,
            }
          );
        })
        .catch(() => {});

    const reloadCoupons = () =>
      apiRequest('/api/coupons')
        .then((coupData) => {
          if (!mounted || !coupData) return;
          setCoupons(coupData.coupons || []);
          setCouponSummary(
            coupData.summary || {
              totalCoupons: 0,
              activeCoupons: 0,
              expiredCoupons: 0,
              inactiveCoupons: 0,
              totalUsage: 0,
              totalDiscountGiven: 0,
            }
          );
        })
        .catch(() => {});

    const reloadWaiters = () =>
      apiRequest('/api/auth/waiters')
        .then((list) => {
          if (mounted && Array.isArray(list)) setWaiterAccounts(list);
        })
        .catch(() => {});

    const handleSocketConnect = () => {
      if (!mounted) return;
      setRealtimeStatus('connected');
      if (Date.now() - lastFullSyncAtRef.current > 3000) {
        reloadOrdersAndTables();
        reloadProducts();
      }
    };

    const handleSocketDisconnect = () => {
      if (mounted) setRealtimeStatus('reconnecting');
    };

    const handleSocketReconnect = () => {
      if (!mounted) return;
      setRealtimeStatus('connected');
      reloadOrdersAndTables();
      reloadProducts();
      reloadTables();
    };

    const handleWindowOnline = () => {
      if (!mounted) return;
      reloadOrdersAndTables();
      reloadProducts();
    };

    const handleVisibilityChange = () => {
      if (mounted && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        if (Date.now() - lastFullSyncAtRef.current > 3000) {
          reloadOrdersAndTables();
        }
      }
    };

    const handleNotificationCreated = (payload) => {
      if (!mounted) return;
      const n = payload?.notification;
      if (n?._id) {
        setNotifications((prev) => {
          if (prev.some((x) => x._id === n._id)) {
            return prev.map((x) => (x._id === n._id ? n : x));
          }
          return [n, ...prev];
        });
        showToast(n.message || n.title, n.type === 'FOOD_SERVING_DELAY' ? 'error' : 'info');
      }
      reloadOrdersAndTables();
    };

    const handleNotificationUpdated = (payload) => {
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
    };

    const handleAdminItemReady = (payload) => {
      if (!mounted) return;
      const itemName = payload?.item?.productName || 'Dish';
      const code = payload?.orderCode || '';
      const tbl = payload?.tableNumber ? `Table ${String(payload.tableNumber).padStart(2, '0')} • ` : '';
      showToast(`${tbl}${itemName} is Ready to Serve (${code})`, 'success');
      reloadOrdersAndTables();
    };

    const handleTableReleasedPendingPayment = (payload) => {
      if (!mounted) return;
      const tbl = payload?.tableNumber ? `Table 0${payload.tableNumber}` : 'Table';
      const amt = Number(payload?.session?.pendingAmount || 0);
      showToast(
        `${tbl} released with pending payment (${amt > 0 ? `₹${amt.toFixed(0)}` : 'Unpaid'}). Collect in Table Management.`,
        'warning'
      );
      reloadOrdersAndTables();
      reloadTables();
    };

    const handleTakeawayBillSocket = (payload) => {
      if (!mounted) return;
      const incoming = normalizeIncomingOrder(payload?.bill || payload?.order);
      if (!incoming?._id) return;
      setTakeawayBills((prev) => upsertSingleOrder(prev, incoming));
      setOrders((prev) => upsertSingleOrder(prev, incoming));
    };

    socket.on('connect', handleSocketConnect);
    socket.on('disconnect', handleSocketDisconnect);
    socket.on('connect_error', handleSocketDisconnect);
    socket.io.on('reconnect', handleSocketReconnect);
    socket.on('menu:updated', reloadProducts);
    socket.on('categories:updated', reloadCategories);
    socket.on('new_order', handleOrderCreated);
    socket.on('order:created', handleOrderCreated);
    socket.on('order_updated', handleOrderUpdated);
    socket.on('order:updated', handleOrderUpdated);
    socket.on('takeaway:bill:created', handleTakeawayBillSocket);
    socket.on('takeaway:bill:updated', handleTakeawayBillSocket);
    socket.on('admin:item:ready', handleAdminItemReady);
    socket.on('notification:created', handleNotificationCreated);
    socket.on('notification:updated', handleNotificationUpdated);
    socket.on('table:updated', reloadTables);
    socket.on('table:updated', reloadCustomerQrs);
    socket.on('table:qr:updated', reloadCustomerQrs);
    socket.on('table:monitoring:updated', reloadTables);
    socket.on('table:session:updated', reloadTables);
    socket.on('table:billgroup:updated', reloadOrdersAndTables);
    socket.on('table:released_pending_payment', handleTableReleasedPendingPayment);
    socket.on('staff:updated', reloadWaiters);
    socket.on('settings:updated', handleSettingsUpdated);
    socket.on('customers:updated', reloadCustomers);
    socket.on('coupon:updated', reloadCoupons);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleWindowOnline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    let tickCount = 0;
    const pollTimer = window.setInterval(() => {
      tickCount += 1;
      // 3s fast fallback when disconnected; 24s light drift reconcile when real-time socket connected
      if (!socket.connected || tickCount % 8 === 0) {
        runReloadOrdersAndTables();
      }
      if (tickCount % 16 === 0) {
        reloadProducts();
      }
    }, 3000);

    return () => {
      mounted = false;
      if (tablesTimer) window.clearTimeout(tablesTimer);
      if (ordersTimer) window.clearTimeout(ordersTimer);
      if (productsTimer) window.clearTimeout(productsTimer);
      socket.off('connect', handleSocketConnect);
      socket.off('disconnect', handleSocketDisconnect);
      socket.off('connect_error', handleSocketDisconnect);
      socket.io.off('reconnect', handleSocketReconnect);
      socket.off('menu:updated', reloadProducts);
      socket.off('categories:updated', reloadCategories);
      socket.off('new_order', handleOrderCreated);
      socket.off('order:created', handleOrderCreated);
      socket.off('order_updated', handleOrderUpdated);
      socket.off('order:updated', handleOrderUpdated);
      socket.off('takeaway:bill:created', handleTakeawayBillSocket);
      socket.off('takeaway:bill:updated', handleTakeawayBillSocket);
      socket.off('admin:item:ready', handleAdminItemReady);
      socket.off('notification:created', handleNotificationCreated);
      socket.off('notification:updated', handleNotificationUpdated);
      socket.off('table:updated', reloadTables);
      socket.off('table:updated', reloadCustomerQrs);
      socket.off('table:qr:updated', reloadCustomerQrs);
      socket.off('table:monitoring:updated', reloadTables);
      socket.off('table:session:updated', reloadTables);
      socket.off('table:billgroup:updated', reloadOrdersAndTables);
      socket.off('table:released_pending_payment', handleTableReleasedPendingPayment);
      socket.off('staff:updated', reloadWaiters);
      socket.off('settings:updated', handleSettingsUpdated);
      socket.off('customers:updated', reloadCustomers);
      socket.off('coupon:updated', reloadCoupons);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleWindowOnline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      socket.disconnect();
      window.clearInterval(pollTimer);
    };
  }, [user, refreshAllData, showToast]);

  const login = useCallback(async (adminId, password, expectedRole) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ adminId, password, ...(expectedRole ? { expectedRole } : {}) }),
    });
    const normalized = data.user
      ? { ...data.user, role: normalizeUserRole(data.user.role) }
      : null;
    setAuthToken(data.token);
    setUser(normalized);
    return normalized;
  }, []);

  const setupInitialAccounts = useCallback(async (payload) => {
    const data = await apiRequest('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const normalized = data.user
      ? { ...data.user, role: normalizeUserRole(data.user.role) }
      : null;
    setAuthToken(data.token);
    setUser(normalized);
    return normalized;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken('');
    setUser(null);
    setProducts([]);
    setCategories([]);
    setOrders([]);
    setTables([]);
    setCustomerQrData({ diningBaseUrl: '', qrCodes: [] });
    setChefAccounts([]);
    setWaiterAccounts([]);
    setAdminStaffAccounts([]);
    setTakeawayBills([]);
    setCustomers([]);
    setCustomerSummary({
      totalCustomers: 0,
      totalOrders: 0,
      totalRevenue: 0,
      repeatCustomers: 0,
    });
    setCoupons([]);
    setNotifications([]);
    setCouponSummary({
      totalCoupons: 0,
      activeCoupons: 0,
      expiredCoupons: 0,
      inactiveCoupons: 0,
      totalUsage: 0,
      totalDiscountGiven: 0,
    });
  }, []);

  // Product & Menu Master Control CRUD (Admin only)
  const createProduct = useCallback(
    async (payloadOrFormData) => {
      const isFormData = payloadOrFormData instanceof FormData;
      const created = await apiRequest('/api/products', {
        method: 'POST',
        body: isFormData ? payloadOrFormData : JSON.stringify(payloadOrFormData),
      });
      setProducts((prev) => [created, ...prev]);
      showToast(`Created "${created.productName}" in shared catalog.`, 'success');
      return created;
    },
    [showToast]
  );

  const updateProduct = useCallback(
    async (id, payloadOrFormData) => {
      const isFormData = payloadOrFormData instanceof FormData;
      const updated = await apiRequest(`/api/products/${id}`, {
        method: 'PUT',
        body: isFormData ? payloadOrFormData : JSON.stringify(payloadOrFormData),
      });
      setProducts((prev) => prev.map((p) => (p._id === updated._id ? updated : p)));
      showToast(`Updated "${updated.productName}" across all platforms.`, 'success');
      return updated;
    },
    [showToast]
  );

  const setProductAvailability = useCallback(
    async (id, availability) => {
      const updated = await apiRequest(`/api/products/${id}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ availability }),
      });
      setProducts((prev) => prev.map((p) => (p._id === updated._id ? updated : p)));
      showToast(`${updated.productName} set to ${availability}.`, 'success');
      return updated;
    },
    [showToast]
  );

  const updateProductOffer = useCallback(
    async (id, offerPayload) => {
      const updated = await apiRequest(`/api/products/${id}/offer`, {
        method: 'PUT',
        body: JSON.stringify(offerPayload),
      });
      setProducts((prev) => prev.map((p) => (p._id === updated._id ? updated : p)));
      showToast(
        offerPayload.isActive
          ? `Promotional offer saved for "${updated.productName}".`
          : `Promotional offer removed for "${updated.productName}".`,
        'success'
      );
      return updated;
    },
    [showToast]
  );

  const deleteProduct = useCallback(
    async (id) => {
      await apiRequest(`/api/products/${id}`, { method: 'DELETE' });
      setProducts((prev) => prev.filter((p) => p._id !== id));
      showToast('Product archived from active menu (historical orders preserved).', 'info');
    },
    [showToast]
  );

  const bulkUpdateProducts = useCallback(
    async (action, productIds, payload = {}) => {
      const res = await apiRequest('/api/products/bulk', {
        method: 'POST',
        body: JSON.stringify({ action, productIds, payload }),
      });
      const fresh = await apiRequest('/api/products?includeHidden=true');
      setProducts(fresh);
      showToast(res?.message || `Updated ${productIds.length} product(s).`, 'success');
      return res;
    },
    [showToast]
  );

  // Category CRUD (Admin only)
  const createCategory = useCallback(
    async (nameOrPayload) => {
      const rawPayload =
        typeof nameOrPayload === 'string' ? { name: nameOrPayload } : nameOrPayload || {};
      const cleanName = normalizeCategoryName(rawPayload.name);
      if (!cleanName) {
        throw new Error('Category name is required.');
      }
      const created = await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          ...rawPayload,
          name: cleanName,
        }),
      });
      if (created?._id) {
        setCategories((prev) => upsertCategorySorted(prev, created));
      }
      apiRequest('/api/categories')
        .then((fresh) => {
          if (Array.isArray(fresh)) setCategories(fresh);
        })
        .catch(() => {});
      showToast(`Category "${created.name}" created.`, 'success');
      return created;
    },
    [showToast]
  );

  const renameCategory = useCallback(
    async (id, payloadOrName) => {
      const payload =
        typeof payloadOrName === 'string' ? { name: payloadOrName } : payloadOrName || {};
      const updated = await apiRequest(`/api/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      await Promise.all([
        apiRequest('/api/categories').then(setCategories),
        apiRequest('/api/products?includeHidden=true').then(setProducts),
      ]);
      showToast(`Category "${updated.name}" updated.`, 'success');
      return updated;
    },
    [showToast]
  );

  const deleteCategory = useCallback(
    async (id, reassignToCategoryId = '') => {
      const result = await apiRequest(`/api/categories/${id}`, {
        method: 'DELETE',
        body: JSON.stringify(
          reassignToCategoryId ? { reassignToCategoryId } : {}
        ),
      });
      await Promise.all([
        apiRequest('/api/categories').then(setCategories),
        apiRequest('/api/products?includeHidden=true').then(setProducts),
      ]);
      showToast(result?.message || 'Category deleted.', 'info');
      return result;
    },
    [showToast]
  );

  // Admin Order Status & Billing
  const updateOrderStatus = useCallback(
    async (id, orderStatus, reason = '') => {
      const updated = await apiRequest(`/api/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ orderStatus, ...(reason ? { reason } : {}) }),
      });
      orderMutationEpochRef.current += 1;
      const normalized = normalizeIncomingOrder(updated);
      setOrders((prev) => upsertSingleOrder(prev, normalized));
      apiRequest('/api/tables').then(setTables).catch(() => {});
      showToast(`Order ${normalized.orderCode} updated to ${normalized.orderStatus}.`, 'success');
      return normalized;
    },
    [showToast]
  );

  // Chef & Admin Kitchen Status Transition (ACCEPTED -> PREPARING -> READY)
  const updateKitchenOrderStatus = useCallback(
    async (id, orderStatus) => {
      const updated = await apiRequest(`/api/orders/${id}/kitchen-status`, {
        method: 'PATCH',
        body: JSON.stringify({ orderStatus }),
      });
      orderMutationEpochRef.current += 1;
      const normalized = normalizeIncomingOrder(updated);
      setOrders((prev) => upsertSingleOrder(prev, normalized));
      showToast(`Kitchen updated ${normalized.orderCode} to ${normalized.orderStatus}.`, 'success');
      return normalized;
    },
    [showToast]
  );

  // Per-Item Kitchen Status Update (PENDING -> PREPARING -> READY)
  const updateKitchenOrderItemStatus = useCallback(
    async (orderId, itemId, status) => {
      const res = await apiRequest(
        `/api/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/kitchen-status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }
      );
      orderMutationEpochRef.current += 1;
      const normalized = normalizeIncomingOrder(res?.order);
      if (normalized?._id) {
        setOrders((prev) => upsertSingleOrder(prev, normalized));
      }
      if (res?.item) {
        showToast(`${res.item.productName} marked ${res.item.itemStatus}.`, 'success');
      }
      return res;
    },
    [showToast]
  );

  // Admin Item-level Serve Override
  const markOrderItemServed = useCallback(
    async (orderId, itemId, quantity = null) => {
      const res = await apiRequest(
        `/api/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/serve`,
        {
          method: 'PATCH',
          body: JSON.stringify(quantity !== null ? { quantity } : {}),
        }
      );
      orderMutationEpochRef.current += 1;
      const normalized = normalizeIncomingOrder(res?.order);
      if (normalized?._id) {
        setOrders((prev) => upsertSingleOrder(prev, normalized));
      }
      if (res?.item) {
        showToast(
          `${res.item.productName} served (${res.item.servedQuantity}/${res.item.quantity}).`,
          'success'
        );
      }
      apiRequest('/api/tables').then(setTables).catch(() => {});
      apiRequest('/api/notifications')
        .then((nd) => {
          if (Array.isArray(nd?.notifications)) setNotifications(nd.notifications);
        })
        .catch(() => {});
      return res;
    },
    [showToast]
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

  const markOrderPaid = useCallback(
    async (idOrCode) => {
      const updated = await apiRequest(`/api/billing/${encodeURIComponent(idOrCode)}/payment`, {
        method: 'PATCH',
      });
      orderMutationEpochRef.current += 1;
      const normalized = normalizeIncomingOrder(updated);
      setOrders((prev) => upsertSingleOrder(prev, normalized));
      apiRequest('/api/tables').then(setTables).catch(() => {});
      apiRequest('/api/notifications')
        .then((nd) => {
          if (Array.isArray(nd?.notifications)) setNotifications(nd.notifications);
        })
        .catch(() => {});
      showToast(
        `Payment confirmed for ${normalized.orderCode} (${normalized.orderStatus}).`,
        'success'
      );
      return normalized;
    },
    [showToast]
  );

  const setTableOccupancy = useCallback(
    async (tableNumber, occupancyStatus) => {
      await apiRequest(`/api/tables/${tableNumber}/occupancy`, {
        method: 'PATCH',
        body: JSON.stringify({ occupancyStatus }),
      });
      await apiRequest('/api/tables').then(setTables);
      showToast(`Table ${String(tableNumber).padStart(2, '0')} marked ${occupancyStatus}.`, 'info');
    },
    [showToast]
  );

  const saveSettings = useCallback(
    async (formDataOrObj) => {
      const isFormData = formDataOrObj instanceof FormData;
      const updated = await apiRequest('/api/settings', {
        method: 'PUT',
        body: isFormData ? formDataOrObj : JSON.stringify(formDataOrObj),
      });
      setSettings(updated);
      showToast('Restaurant settings saved.', 'success');
      return updated;
    },
    [showToast]
  );

  // Admin-only Customer Directory & Order History
  const loadCustomers = useCallback(async (search = '', { page = 1, limit = 25 } = {}) => {
    const params = new URLSearchParams();
    if (search && search.trim()) params.set('search', search.trim());
    if (page > 0 && limit > 0) {
      params.set('page', String(page));
      params.set('limit', String(limit));
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    const custData = await apiRequest(`/api/customers${qs}`);
    setCustomers(custData.customers || []);
    setCustomerSummary(
      custData.summary || {
        totalCustomers: 0,
        totalOrders: 0,
        totalRevenue: 0,
        repeatCustomers: 0,
      }
    );
    if (custData.pagination) {
      setCustomerPagination(custData.pagination);
    }
    return custData;
  }, []);

  const updateCustomerDetails = useCallback(
    async (customerId, payload) => {
      const updated = await apiRequest(`/api/customers/${encodeURIComponent(customerId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await loadCustomers('', { page: customerPagination.page, limit: customerPagination.limit });
      showToast(`Updated customer details for ${updated.name}.`, 'success');
      return updated;
    },
    [customerPagination.limit, customerPagination.page, loadCustomers, showToast]
  );

  const deleteCustomerRecord = useCallback(
    async (customerId) => {
      const res = await apiRequest(`/api/customers/${encodeURIComponent(customerId)}`, {
        method: 'DELETE',
      });
      await loadCustomers('', { page: 1, limit: customerPagination.limit });
      showToast(res?.message || 'Customer PII deleted and historical billing anonymized.', 'info');
      return res;
    },
    [customerPagination.limit, loadCustomers, showToast]
  );

  const fetchCustomerHistory = useCallback(async (customerId) => {
    return apiRequest(`/api/customers/${encodeURIComponent(customerId)}/orders`);
  }, []);

  const fetchAllCustomersHistory = useCallback(async () => {
    return apiRequest('/api/customers/export-history');
  }, []);

  // Admin-only Coupon Codes & Promotional Management CRUD
  const loadCoupons = useCallback(async () => {
    const data = await apiRequest('/api/coupons');
    setCoupons(data.coupons || []);
    setCouponSummary(
      data.summary || {
        totalCoupons: 0,
        activeCoupons: 0,
        expiredCoupons: 0,
        inactiveCoupons: 0,
        totalUsage: 0,
        totalDiscountGiven: 0,
      }
    );
    return data;
  }, []);

  const createCoupon = useCallback(
    async (payload) => {
      const created = await apiRequest('/api/coupons', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await loadCoupons();
      showToast(`Coupon "${created.code}" created.`, 'success');
      return created;
    },
    [loadCoupons, showToast]
  );

  const updateCoupon = useCallback(
    async (id, payload) => {
      const updated = await apiRequest(`/api/coupons/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      await loadCoupons();
      showToast(`Coupon "${updated.code}" updated.`, 'success');
      return updated;
    },
    [loadCoupons, showToast]
  );

  const toggleCouponStatus = useCallback(
    async (id, status) => {
      const updated = await apiRequest(`/api/coupons/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadCoupons();
      showToast(`Coupon "${updated.code}" marked ${updated.status}.`, 'success');
      return updated;
    },
    [loadCoupons, showToast]
  );

  const deleteCoupon = useCallback(
    async (id) => {
      await apiRequest(`/api/coupons/${id}`, { method: 'DELETE' });
      await loadCoupons();
      showToast('Coupon deleted.', 'info');
    },
    [loadCoupons, showToast]
  );

  const fetchCouponOrders = useCallback(async (id) => {
    return apiRequest(`/api/coupons/${encodeURIComponent(id)}/orders`);
  }, []);

  // Admin-only Staff & Chef Access CRUD
  const loadChefAccounts = useCallback(async () => {
    const list = await apiRequest('/api/auth/chefs');
    setChefAccounts(list);
    return list;
  }, []);

  const createChefAccount = useCallback(
    async (payload) => {
      const created = await apiRequest('/api/auth/chefs', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setChefAccounts((prev) => [created, ...prev]);
      showToast(`Chef access "${created.adminId}" created.`, 'success');
      return created;
    },
    [showToast]
  );

  const updateChefAccount = useCallback(
    async (id, payload) => {
      const updated = await apiRequest(`/api/auth/chefs/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setChefAccounts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      showToast(`Chef access "${updated.adminId}" updated.`, 'success');
      return updated;
    },
    [showToast]
  );

  const deleteChefAccount = useCallback(
    async (id) => {
      await apiRequest(`/api/auth/chefs/${id}`, { method: 'DELETE' });
      setChefAccounts((prev) => prev.filter((c) => c.id !== id));
      showToast('Chef account removed.', 'info');
    },
    [showToast]
  );

  // Admin-only Waiter Access & Table Monitoring Controls
  const loadWaiterAccounts = useCallback(async () => {
    const list = await apiRequest('/api/auth/waiters');
    setWaiterAccounts(Array.isArray(list) ? list : []);
    return Array.isArray(list) ? list : [];
  }, []);

  const createWaiterAccount = useCallback(
    async (payload) => {
      const normalizedPayload = {
        ...payload,
        waiterId: String(payload?.waiterId || payload?.adminId || '').trim(),
        name: String(payload?.name || '').trim(),
      };
      const created = await apiRequest('/api/auth/waiters', {
        method: 'POST',
        body: JSON.stringify(normalizedPayload),
      });
      await loadWaiterAccounts().catch(() => {
        setWaiterAccounts((prev) => [created, ...prev]);
      });
      showToast(`Waiter "${created.adminId}" saved to MongoDB Atlas.`, 'success');
      return created;
    },
    [loadWaiterAccounts, showToast]
  );

  const updateWaiterAccount = useCallback(
    async (id, payload) => {
      const normalizedPayload = {
        ...payload,
        ...(payload?.waiterId !== undefined ? { waiterId: String(payload.waiterId).trim() } : {}),
        ...(payload?.adminId !== undefined ? { adminId: String(payload.adminId).trim() } : {}),
        ...(payload?.name !== undefined ? { name: String(payload.name).trim() } : {}),
      };
      const updated = await apiRequest(`/api/auth/waiters/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(normalizedPayload),
      });
      await loadWaiterAccounts().catch(() => {
        setWaiterAccounts((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      });
      showToast(`Waiter "${updated.adminId}" saved in MongoDB Atlas.`, 'success');
      return updated;
    },
    [loadWaiterAccounts, showToast]
  );

  const deleteWaiterAccount = useCallback(
    async (id) => {
      await apiRequest(`/api/auth/waiters/${id}`, { method: 'DELETE' });
      await loadWaiterAccounts().catch(() => {
        setWaiterAccounts((prev) => prev.filter((w) => w.id !== id));
      });
      showToast('Waiter account removed from MongoDB Atlas.', 'info');
    },
    [loadWaiterAccounts, showToast]
  );

  const loadTableMonitoring = useCallback(async () => {
    const data = await apiRequest('/api/tables/monitoring');
    setTableMonitoring(data);
    if (Array.isArray(data?.tables)) {
      setTables((prev) => {
        if (!prev.length) return data.tables;
        const byNum = new Map(data.tables.map((t) => [Number(t.tableNumber), t]));
        return prev.map((t) => {
          const upd = byNum.get(Number(t.tableNumber));
          return upd ? { ...t, ...upd } : t;
        });
      });
    }
    return data;
  }, []);

  const assignTableWaiter = useCallback(
    async (tableNumber, { waiterUserId = '', action = 'ASSIGN', notes = '' } = {}) => {
      const data = await apiRequest(`/api/tables/${tableNumber}/assign-waiter`, {
        method: 'POST',
        body: JSON.stringify({ waiterUserId, action, notes }),
      });
      await loadTableMonitoring().catch(() => {});
      showToast(
        data.released
          ? `Released waiter assignment on Table 0${tableNumber}.`
          : `Assigned Table 0${tableNumber} to ${data.table?.assignedWaiterName || 'waiter'}.`,
        'success'
      );
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const changeOwnPassword = useCallback(
    async (currentPassword, newPassword) => {
      await apiRequest('/api/auth/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      showToast('Password updated securely.', 'success');
    },
    [showToast]
  );

  // Authenticated Billing Staff session display name & staff management
  const configureBillingDisplayName = useCallback(
    async (displayName) => {
      const cleaned = String(displayName || '').trim();
      const data = await apiRequest('/api/auth/billing-display-name', {
        method: 'PUT',
        body: JSON.stringify({ displayName: cleaned }),
      });
      setUser((prev) =>
        prev
          ? {
              ...prev,
              billingDisplayName: data.billingDisplayName,
              billingDisplayConfigured: Boolean(data.billingDisplayConfigured),
              sessionId: data.sessionId || prev.sessionId,
            }
          : prev
      );
      showToast(`Billing staff name set to "${data.billingDisplayName}" for this session.`, 'success');
      return data;
    },
    [showToast]
  );

  const loadAdminStaffAccounts = useCallback(async () => {
    const list = await apiRequest('/api/auth/staff');
    const normalized = Array.isArray(list) ? list : [];
    setAdminStaffAccounts(normalized);
    return normalized;
  }, []);

  const createAdminStaffAccount = useCallback(
    async (payload) => {
      const created = await apiRequest('/api/auth/staff', {
        method: 'POST',
        body: JSON.stringify({
          adminId: String(payload?.adminId || '').trim(),
          name: String(payload?.name || '').trim(),
          password: String(payload?.password || ''),
        }),
      });
      await loadAdminStaffAccounts().catch(() => {
        setAdminStaffAccounts((prev) => [created, ...prev]);
      });
      showToast(`Billing staff "${created.adminId}" created.`, 'success');
      return created;
    },
    [loadAdminStaffAccounts, showToast]
  );

  const updateAdminStaffAccount = useCallback(
    async (id, payload) => {
      const updated = await apiRequest(`/api/auth/staff/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await loadAdminStaffAccounts().catch(() => {
        setAdminStaffAccounts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      });
      showToast(`Staff account "${updated.adminId}" updated.`, 'success');
      return updated;
    },
    [loadAdminStaffAccounts, showToast]
  );

  // Takeaway Billing & Sequential Receipt Management
  const fetchTakeawayBills = useCallback(
    async ({ page = 1, limit = 50, search = '', paymentStatus = 'ALL' } = {}) => {
      const params = new URLSearchParams();
      if (page) params.set('page', String(page));
      if (limit) params.set('limit', String(limit));
      if (search && search.trim()) params.set('search', search.trim());
      if (paymentStatus && paymentStatus !== 'ALL') params.set('paymentStatus', paymentStatus);
      const data = await apiRequest(`/api/takeaway-bills?${params.toString()}`);
      if (Array.isArray(data?.bills) && page === 1 && !search && paymentStatus === 'ALL') {
        setTakeawayBills(data.bills);
      }
      return data;
    },
    []
  );

  const createTakeawayBill = useCallback(
    async (payload) => {
      const data = await apiRequest('/api/takeaway-bills', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const bill = data?.bill ? normalizeIncomingOrder(data.bill) : null;
      if (bill) {
        orderMutationEpochRef.current += 1;
        setTakeawayBills((prev) => upsertSingleOrder(prev, bill));
        setOrders((prev) => upsertSingleOrder(prev, bill));
        showToast(
          data.deduplicated
            ? `Loaded existing Takeaway bill ${bill.billNumber || bill.orderCode}.`
            : `Takeaway bill ${bill.billNumber || bill.orderCode} created.`,
          'success'
        );
      }
      return { bill, deduplicated: Boolean(data?.deduplicated) };
    },
    [showToast]
  );

  const markTakeawayBillPaid = useCallback(
    async (billId, { paymentMethod } = {}) => {
      const data = await apiRequest(`/api/takeaway-bills/${encodeURIComponent(billId)}/pay`, {
        method: 'PATCH',
        body: JSON.stringify(paymentMethod ? { paymentMethod } : {}),
      });
      const bill = data?.bill ? normalizeIncomingOrder(data.bill) : null;
      if (bill) {
        orderMutationEpochRef.current += 1;
        setTakeawayBills((prev) => upsertSingleOrder(prev, bill));
        setOrders((prev) => upsertSingleOrder(prev, bill));
        showToast(`Payment confirmed for ${bill.billNumber || bill.orderCode}.`, 'success');
      }
      return bill;
    },
    [showToast]
  );

  const logTakeawayPrintResult = useCallback(
    async (billId, { status, printerName = '', errorMessage = '' }) => {
      const data = await apiRequest(`/api/takeaway-bills/${encodeURIComponent(billId)}/print-log`, {
        method: 'POST',
        body: JSON.stringify({ status, printerName, errorMessage }),
      });
      const bill = data?.bill ? normalizeIncomingOrder(data.bill) : null;
      if (bill) {
        setTakeawayBills((prev) => upsertSingleOrder(prev, bill));
        setOrders((prev) => upsertSingleOrder(prev, bill));
      }
      return bill;
    },
    []
  );

  // Electron Thermal Printer Management (with Web fallback)
  const loadPrinterSetup = useCallback(async () => {
    const bridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
    if (!bridge || typeof bridge.getPrinters !== 'function') {
      return { ok: false, isDesktop: false, printers: [], config: printerConfig };
    }
    const res = await bridge.getPrinters();
    if (res?.printerServiceUnavailable) {
      setPrinterServiceWarning(
        res.error || 'Thermal printer service unavailable; Takeaway billing remains active.'
      );
    } else if (res?.ok) {
      setPrinterServiceWarning('');
    }
    if (Array.isArray(res?.printers)) {
      setSystemPrinters(res.printers);
    }
    if (res?.queue) {
      setPrintQueueState({
        jobs: Array.isArray(res.queue.jobs) ? res.queue.jobs : [],
        pendingCount: Number(res.queue.pendingCount || 0),
      });
    }
    if (res?.config) {
      setPrinterConfigState(res.config);
      try {
        localStorage.setItem('altaf_takeaway_printer_config', JSON.stringify(res.config));
      } catch {
        // ignore storage errors
      }
    }
    return { ...res, isDesktop: true };
  }, [printerConfig]);

  const savePrinterConfig = useCallback(
    async (nextCfg) => {
      const bridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
      const merged = {
        printerName: String(nextCfg?.printerName || '').trim(),
        paperWidthMm: Number(nextCfg?.paperWidthMm) === 58 ? 58 : 80,
        silentPrint: nextCfg?.silentPrint !== undefined ? Boolean(nextCfg.silentPrint) : true,
        autoPrintOnBill:
          nextCfg?.autoPrintOnBill !== undefined ? Boolean(nextCfg.autoPrintOnBill) : true,
      };
      if (bridge && typeof bridge.setPrinterConfig === 'function') {
        const saved = await bridge.setPrinterConfig(merged);
        setPrinterConfigState(saved);
        try {
          localStorage.setItem('altaf_takeaway_printer_config', JSON.stringify(saved));
        } catch {
          // ignore
        }
        showToast('Thermal printer preferences saved.', 'success');
        return saved;
      }
      setPrinterConfigState(merged);
      try {
        localStorage.setItem('altaf_takeaway_printer_config', JSON.stringify(merged));
      } catch {
        // ignore
      }
      showToast('Receipt paper size preference saved.', 'success');
      return merged;
    },
    [showToast]
  );

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
    if (!user || normalizeUserRole(user.role) === 'CHEF') return;
    if (bridge && typeof bridge.getPrinters === 'function') {
      bridge
        .getPrinters()
        .then((res) => {
          if (res?.printerServiceUnavailable) {
            setPrinterServiceWarning(
              res.error || 'Thermal printer service unavailable; Takeaway billing remains active.'
            );
          } else if (res?.ok) {
            setPrinterServiceWarning('');
          }
          if (Array.isArray(res?.printers)) {
            setSystemPrinters(res.printers);
          }
          if (res?.queue) {
            setPrintQueueState({
              jobs: Array.isArray(res.queue.jobs) ? res.queue.jobs : [],
              pendingCount: Number(res.queue.pendingCount || 0),
            });
          }
          if (res?.config) {
            setPrinterConfigState(res.config);
          }
        })
        .catch(() => {});
    } else if (bridge && typeof bridge.getPrinterConfig === 'function') {
      bridge
        .getPrinterConfig()
        .then((cfg) => {
          if (cfg) setPrinterConfigState(cfg);
        })
        .catch(() => {});
    }
  }, [user]);

  const clearPrinterErrorJobs = useCallback(
    async (printerName) => {
      const bridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
      if (!bridge || typeof bridge.clearPrinterErrorJobs !== 'function') {
        return { ok: false, error: 'Spooler queue cleanup requires Windows Desktop EXE.' };
      }
      const res = await bridge.clearPrinterErrorJobs(printerName);
      if (Array.isArray(res?.printers)) {
        setSystemPrinters(res.printers);
      }
      if (res?.ok) {
        showToast(
          res.removed > 0
            ? `Cleared ${res.removed} stuck error job(s) from Windows queue.`
            : 'No stuck error jobs found in queue.',
          res.removed > 0 ? 'success' : 'info'
        );
      } else {
        showToast(res?.error || 'Unable to clear printer queue.', 'error');
      }
      return res;
    },
    [showToast]
  );

  const loggedQueueTransitionsRef = useRef(new Set());

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
    if (!user || normalizeUserRole(user.role) === 'CHEF') return undefined;
    if (!bridge || typeof bridge.onPrintQueueUpdate !== 'function') return undefined;

    const unsubscribe = bridge.onPrintQueueUpdate((payload) => {
      setPrintQueueState({
        jobs: Array.isArray(payload?.jobs) ? payload.jobs : [],
        pendingCount: Number(payload?.pendingCount || 0),
      });

      const job = payload?.changedJob;
      if (!job) return;
      const terminalStates = new Set([
        'PRINTED',
        'FAILED',
        'PRINTER_OFFLINE',
        'PRINTER_DISCONNECTED',
      ]);
      const isPendingSpoolerWarn =
        job.state === 'WAITING_IN_QUEUE' &&
        (job.code === 'SPOOLER_PENDING' || job.code === 'SPOOLER_UNVERIFIED');
      if (!terminalStates.has(job.state) && !isPendingSpoolerWarn) return;

      const sig = `${job.jobId}:${job.state}:${job.code || ''}`;
      if (loggedQueueTransitionsRef.current.has(sig)) return;
      loggedQueueTransitionsRef.current.add(sig);
      if (loggedQueueTransitionsRef.current.size > 200) {
        const first = loggedQueueTransitionsRef.current.values().next().value;
        if (first) loggedQueueTransitionsRef.current.delete(first);
      }

      if (job.billId) {
        logTakeawayPrintResult(job.billId, {
          status: job.state === 'PRINTED' ? 'SUCCESS' : 'FAILED',
          printerName: job.printerName || '',
          errorMessage: job.state === 'PRINTED' ? '' : job.error || 'Printer failed.',
        }).catch(() => {});
      }

      if (job.state === 'PRINTED') {
        showToast(
          `Printed ${job.billNumber || 'receipt'} (${job.durationMs || 0}ms, spooler verified).`,
          'success'
        );
      } else {
        showToast(job.error || `Print issue for ${job.billNumber || 'receipt'}.`, 'error');
      }
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [user, logTakeawayPrintResult, showToast]);

  const closeTableSession = useCallback(
    async (tableNumber, { collectPayment = false, paymentMethod = 'CASH' } = {}) => {
      const data = await apiRequest(`/api/tables/${tableNumber}/close-session`, {
        method: 'POST',
        body: JSON.stringify({ collectPayment, paymentMethod }),
      });
      await Promise.all([
        apiRequest('/api/orders')
          .then((o) => setOrders((prev) => mergeOrdersSnapshot(prev, Array.isArray(o) ? o : [])))
          .catch(() => {}),
        loadTableMonitoring().catch(() => {}),
      ]);
      showToast(`Table 0${tableNumber} closed cleanly and is now Available.`, 'success');
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const settleReleasedSession = useCallback(
    async (sessionId, { paymentMethod = 'CASH' } = {}) => {
      const data = await apiRequest(`/api/tables/sessions/${encodeURIComponent(sessionId)}/settle`, {
        method: 'POST',
        body: JSON.stringify({ paymentMethod }),
      });
      await Promise.all([
        apiRequest('/api/orders')
          .then((o) => setOrders((prev) => mergeOrdersSnapshot(prev, Array.isArray(o) ? o : [])))
          .catch(() => {}),
        loadTableMonitoring().catch(() => {}),
        apiRequest('/api/notifications?status=ACTIVE')
          .then((n) => setNotifications(Array.isArray(n?.notifications) ? n.notifications : []))
          .catch(() => {}),
      ]);
      showToast(
        `Collected payment (${paymentMethod}) & settled released session ${data?.settledSession?.sessionCode || ''}.`,
        'success'
      );
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const fetchTableReleasePasswordStatus = useCallback(async () => {
    return apiRequest('/api/settings/table-release-password/status');
  }, []);

  const updateTableReleasePassword = useCallback(
    async (tableReleasePassword) => {
      const res = await apiRequest('/api/settings/table-release-password', {
        method: 'PUT',
        body: JSON.stringify({ tableReleasePassword }),
      });
      showToast('Admin Table Release Password updated securely.', 'success');
      return res;
    },
    [showToast]
  );

  const updateTableSeats = useCallback(
    async (tableNumber, seatCount) => {
      const data = await apiRequest(`/api/tables/${tableNumber}/seat-count`, {
        method: 'PATCH',
        body: JSON.stringify({ seatCount }),
      });
      await loadTableMonitoring().catch(() => {});
      showToast(`Table 0${tableNumber} updated to ${data.seatCount} seats.`, 'success');
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const createTableBillGroup = useCallback(
    async (tableNumber, { seatIds, groupName = '' } = {}) => {
      const data = await apiRequest(`/api/tables/${tableNumber}/bill-groups`, {
        method: 'POST',
        body: JSON.stringify({ seatIds, groupName }),
      });
      await loadTableMonitoring().catch(() => {});
      showToast(`Created ${data?.billGroup?.groupName || 'Bill Group'} on Table 0${tableNumber}.`, 'success');
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const moveTableSeat = useCallback(
    async (tableNumber, { seatId, fromBillGroupId = '', toBillGroupId, confirmed = true } = {}) => {
      const data = await apiRequest(`/api/tables/${tableNumber}/bill-groups/move-seat`, {
        method: 'POST',
        body: JSON.stringify({ seatId, fromBillGroupId, toBillGroupId, confirmed }),
      });
      await loadTableMonitoring().catch(() => {});
      showToast(
        `Moved Seat ${String(seatId || '').replace(/^S/, '')} to ${data?.toBillGroup?.groupName || 'target bill'}.`,
        'success'
      );
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const payTableBillGroup = useCallback(
    async (tableNumber, billGroupId, { paymentMethod = 'CASH' } = {}) => {
      const data = await apiRequest(
        `/api/tables/${tableNumber}/bill-groups/${encodeURIComponent(billGroupId)}/pay`,
        {
          method: 'POST',
          body: JSON.stringify({ paymentMethod }),
        }
      );
      await Promise.all([
        apiRequest('/api/orders')
          .then((o) => setOrders((prev) => mergeOrdersSnapshot(prev, Array.isArray(o) ? o : [])))
          .catch(() => {}),
        loadTableMonitoring().catch(() => {}),
        apiRequest('/api/notifications?status=ACTIVE')
          .then((n) => setNotifications(Array.isArray(n?.notifications) ? n.notifications : []))
          .catch(() => {}),
      ]);
      const gName = data?.settledBillGroup?.groupName || 'Bill Group';
      showToast(
        data?.canCloseTableNormally
          ? `${gName} marked PAID (${paymentMethod}). All bills settled — Table 0${tableNumber} ready to close!`
          : `${gName} marked PAID (${paymentMethod}). ${data?.remainingUnpaidBillGroups || 0} bill group(s) remaining.`,
        'success'
      );
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const createTable = useCallback(
    async ({ tableNumber, tableName = '', seatCount = 4, description = '', isActive = true }) => {
      const data = await apiRequest('/api/tables', {
        method: 'POST',
        body: JSON.stringify({ tableNumber, tableName, seatCount, description, isActive }),
      });
      await Promise.all([
        apiRequest('/api/tables').then(setTables).catch(() => {}),
        loadTableMonitoring().catch(() => {}),
      ]);
      showToast(`Table ${data.tableNumber} created (${data.capacity || seatCount} seats).`, 'success');
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const updateTable = useCallback(
    async (tableIdOrNum, payload) => {
      const data = await apiRequest(`/api/tables/${encodeURIComponent(tableIdOrNum)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      await loadTableMonitoring().catch(() => {});
      showToast(`Table ${data.tableNumber} updated.`, 'success');
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const deleteTable = useCallback(
    async (tableIdOrNum) => {
      const data = await apiRequest(`/api/tables/${encodeURIComponent(tableIdOrNum)}`, {
        method: 'DELETE',
      });
      await Promise.all([
        apiRequest('/api/tables').then(setTables).catch(() => {}),
        loadTableMonitoring().catch(() => {}),
      ]);
      showToast(`Table ${data.tableNumber} deleted (history preserved).`, 'success');
      return data;
    },
    [loadTableMonitoring, showToast]
  );

  const loadCustomerQrCodes = useCallback(async () => {
    setCustomerQrLoading(true);
    try {
      const data = await apiRequest('/api/tables/customer-qr');
      const next = {
        diningBaseUrl: data?.diningBaseUrl || '',
        qrCodes: Array.isArray(data?.qrCodes) ? data.qrCodes : [],
      };
      setCustomerQrData(next);
      return next;
    } finally {
      setCustomerQrLoading(false);
    }
  }, []);

  const generateTableCustomerQr = useCallback(
    async (tableNumber) => {
      const data = await apiRequest(
        `/api/tables/${encodeURIComponent(tableNumber)}/customer-qr/generate`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      await loadCustomerQrCodes().catch(() => {});
      showToast(
        `Generated Customer QR v${data?.version || 1} for Table ${String(tableNumber).padStart(2, '0')}.`,
        'success'
      );
      return data;
    },
    [loadCustomerQrCodes, showToast]
  );

  const toggleTableCustomerQr = useCallback(
    async (tableNumber, isActive) => {
      const data = await apiRequest(
        `/api/tables/${encodeURIComponent(tableNumber)}/customer-qr/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isActive: Boolean(isActive) }),
        }
      );
      await loadCustomerQrCodes().catch(() => {});
      showToast(
        `Table ${String(tableNumber).padStart(2, '0')} Customer QR ${isActive ? 'enabled' : 'disabled'}.`,
        'success'
      );
      return data;
    },
    [loadCustomerQrCodes, showToast]
  );

  const revokeTableCustomerQr = useCallback(
    async (tableNumber) => {
      const data = await apiRequest(
        `/api/tables/${encodeURIComponent(tableNumber)}/customer-qr/revoke`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      await loadCustomerQrCodes().catch(() => {});
      showToast(
        `Revoked Table ${String(tableNumber).padStart(2, '0')} Customer QR.`,
        'success'
      );
      return data;
    },
    [loadCustomerQrCodes, showToast]
  );

  const runFreshBusinessReset = useCallback(
    async (confirmationText) => {
      const data = await apiRequest('/api/system/fresh-reset', {
        method: 'POST',
        body: JSON.stringify({ confirmReset: true, confirmationText }),
      });
      await refreshAllData().catch(() => {});
      showToast(
        `Fresh business reset complete. Backup saved: ${data?.backup?.fileName || 'verified'}.`,
        'success'
      );
      return data;
    },
    [refreshAllData, showToast]
  );

  const activeNotifications = useMemo(
    () => notifications.filter((n) => n.status === 'ACTIVE'),
    [notifications]
  );

  const value = useMemo(
    () => ({
      user,
      isAdmin: normalizeUserRole(user?.role) === 'ADMIN',
      isChef: normalizeUserRole(user?.role) === 'CHEF',
      authChecking,
      loadingData,
      apiError,
      realtimeStatus,
      lastSyncedAt,
      products,
      categories,
      orders,
      tables,
      settings,
      health,
      chefAccounts,
      waiterAccounts,
      adminStaffAccounts,
      takeawayBills,
      systemPrinters,
      printQueueState,
      printerServiceWarning,
      printerConfig,
      tableMonitoring,
      customerQrData,
      customerQrLoading,
      customers,
      customerSummary,
      customerPagination,
      coupons,
      couponSummary,
      notifications,
      activeNotifications,
      toasts,
      dismissToast,
      showToast,
      login,
      setupInitialAccounts,
      logout,
      refreshAllData,
      fetchHealth,
      createProduct,
      updateProduct,
      setProductAvailability,
      updateProductOffer,
      deleteProduct,
      bulkUpdateProducts,
      createCategory,
      renameCategory,
      deleteCategory,
      updateOrderStatus,
      updateKitchenOrderStatus,
      updateKitchenOrderItemStatus,
      markOrderItemServed,
      acknowledgeNotification,
      markOrderPaid,
      setTableOccupancy,
      saveSettings,
      loadCustomers,
      updateCustomerDetails,
      deleteCustomerRecord,
      fetchCustomerHistory,
      fetchAllCustomersHistory,
      loadCoupons,
      createCoupon,
      updateCoupon,
      toggleCouponStatus,
      deleteCoupon,
      fetchCouponOrders,
      loadChefAccounts,
      createChefAccount,
      updateChefAccount,
      deleteChefAccount,
      loadWaiterAccounts,
      createWaiterAccount,
      updateWaiterAccount,
      deleteWaiterAccount,
      loadTableMonitoring,
      loadCustomerQrCodes,
      generateTableCustomerQr,
      toggleTableCustomerQr,
      revokeTableCustomerQr,
      createTable,
      updateTable,
      deleteTable,
      runFreshBusinessReset,
      assignTableWaiter,
      closeTableSession,
      settleReleasedSession,
      fetchTableReleasePasswordStatus,
      updateTableReleasePassword,
      updateTableSeats,
      createTableBillGroup,
      moveTableSeat,
      payTableBillGroup,
      changeOwnPassword,
      configureBillingDisplayName,
      loadAdminStaffAccounts,
      createAdminStaffAccount,
      updateAdminStaffAccount,
      fetchTakeawayBills,
      createTakeawayBill,
      markTakeawayBillPaid,
      logTakeawayPrintResult,
      loadPrinterSetup,
      savePrinterConfig,
      clearPrinterErrorJobs,
      currentApiUrl,
      switchBackendUrl,
      testBackendUrl,
    }),
    [
      user,
      authChecking,
      loadingData,
      apiError,
      realtimeStatus,
      lastSyncedAt,
      currentApiUrl,
      switchBackendUrl,
      testBackendUrl,
      products,
      categories,
      orders,
      tables,
      tableMonitoring,
      customerQrData,
      customerQrLoading,
      settings,
      health,
      chefAccounts,
      waiterAccounts,
      adminStaffAccounts,
      takeawayBills,
      systemPrinters,
      printQueueState,
      printerServiceWarning,
      printerConfig,
      customers,
      customerSummary,
      customerPagination,
      coupons,
      couponSummary,
      notifications,
      activeNotifications,
      toasts,
      dismissToast,
      showToast,
      login,
      setupInitialAccounts,
      logout,
      refreshAllData,
      fetchHealth,
      createProduct,
      updateProduct,
      setProductAvailability,
      updateProductOffer,
      deleteProduct,
      bulkUpdateProducts,
      createCategory,
      renameCategory,
      deleteCategory,
      updateOrderStatus,
      updateKitchenOrderStatus,
      updateKitchenOrderItemStatus,
      markOrderItemServed,
      acknowledgeNotification,
      markOrderPaid,
      setTableOccupancy,
      saveSettings,
      loadCustomers,
      updateCustomerDetails,
      deleteCustomerRecord,
      fetchCustomerHistory,
      fetchAllCustomersHistory,
      loadCoupons,
      createCoupon,
      updateCoupon,
      toggleCouponStatus,
      deleteCoupon,
      fetchCouponOrders,
      loadChefAccounts,
      createChefAccount,
      updateChefAccount,
      deleteChefAccount,
      loadWaiterAccounts,
      createWaiterAccount,
      updateWaiterAccount,
      deleteWaiterAccount,
      loadTableMonitoring,
      loadCustomerQrCodes,
      generateTableCustomerQr,
      toggleTableCustomerQr,
      revokeTableCustomerQr,
      createTable,
      updateTable,
      deleteTable,
      runFreshBusinessReset,
      assignTableWaiter,
      closeTableSession,
      settleReleasedSession,
      fetchTableReleasePasswordStatus,
      updateTableReleasePassword,
      updateTableSeats,
      createTableBillGroup,
      moveTableSeat,
      payTableBillGroup,
      changeOwnPassword,
      configureBillingDisplayName,
      loadAdminStaffAccounts,
      createAdminStaffAccount,
      updateAdminStaffAccount,
      fetchTakeawayBills,
      createTakeawayBill,
      markTakeawayBillPaid,
      logTakeawayPrintResult,
      loadPrinterSetup,
      savePrinterConfig,
      clearPrinterErrorJobs,
    ]
  );

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used within AdminProvider');
  return ctx;
}
