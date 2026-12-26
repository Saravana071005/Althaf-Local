import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isOrderBlockedAvailability } from '@shared/constants/availability.js';
import { TABLE_COUNT } from '@shared/constants/tables.js';
import {
  evaluateProductOffer,
  normalizeCouponCode,
  roundCurrency,
} from '@shared/utils/pricing.js';
import { apiRequest, createRealtimeSocket } from '../api/client';

const OrderingContext = createContext(null);

const SESSION_CART_KEY = 'altaf_ordering_cart_v4';
const SESSION_PREFS_KEY = 'altaf_ordering_prefs_v4';
const SESSION_LOCKED_TABLE_KEY = 'altaf_ordering_locked_table_v4';
const SESSION_SELECTED_TABLE_KEY = 'altaf_ordering_selected_table_v4';
const SESSION_CUSTOMER_QR_TOKEN_KEY = 'altaf_ordering_customer_qr_token_v4';
const SESSION_LAST_ORDER_CODE_KEY = 'altaf_ordering_last_code_v4';
const SESSION_CANCEL_TOKENS_KEY = 'altaf_ordering_cancel_tokens_v4';
const SESSION_COUPON_CODE_KEY = 'altaf_ordering_coupon_code_v4';
const SESSION_CLIENT_REQ_ID_KEY = 'altaf_ordering_client_req_id_v4';

function readSession(key, fallback) {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeSession(key, value) {
  try {
    if (value === null || value === undefined || value === '') {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // ignore storage errors
  }
}

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord-${crypto.randomUUID()}`;
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function saveCancellationTokenForOrder(order, token) {
  if (!order || !token) return;
  const existing = readSession(SESSION_CANCEL_TOKENS_KEY, {});
  const next = { ...(existing && typeof existing === 'object' ? existing : {}) };
  if (order._id) next[order._id] = token;
  if (order.orderCode) next[order.orderCode] = token;
  writeSession(SESSION_CANCEL_TOKENS_KEY, next);
}

function lookupCancellationToken(orderOrId) {
  const stored = readSession(SESSION_CANCEL_TOKENS_KEY, {});
  if (!stored || typeof stored !== 'object') return '';
  if (typeof orderOrId === 'string') return stored[orderOrId] || '';
  if (!orderOrId) return '';
  return stored[orderOrId._id] || stored[orderOrId.orderCode] || '';
}

function isValidTableNum(val) {
  const n = Number(val);
  return Number.isInteger(n) && n >= 1 && n <= Math.max(TABLE_COUNT, 999);
}

export function OrderingProvider({ children }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [publicTables, setPublicTables] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  const [cartEntries, setCartEntries] = useState(() => readSession(SESSION_CART_KEY, []));
  const [itemPrefs, setItemPrefs] = useState(() => readSession(SESSION_PREFS_KEY, {}));
  const [couponCode, setCouponCode] = useState(() => readSession(SESSION_COUPON_CODE_KEY, ''));
  const [couponValidation, setCouponValidation] = useState({
    coupon: null,
    summary: null,
    validating: false,
    error: '',
  });

  const [lockedTable, setLockedTable] = useState(() => {
    const val = readSession(SESSION_LOCKED_TABLE_KEY, null);
    return isValidTableNum(val) ? Number(val) : null;
  });
  const [optionalTable, setOptionalTableState] = useState(() => {
    const val = readSession(SESSION_SELECTED_TABLE_KEY, null);
    return isValidTableNum(val) ? Number(val) : null;
  });
  const [customerQrToken, setCustomerQrToken] = useState(() =>
    readSession(SESSION_CUSTOMER_QR_TOKEN_KEY, '')
  );
  const [customerQrValidation, setCustomerQrValidation] = useState({
    checking: false,
    valid: true,
    status: 'ACTIVE',
    message: '',
  });
  const [lastOrderCode, setLastOrderCode] = useState(() =>
    readSession(SESSION_LAST_ORDER_CODE_KEY, '')
  );
  const [clientRequestId, setClientRequestId] = useState(() => {
    const existing = readSession(SESSION_CLIENT_REQ_ID_KEY, '');
    return existing || createIdempotencyKey();
  });
  const [toasts, setToasts] = useState([]);
  const submitInFlightRef = useRef(false);

  const activeTable = lockedTable || optionalTable || null;

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  useEffect(() => {
    writeSession(SESSION_CART_KEY, cartEntries);
  }, [cartEntries]);

  useEffect(() => {
    writeSession(SESSION_PREFS_KEY, itemPrefs);
  }, [itemPrefs]);

  useEffect(() => {
    writeSession(SESSION_LAST_ORDER_CODE_KEY, lastOrderCode);
  }, [lastOrderCode]);

  useEffect(() => {
    writeSession(SESSION_COUPON_CODE_KEY, couponCode);
  }, [couponCode]);

  useEffect(() => {
    writeSession(SESSION_CLIENT_REQ_ID_KEY, clientRequestId);
  }, [clientRequestId]);

  const loadSharedMenuData = useCallback(async () => {
    try {
      setApiError('');
      const [prodsRes, catsRes, settRes, tblsRes] = await Promise.allSettled([
        apiRequest('/api/products'),
        apiRequest('/api/categories'),
        apiRequest('/api/settings'),
        apiRequest('/api/orders/public-tables'),
      ]);

      if (prodsRes.status === 'fulfilled' && Array.isArray(prodsRes.value)) {
        setProducts(prodsRes.value);
      } else if (prodsRes.status === 'rejected') {
        setApiError(prodsRes.reason?.message || 'Unable to load menu right now.');
      }

      if (catsRes.status === 'fulfilled' && Array.isArray(catsRes.value)) {
        setCategories(catsRes.value);
      }
      if (settRes.status === 'fulfilled' && settRes.value) {
        setSettings(settRes.value);
      }
      if (tblsRes.status === 'fulfilled' && Array.isArray(tblsRes.value)) {
        setPublicTables(tblsRes.value);
      }
    } catch (err) {
      setApiError(err.message || 'Unable to connect to kitchen backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSharedMenuData();
    const socket = createRealtimeSocket();
    socket.on('menu:updated', () => apiRequest('/api/products').then(setProducts).catch(() => {}));
    socket.on('categories:updated', () => apiRequest('/api/categories').then(setCategories).catch(() => {}));
    socket.on('settings:updated', () => apiRequest('/api/settings').then(setSettings).catch(() => {}));
    socket.on('table:updated', (payload) => {
      apiRequest('/api/orders/public-tables').then(setPublicTables).catch(() => {});
      const currentLocked = readSession(SESSION_LOCKED_TABLE_KEY, null);
      if (
        isValidTableNum(currentLocked) &&
        (!payload?.tableNumber || Number(payload.tableNumber) === Number(currentLocked))
      ) {
        const storedCt = readSession(SESSION_CUSTOMER_QR_TOKEN_KEY, '');
        const qs = new URLSearchParams({ table: String(currentLocked) });
        if (storedCt) qs.set('ct', storedCt);
        apiRequest(`/api/orders/dining-qr/validate?${qs.toString()}`)
          .then((res) => {
            setCustomerQrValidation({
              checking: false,
              valid: true,
              status: res?.status || 'ACTIVE',
              message: '',
            });
          })
          .catch((err) => {
            setCustomerQrValidation({
              checking: false,
              valid: false,
              status: err.details?.qrStatus || 'DISABLED',
              message: err.message || 'This dining table QR is currently unavailable.',
            });
          });
      }
    });

    // Only fallback-poll when Socket.IO is disconnected (avoids redundant requests)
    const pollTimer = window.setInterval(() => {
      if (!socket.connected) {
        apiRequest('/api/products').then(setProducts).catch(() => {});
      }
    }, 20000);

    return () => {
      socket.disconnect();
      window.clearInterval(pollTimer);
    };
  }, [loadSharedMenuData]);

  const setOptionalTable = useCallback((tableNum) => {
    const clean = isValidTableNum(tableNum) ? Number(tableNum) : null;
    setOptionalTableState(clean);
    writeSession(SESSION_SELECTED_TABLE_KEY, clean);
  }, []);

  const lockTableFromQr = useCallback((rawTableParam, rawCtParam = '') => {
    const cleanCt = String(rawCtParam || '').trim();
    const parsedIncoming = Number(rawTableParam);
    const existingLocked = readSession(SESSION_LOCKED_TABLE_KEY, null);

    if (cleanCt && isValidTableNum(parsedIncoming)) {
      writeSession(SESSION_LOCKED_TABLE_KEY, parsedIncoming);
      writeSession(SESSION_CUSTOMER_QR_TOKEN_KEY, cleanCt);
      setCustomerQrToken(cleanCt);
      setLockedTable(parsedIncoming);
      return { table: parsedIncoming, ct: cleanCt, tamperedAttempt: false };
    }

    if (isValidTableNum(existingLocked)) {
      const lockedNum = Number(existingLocked);
      setLockedTable(lockedNum);
      return {
        table: lockedNum,
        ct: readSession(SESSION_CUSTOMER_QR_TOKEN_KEY, ''),
        tamperedAttempt:
          rawTableParam !== null &&
          rawTableParam !== '' &&
          isValidTableNum(parsedIncoming) &&
          parsedIncoming !== lockedNum,
      };
    }

    if (rawTableParam !== null && rawTableParam !== '' && isValidTableNum(parsedIncoming)) {
      writeSession(SESSION_LOCKED_TABLE_KEY, parsedIncoming);
      setLockedTable(parsedIncoming);
      return { table: parsedIncoming, ct: cleanCt, tamperedAttempt: false };
    }

    setCustomerQrValidation({ checking: false, valid: true, status: 'ACTIVE', message: '' });
    return { table: null, ct: '', tamperedAttempt: false };
  }, []);

  const verifyCustomerQrStatus = useCallback(async ({ tableNumber = null, ctToken = '' } = {}) => {
    const cleanCt = String(ctToken || '').trim();
    if (!tableNumber && !cleanCt) {
      setCustomerQrValidation({ checking: false, valid: true, status: 'ACTIVE', message: '' });
      return { valid: true };
    }

    setCustomerQrValidation((prev) => ({ ...prev, checking: true }));
    try {
      const qs = new URLSearchParams();
      if (isValidTableNum(tableNumber)) qs.set('table', String(tableNumber));
      if (cleanCt) qs.set('ct', cleanCt);
      const data = await apiRequest(`/api/orders/dining-qr/validate?${qs.toString()}`);
      if (data?.tableNumber && isValidTableNum(data.tableNumber)) {
        writeSession(SESSION_LOCKED_TABLE_KEY, Number(data.tableNumber));
        if (cleanCt) {
          writeSession(SESSION_CUSTOMER_QR_TOKEN_KEY, cleanCt);
          setCustomerQrToken(cleanCt);
        }
        setLockedTable(Number(data.tableNumber));
      }
      setCustomerQrValidation({ checking: false, valid: true, status: 'ACTIVE', message: '' });
      return { valid: true, ...data };
    } catch (err) {
      const qrStatus = err.details?.qrStatus || 'DISABLED';
      if (cleanCt) {
        writeSession(SESSION_CUSTOMER_QR_TOKEN_KEY, null);
        setCustomerQrToken('');
        if (qrStatus === 'REVOKED' || qrStatus === 'INVALID') {
          writeSession(SESSION_LOCKED_TABLE_KEY, null);
          setLockedTable(null);
        }
      }
      setCustomerQrValidation({
        checking: false,
        valid: false,
        status: qrStatus,
        message: err.message || 'This dining table QR code is unavailable.',
      });
      return { valid: false, status: qrStatus, message: err.message };
    }
  }, []);

  const productByIdMap = useMemo(() => {
    const map = new Map();
    for (const p of products) {
      map.set(p._id, p);
      if (p.productId) map.set(p.productId, p);
    }
    return map;
  }, [products]);

  const cartItems = useMemo(() => {
    return cartEntries
      .map((entry) => {
        const live = productByIdMap.get(entry.productMongoId) || productByIdMap.get(entry.productId);
        if (!live) return null;
        const isUnavailable = isOrderBlockedAvailability(live.availability);
        const offerEval = evaluateProductOffer(live);
        return {
          productMongoId: live._id,
          productId: live.productId,
          productName: live.productName,
          originalPrice: offerEval.originalPrice,
          price: offerEval.effectivePrice,
          hasActiveOffer: offerEval.hasActiveOffer,
          offerLabel: offerEval.offerLabel,
          offerSavingsPerUnit: offerEval.offerSavings,
          offerSavingsTotal: roundCurrency(offerEval.offerSavings * entry.quantity),
          imageUrl: live.imageUrl,
          categoryName: live.categoryId?.name || '',
          isVeg: live.isVeg,
          availability: live.availability,
          isUnavailable,
          quantity: entry.quantity,
          originalSubtotal: roundCurrency(offerEval.originalPrice * entry.quantity),
          subtotal: roundCurrency(offerEval.effectivePrice * entry.quantity),
        };
      })
      .filter(Boolean);
  }, [cartEntries, productByIdMap]);

  const cartQuantityMap = useMemo(() => {
    const map = new Map();
    for (const entry of cartEntries) {
      map.set(entry.productMongoId, entry.quantity);
    }
    return map;
  }, [cartEntries]);

  const rotateClientRequestKey = useCallback(() => {
    setClientRequestId(createIdempotencyKey());
  }, []);

  const addToCart = useCallback(
    (product) => {
      if (!product?._id) return false;
      if (isOrderBlockedAvailability(product.availability)) {
        showToast(`${product.productName} is currently unavailable.`, 'warning');
        return false;
      }
      setCartEntries((prev) => {
        const idx = prev.findIndex((i) => i.productMongoId === product._id);
        if (idx >= 0) {
          return prev.map((i, k) => (k === idx ? { ...i, quantity: i.quantity + 1 } : i));
        }
        return [...prev, { productMongoId: product._id, productId: product.productId, quantity: 1 }];
      });
      rotateClientRequestKey();
      return true;
    },
    [rotateClientRequestKey, showToast]
  );

  const updateCartQuantity = useCallback(
    (productMongoId, delta) => {
      setCartEntries((prev) =>
        prev
          .map((i) =>
            i.productMongoId === productMongoId ? { ...i, quantity: i.quantity + delta } : i
          )
          .filter((i) => i.quantity > 0)
      );
      rotateClientRequestKey();
    },
    [rotateClientRequestKey]
  );

  const removeFromCart = useCallback(
    (productMongoId) => {
      setCartEntries((prev) => prev.filter((i) => i.productMongoId !== productMongoId));
      rotateClientRequestKey();
      showToast('Item removed from cart.', 'info');
    },
    [rotateClientRequestKey, showToast]
  );

  const getItemPreference = useCallback(
    (productMongoId) => itemPrefs[productMongoId] || null,
    [itemPrefs]
  );

  const setItemPreference = useCallback((productMongoId, productName, preference) => {
    if (!productMongoId) return;
    const cleanSpice = String(preference?.spiceLevel || '').trim();
    const cleanNote = String(preference?.note || '').trim();
    setItemPrefs((prev) => {
      const next = { ...prev };
      if (!cleanSpice && !cleanNote) {
        delete next[productMongoId];
      } else {
        next[productMongoId] = { productName, spiceLevel: cleanSpice, note: cleanNote };
      }
      return next;
    });
  }, []);

  const compiledNote = useMemo(() => {
    return cartItems
      .map((item) => {
        const pref = itemPrefs[item.productMongoId];
        if (!pref) return '';
        const parts = [pref.spiceLevel, pref.note].filter(Boolean);
        return parts.length ? `${item.productName}: ${parts.join(' • ')}` : '';
      })
      .filter(Boolean)
      .join(' | ');
  }, [cartItems, itemPrefs]);

  const removeCoupon = useCallback(
    ({ silent = false, error = '' } = {}) => {
      setCouponCode('');
      setCouponValidation({ coupon: null, summary: null, validating: false, error });
      if (!silent) showToast('Coupon removed.', 'info');
    },
    [showToast]
  );

  const applyCoupon = useCallback(
    async (rawCode, customerMobile = '') => {
      const code = normalizeCouponCode(rawCode);
      if (!code) throw new Error('Please enter a coupon code.');
      if (cartItems.length === 0) throw new Error('Add items to cart before applying a coupon.');

      setCouponValidation((prev) => ({ ...prev, validating: true, error: '' }));
      try {
        const res = await apiRequest('/api/coupons/validate', {
          method: 'POST',
          body: JSON.stringify({
            couponCode: code,
            customerMobile,
            items: cartItems.map((i) => ({ productId: i.productMongoId, quantity: i.quantity })),
          }),
        });
        setCouponCode(res.coupon.code);
        setCouponValidation({
          coupon: res.coupon,
          summary: res.summary,
          validating: false,
          error: '',
        });
        showToast(`Coupon ${res.coupon.code} applied!`, 'success');
        return res;
      } catch (err) {
        setCouponCode('');
        setCouponValidation({
          coupon: null,
          summary: null,
          validating: false,
          error: err.message || 'Invalid coupon code.',
        });
        throw err;
      }
    },
    [cartItems, showToast]
  );

  const cartSignature = useMemo(
    () => cartItems.map((i) => `${i.productMongoId}:${i.quantity}:${i.price}`).join('|'),
    [cartItems]
  );

  useEffect(() => {
    if (!couponCode) return;
    if (cartItems.length === 0) {
      removeCoupon({ silent: true });
      return;
    }
    let cancelled = false;
    apiRequest('/api/coupons/validate', {
      method: 'POST',
      body: JSON.stringify({
        couponCode,
        items: cartItems.map((i) => ({ productId: i.productMongoId, quantity: i.quantity })),
      }),
    })
      .then((res) => {
        if (!cancelled) {
          setCouponValidation({
            coupon: res.coupon,
            summary: res.summary,
            validating: false,
            error: '',
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          removeCoupon({ silent: true, error: err.message || 'Coupon is no longer valid.' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [couponCode, cartSignature, cartItems, removeCoupon]);

  const pricing = useMemo(() => {
    const totalItems = cartItems.reduce((s, i) => s + i.quantity, 0);
    const originalSubtotalAmount = roundCurrency(
      cartItems.reduce((s, i) => s + i.originalSubtotal, 0)
    );
    const subtotalAmount = roundCurrency(cartItems.reduce((s, i) => s + i.subtotal, 0));
    const productOfferDiscountAmount = roundCurrency(
      Math.max(0, originalSubtotalAmount - subtotalAmount)
    );
    const appliedCoupon = couponValidation.coupon || null;
    const couponDiscountAmount = appliedCoupon
      ? roundCurrency(Math.min(subtotalAmount, couponValidation.summary?.couponDiscountAmount || 0))
      : 0;
    const totalSavingsAmount = roundCurrency(productOfferDiscountAmount + couponDiscountAmount);
    const totalAmount = Math.max(0, roundCurrency(subtotalAmount - couponDiscountAmount));

    return {
      totalItems,
      originalSubtotalAmount,
      productOfferDiscountAmount,
      subtotalAmount,
      appliedCoupon,
      couponDiscountAmount,
      totalSavingsAmount,
      taxAmount: 0,
      totalAmount,
      couponError: couponValidation.error || '',
      couponValidating: Boolean(couponValidation.validating),
    };
  }, [cartItems, couponValidation]);

  const clearCart = useCallback(() => {
    setCartEntries([]);
    setItemPrefs({});
    setCouponCode('');
    setCouponValidation({ coupon: null, summary: null, validating: false, error: '' });
    setClientRequestId(createIdempotencyKey());
  }, []);

  const placeOrder = useCallback(
    async ({
      customerName = '',
      customerMobile = '',
      customerNote = '',
      tableNumber = activeTable,
      couponCode: explicitCoupon,
    } = {}) => {
      if (submitInFlightRef.current) {
        throw new Error('Your order is already being submitted.');
      }
      if (cartItems.length === 0) {
        throw new Error('Your cart is empty.');
      }

      submitInFlightRef.current = true;
      try {
        const resolvedCoupon = normalizeCouponCode(
          explicitCoupon !== undefined ? explicitCoupon : couponCode
        );
        const resolvedTableNum = isValidTableNum(tableNumber) ? Number(tableNumber) : null;
        const storedCt = customerQrToken || readSession(SESSION_CUSTOMER_QR_TOKEN_KEY, '');

        const payload = {
          orderType: 'DINING',
          ...(resolvedTableNum ? { tableNumber: resolvedTableNum } : {}),
          ...(resolvedTableNum && storedCt ? { customerQrToken: storedCt } : {}),
          ...(String(customerName || '').trim()
            ? { customerName: String(customerName).trim() }
            : {}),
          ...(String(customerMobile || '').trim()
            ? { customerMobile: String(customerMobile).trim() }
            : {}),
          ...(String(customerNote || '').trim()
            ? { customerNote: String(customerNote).trim() }
            : {}),
          ...(resolvedCoupon ? { couponCode: resolvedCoupon } : {}),
          clientRequestId,
          privacyAccepted: true,
          items: cartItems.map((i) => ({ product: i.productMongoId, quantity: i.quantity })),
        };

        const created = await apiRequest('/api/orders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        const { cancellationToken, ...order } = created || {};
        if (cancellationToken) {
          saveCancellationTokenForOrder(order, cancellationToken);
        }

        clearCart();
        setLastOrderCode(order.orderCode);
        return order;
      } finally {
        submitInFlightRef.current = false;
      }
    },
    [activeTable, cartItems, clearCart, clientRequestId, couponCode, customerQrToken]
  );

  const getCancellationToken = useCallback(
    (orderOrId) => lookupCancellationToken(orderOrId),
    []
  );

  const cancelCustomerOrder = useCallback(
    async (order) => {
      const cancellationToken = lookupCancellationToken(order);
      if (!cancellationToken) {
        throw new Error('Order cancellation is only available in the session that placed it.');
      }
      const idOrCode = order?._id || order?.orderCode;
      if (!idOrCode) throw new Error('Order identifier is missing.');

      const updated = await apiRequest(`/api/orders/${encodeURIComponent(idOrCode)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ cancellationToken }),
      });
      showToast(`Order ${updated.orderCode} has been cancelled.`, 'info');
      return updated;
    },
    [showToast]
  );

  const value = useMemo(
    () => ({
      products,
      categories,
      publicTables,
      settings,
      loading,
      apiError,
      activeTable,
      lockedTable,
      optionalTable,
      setOptionalTable,
      customerQrValidation,
      lastOrderCode,
      cartItems,
      cartQuantityMap,
      pricing,
      compiledNote,
      toasts,
      dismissToast,
      showToast,
      loadSharedMenuData,
      lockTableFromQr,
      verifyCustomerQrStatus,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      getItemPreference,
      setItemPreference,
      applyCoupon,
      removeCoupon,
      placeOrder,
      getCancellationToken,
      cancelCustomerOrder,
    }),
    [
      products,
      categories,
      publicTables,
      settings,
      loading,
      apiError,
      activeTable,
      lockedTable,
      optionalTable,
      setOptionalTable,
      customerQrValidation,
      lastOrderCode,
      cartItems,
      cartQuantityMap,
      pricing,
      compiledNote,
      toasts,
      dismissToast,
      showToast,
      loadSharedMenuData,
      lockTableFromQr,
      verifyCustomerQrStatus,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      getItemPreference,
      setItemPreference,
      applyCoupon,
      removeCoupon,
      placeOrder,
      getCancellationToken,
      cancelCustomerOrder,
    ]
  );

  return <OrderingContext.Provider value={value}>{children}</OrderingContext.Provider>;
}

export function useOrdering() {
  const ctx = useContext(OrderingContext);
  if (!ctx) throw new Error('useOrdering must be used inside OrderingProvider');
  return ctx;
}
