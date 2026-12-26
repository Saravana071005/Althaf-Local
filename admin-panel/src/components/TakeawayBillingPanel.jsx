import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Minus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Tags,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../../../../shared/constants/payment.js';
import {
  formatCurrency,
  formatOrderDateTime,
  resolveImageUrl,
} from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import { useAdmin } from '../context/AdminContext';
import {
  CATEGORY_MAX_LENGTH,
  validateCategoryNameClient,
} from '../utils/categoryValidation';
import {
  calculateOrderTaxBreakdown,
  formatProductCode,
  fromPaise,
  GST_MODES,
  toPaise,
} from '../utils/takeawayTax';
import {
  buildTestPrintHtml,
  buildThermalReceiptHtml,
  printReceiptHtmlWithBridge,
} from '../utils/thermalReceipt';
import ConfirmDialog from './ConfirmDialog';
import QrCodeDisplay from './QrCodeDisplay';
import { PaymentStatusBadge } from './StatusBadges';
import TakeawayReceiptModal from './TakeawayReceiptModal';

function makeClientRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ta-${crypto.randomUUID()}`;
  }
  return `ta-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function recordTakeawayPerf(patch) {
  if (typeof window === 'undefined') return;
  const cur = window.__ALTAF_TAKEAWAY_PERF__ || {};
  window.__ALTAF_TAKEAWAY_PERF__ = {
    ...cur,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
}

function formatPrintStateBadge(state) {
  switch (state) {
    case 'PRINTED':
      return { label: 'Printed Successfully', cls: 'badge-available' };
    case 'PRINTING':
      return { label: 'Printing...', cls: 'badge-navy' };
    case 'WAITING_IN_QUEUE':
      return { label: 'Waiting in Queue', cls: 'badge-limited' };
    case 'PRINTER_OFFLINE':
      return { label: 'Printer Offline', cls: 'badge-unavailable' };
    case 'PRINTER_DISCONNECTED':
      return { label: 'Printer Disconnected', cls: 'badge-unavailable' };
    case 'FAILED':
      return { label: 'Print Failed', cls: 'badge-unavailable' };
    default:
      return { label: 'Ready to Print', cls: 'badge-available' };
  }
}

const TakeawayProductTile = memo(function TakeawayProductTile({
  product,
  qtyInCart,
  onAdd,
  onDec,
}) {
  const isUnavail = product.availability === AVAILABILITY.UNAVAILABLE;
  return (
    <div
      className={`takeaway-product-card ${isUnavail ? 'takeaway-product-card--unavail' : ''} ${qtyInCart > 0 ? 'takeaway-product-card--selected' : ''}`}
    >
      <div className="takeaway-product-card__top">
        <span className="takeaway-id-pill">ID {product._numCode}</span>
        {qtyInCart > 0 ? (
          <span className="takeaway-incart-pill">×{qtyInCart}</span>
        ) : isUnavail ? (
          <span className="badge badge-unavailable" style={{ fontSize: '0.62rem', padding: '0.08rem 0.36rem' }}>
            Out
          </span>
        ) : product.availability === AVAILABILITY.LIMITED ? (
          <span className="badge badge-limited" style={{ fontSize: '0.62rem', padding: '0.08rem 0.36rem' }}>
            Limited
          </span>
        ) : null}
      </div>

      <div
        className="takeaway-product-card__body"
        onClick={() => !isUnavail && onAdd(product, 1)}
        role="button"
        tabIndex={isUnavail ? -1 : 0}
        onKeyDown={(e) => {
          if (!isUnavail && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onAdd(product, 1);
          }
        }}
      >
        {product._thumb ? (
          <div className="takeaway-product-card__img-wrap">
            <img
              src={product._thumb}
              alt={product.productName}
              className="takeaway-product-card__img"
              loading="lazy"
              decoding="async"
            />
          </div>
        ) : null}
        <div className="takeaway-product-card__title">{product.productName}</div>
        <div className="takeaway-product-card__meta">
          <span>{product.categoryId?.name || 'Menu'}</span>
          <strong>{formatCurrency(product._rate)}</strong>
        </div>
      </div>

      <div className="takeaway-product-card__actions">
        {qtyInCart > 0 ? (
          <div className="takeaway-qty-stepper">
            <button
              type="button"
              className="btn btn-outline btn-sm takeaway-qty-btn"
              onClick={() => onDec(product._id, qtyInCart - 1)}
              aria-label={`Decrease quantity for ${product.productName}`}
            >
              <Minus size={13} />
            </button>
            <span className="takeaway-qty-val">{qtyInCart}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm takeaway-qty-btn"
              disabled={isUnavail}
              onClick={() => onAdd(product, 1)}
              aria-label={`Increase quantity for ${product.productName}`}
            >
              <Plus size={13} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            style={{ width: '100%' }}
            disabled={isUnavail}
            onClick={() => onAdd(product, 1)}
          >
            <Plus size={13} /> Add
          </button>
        )}
      </div>
    </div>
  );
});

export default function TakeawayBillingPanel({ onOpenStaffNameModal }) {
  const {
    user,
    products,
    categories,
    settings,
    takeawayBills,
    printerConfig,
    systemPrinters,
    printQueueState,
    printerServiceWarning,
    fetchTakeawayBills,
    createTakeawayBill,
    markTakeawayBillPaid,
    logTakeawayPrintResult,
    loadPrinterSetup,
    savePrinterConfig,
    clearPrinterErrorJobs,
    createCategory,
    showToast,
  } = useAdmin();

  const [subTab, setSubTab] = useState('pos'); // 'pos' | 'bills' | 'printers'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [addCatModalOpen, setAddCatModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [addCategoryError, setAddCategoryError] = useState('');
  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS.CASH);
  const [submitting, setSubmitting] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [activeReceiptBill, setActiveReceiptBill] = useState(null);
  const [receiptPrintError, setReceiptPrintError] = useState('');
  const [lastSubmittedBill, setLastSubmittedBill] = useState(null); // { bill, mode, localPrintFallbackError }

  // Saved Bills state
  const [billSearch, setBillSearch] = useState('');
  const [billStatusFilter, setBillStatusFilter] = useState('ALL');
  const [loadingBills, setLoadingBills] = useState(false);

  // Printer setup draft
  const [printerDraft, setPrinterDraft] = useState(printerConfig);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [clearingPrinterName, setClearingPrinterName] = useState('');
  const [testingPrint, setTestingPrint] = useState(false);
  const [perfDisplay, setPerfDisplay] = useState(() =>
    typeof window !== 'undefined' ? window.__ALTAF_TAKEAWAY_PERF__ || {} : {}
  );

  const draftRequestIdRef = useRef(makeClientRequestId());
  const searchInputRef = useRef(null);
  const latestQtyInputRef = useRef(null);

  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean(window.__ALTAF_DESKTOP__?.isDesktop);

  useEffect(() => {
    setPrinterDraft(printerConfig);
  }, [printerConfig]);

  useEffect(() => {
    if (selectedCategory !== 'ALL' && !categories.some((c) => c._id === selectedCategory)) {
      setSelectedCategory('ALL');
    }
  }, [categories, selectedCategory]);

  const handleOpenAddCategoryModal = () => {
    setNewCategoryName('');
    setAddCategoryError('');
    setAddCatModalOpen(true);
  };

  const handleSubmitTakeawayCategory = async (e) => {
    e.preventDefault();
    if (addingCategory) return;

    const check = validateCategoryNameClient(newCategoryName, categories);
    if (!check.valid) {
      setAddCategoryError(check.error);
      showToast(check.error, 'warning');
      return;
    }

    setAddCategoryError('');
    setAddingCategory(true);
    try {
      await createCategory(check.cleaned);
      setNewCategoryName('');
      setAddCatModalOpen(false);
    } catch (err) {
      const msg = err?.message || 'Unable to add category.';
      setAddCategoryError(msg);
      showToast(msg, 'error');
    } finally {
      setAddingCategory(false);
    }
  };

  // Pre-index products once per snapshot for <1ms search filtering
  const indexedProducts = useMemo(() => {
    return [...products]
      .sort((a, b) => {
        const aNum = Number(a.productNumber || 999999);
        const bNum = Number(b.productNumber || 999999);
        if (aNum !== bNum) return aNum - bNum;
        return String(a.productName || '').localeCompare(String(b.productName || ''));
      })
      .map((p) => {
        const numCode = formatProductCode(p);
        const rate = Number((p.hasActiveOffer ? p.effectivePrice : p.price) || 0);
        return {
          ...p,
          _numCode: numCode,
          _numVal: Number(p.productNumber || 0),
          _rate: rate,
          _thumb: p.imageUrl ? resolveImageUrl(p.imageUrl, API_BASE_URL) : '',
          _searchText: `${p.productName || ''} ${numCode} ${p.productId || ''} ${p.categoryId?.name || ''}`.toLowerCase(),
        };
      });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const q = searchQuery.trim().toLowerCase();
    const numericQuery = /^\d+$/.test(q) ? Number(q) : null;

    const list = indexedProducts.filter((p) => {
      const catId = p.categoryId?._id || p.categoryId;
      if (selectedCategory !== 'ALL' && catId !== selectedCategory) return false;
      if (!q) return true;
      return p._searchText.includes(q) || (numericQuery !== null && p._numVal === numericQuery);
    });
    if (typeof performance !== 'undefined') {
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      recordTakeawayPerf({ lastSearchMs: ms, catalogSize: indexedProducts.length });
    }
    return list;
  }, [indexedProducts, searchQuery, selectedCategory]);

  const qtyByProductId = useMemo(() => {
    const map = new Map();
    cart.forEach((item) => map.set(item.productId, item.quantity));
    return map;
  }, [cart]);

  const addToCart = useCallback(
    (product, qtyDelta = 1) => {
      if (!product) return;
      if (product.availability === AVAILABILITY.UNAVAILABLE) {
        showToast(`"${product.productName}" is marked Unavailable.`, 'error');
        return;
      }
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      const rate =
        product._rate !== undefined
          ? product._rate
          : Number((product.hasActiveOffer ? product.effectivePrice : product.price) || 0);
      const code = product._numCode || formatProductCode(product);

      setCart((prev) => {
        const existing = prev.find((i) => i.productId === product._id);
        if (existing) {
          return prev.map((i) =>
            i.productId === product._id
              ? { ...i, quantity: Math.min(999, i.quantity + qtyDelta), unitPrice: rate }
              : i
          );
        }
        return [
          ...prev,
          {
            productId: product._id,
            productName: product.productName,
            productNumber: product.productNumber ?? null,
            productNumberCode: code,
            legacyProductId: product.productId || '',
            unitPrice: rate,
            quantity: Math.max(1, qtyDelta),
          },
        ];
      });
      if (typeof performance !== 'undefined') {
        recordTakeawayPerf({
          lastAddToCartMs: Math.round((performance.now() - t0) * 100) / 100,
        });
      }
    },
    [showToast]
  );

  const setItemQty = useCallback((productId, nextQty) => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const q = Math.floor(Number(nextQty));
    if (!Number.isFinite(q) || q <= 0) {
      setCart((prev) => prev.filter((i) => i.productId !== productId));
    } else {
      setCart((prev) =>
        prev.map((i) => (i.productId === productId ? { ...i, quantity: Math.min(999, q) } : i))
      );
    }
    if (typeof performance !== 'undefined') {
      recordTakeawayPerf({
        lastQtyUpdateMs: Math.round((performance.now() - t0) * 100) / 100,
      });
    }
  }, []);

  const handleQuickEnterAdd = (e) => {
    if (e.key !== 'Enter') return;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    e.preventDefault();

    const numericQuery = /^\d+$/.test(q) ? Number(q) : null;
    const exactMatch =
      indexedProducts.find(
        (p) =>
          (numericQuery !== null && p._numVal === numericQuery) ||
          p._numCode.toLowerCase() === q ||
          String(p.productId || '').toLowerCase() === q
      ) || (filteredProducts.length === 1 ? filteredProducts[0] : null);

    if (exactMatch) {
      addToCart(exactMatch, 1);
      setSearchQuery('');
      showToast(`Added #${exactMatch._numCode} ${exactMatch.productName}`, 'info');
    } else if (filteredProducts.length > 0) {
      addToCart(filteredProducts[0], 1);
      showToast(`Added #${filteredProducts[0]._numCode} ${filteredProducts[0].productName}`, 'info');
    }
  };

  const cartSummary = useMemo(() => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const subtotalPaise = cart.reduce(
      (sum, item) => sum + toPaise(item.unitPrice) * Number(item.quantity || 1),
      0
    );
    const subtotalAmount = fromPaise(subtotalPaise);
    const calc = calculateOrderTaxBreakdown({ subtotalAmount, settings });
    const summary = {
      lineCount: cart.length,
      itemCount: cart.reduce((s, i) => s + Number(i.quantity || 0), 0),
      ...calc,
    };
    if (typeof performance !== 'undefined') {
      recordTakeawayPerf({
        lastCalcMs: Math.round((performance.now() - t0) * 100) / 100,
      });
    }
    return summary;
  }, [cart, settings]);

  const clearCartImmediately = useCallback(() => {
    setCart([]);
    setCustomerName('');
    setCustomerMobile('');
    setPaymentMethod(PAYMENT_METHODS.CASH);
    draftRequestIdRef.current = makeClientRequestId();
  }, []);

  const upiQrConfig = useMemo(() => {
    const customImg = settings?.upiQrImageUrl
      ? resolveImageUrl(settings.upiQrImageUrl, API_BASE_URL)
      : '';
    const upiId = String(settings?.upiId || '').trim();
    const merchant = String(settings?.upiMerchantName || settings?.restaurantName || 'ALTHAF FOOD COURT').trim();
    const amount = Number(cartSummary.grandTotalAmount || 0);
    const uri = upiId
      ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchant)}&cu=INR${
          amount > 0 ? `&am=${amount.toFixed(2)}` : ''
        }`
      : '';
    return { customImg, upiId, merchant, uri };
  }, [settings, cartSummary.grandTotalAmount]);

  const headerPrinterStatus = useMemo(() => {
    const queueJobs = Array.isArray(printQueueState?.jobs) ? printQueueState.jobs : [];
    const activePrinting = queueJobs.find((j) => j.state === 'PRINTING');
    if (activePrinting) {
      return {
        state: 'PRINTING',
        label: `Printing ${activePrinting.billNumber || ''}...`,
        cls: 'badge-navy',
      };
    }
    if (Number(printQueueState?.pendingCount || 0) > 0) {
      return {
        state: 'WAITING_IN_QUEUE',
        label: `Waiting in Queue (${printQueueState.pendingCount})`,
        cls: 'badge-limited',
      };
    }
    if (!isElectronDesktop) {
      return { state: 'READY', label: 'Browser Preview', cls: 'badge-silver' };
    }
    if (printerServiceWarning) {
      return { state: 'FAILED', label: 'Printer Warning', cls: 'badge-unavailable' };
    }
    if (systemPrinters.length === 0) {
      return { state: 'PRINTER_DISCONNECTED', label: 'Printer Disconnected', cls: 'badge-unavailable' };
    }

    const savedName = String(printerConfig?.printerName || '').trim();
    const selected = savedName
      ? systemPrinters.find((p) => p.name === savedName)
      : systemPrinters.find((p) => !p.isVirtual && p.isReady) || systemPrinters[0];

    if (savedName && !selected) {
      return { state: 'PRINTER_DISCONNECTED', label: 'Printer Disconnected', cls: 'badge-unavailable' };
    }
    if (selected?.isOffline) {
      return { state: 'PRINTER_OFFLINE', label: 'Printer Offline', cls: 'badge-unavailable' };
    }
    if (selected?.hasError || selected?.isPaused) {
      return {
        state: 'FAILED',
        label: selected.statusLabel || 'Printer Error',
        cls: 'badge-unavailable',
      };
    }

    const lastJob = queueJobs[queueJobs.length - 1];
    if (lastJob && lastJob.completedAt && Date.now() - Date.parse(lastJob.completedAt) < 12000) {
      const badge = formatPrintStateBadge(lastJob.state);
      return { state: lastJob.state, label: `${badge.label}`, cls: badge.cls };
    }

    return {
      state: 'READY',
      label: selected ? `Ready: ${selected.name}` : 'Ready to Print',
      cls: 'badge-available',
    };
  }, [printQueueState, isElectronDesktop, printerServiceWarning, systemPrinters, printerConfig]);

  // Fast non-blocking completion: save bill -> reset cart immediately for next customer -> enqueue print in background!
  const handleCreateBill = useCallback(
    async ({ markAsPaid, shouldPrint }) => {
      if (submitting) return;
      if (cart.length === 0) {
        showToast('Add at least one product to the Takeaway bill first.', 'error');
        return;
      }

      if (!user?.billingDisplayConfigured) {
        showToast('Set your Billing Staff Name for this login session before generating a bill.', 'info');
        onOpenStaffNameModal?.();
        return;
      }

      const trimmedMobile = customerMobile.trim();
      if (trimmedMobile) {
        const digits = trimmedMobile.replace(/\D/g, '');
        if (digits.length < 7) {
          showToast('Enter a valid customer mobile number or leave it blank.', 'error');
          return;
        }
      }

      const tSaveStart = typeof performance !== 'undefined' ? performance.now() : 0;
      setSubmitting(true);
      try {
        const payload = {
          items: cart.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
          customerName: customerName.trim(),
          customerMobile: trimmedMobile,
          paymentMethod,
          markAsPaid: Boolean(markAsPaid),
          clientRequestId: draftRequestIdRef.current,
        };

        const { bill } = await createTakeawayBill(payload);
        if (!bill) {
          throw new Error('Server did not return created Takeaway bill.');
        }

        const billSaveMs =
          typeof performance !== 'undefined'
            ? Math.round((performance.now() - tSaveStart) * 100) / 100
            : 0;
        recordTakeawayPerf({ lastBillSaveMs: billSaveMs });

        // Reset cart & request key immediately so cashier can start next bill without waiting on printer
        clearCartImmediately();
        window.setTimeout(() => {
          searchInputRef.current?.focus();
        }, 10);

        const paperWidthMm = Number(printerConfig?.paperWidthMm) === 58 ? 58 : 80;
        const shouldAutoPrint =
          Boolean(shouldPrint) && (printerConfig?.autoPrintOnBill !== false || !isElectronDesktop);

        if (!shouldAutoPrint) {
          setLastSubmittedBill({ bill, mode: 'saved', localPrintFallbackError: '' });
          return;
        }

        const receiptHtml = buildThermalReceiptHtml({
          bill,
          settings,
          paperWidthMm,
        });

        const tPrintStart = typeof performance !== 'undefined' ? performance.now() : 0;
        if (isElectronDesktop && typeof window.__ALTAF_DESKTOP__?.enqueuePrintJob === 'function') {
          // Non-blocking FIFO background queue enqueue (<5ms): never freezes UI while spooler runs!
          const enq = await printReceiptHtmlWithBridge({
            html: receiptHtml,
            printerName: printerConfig?.printerName || '',
            paperWidthMm,
            silent: printerConfig?.silentPrint ?? true,
            billId: bill._id,
            billNumber: bill.billNumber || bill.orderCode,
            clientPrintKey: `bill-${bill._id}`,
            nonBlocking: true,
          });
          const printEnqueueMs =
            typeof performance !== 'undefined'
              ? Math.round((performance.now() - tPrintStart) * 100) / 100
              : 0;
          recordTakeawayPerf({ lastPrintEnqueueMs: printEnqueueMs });
          setPerfDisplay(window.__ALTAF_TAKEAWAY_PERF__ || {});

          if (!enq?.ok) {
            setLastSubmittedBill({
              bill,
              mode: 'error',
              localPrintFallbackError: enq?.error || 'Could not queue print job.',
            });
            showToast(enq?.error || 'Could not queue print job.', 'error');
          } else {
            setLastSubmittedBill({ bill, mode: 'queued', localPrintFallbackError: '' });
          }
          return;
        }

        // Standard web preview fallback
        const res = await printReceiptHtmlWithBridge({
          html: receiptHtml,
          printerName: printerConfig?.printerName || '',
          paperWidthMm,
          silent: printerConfig?.silentPrint ?? true,
          billId: bill._id,
          billNumber: bill.billNumber || bill.orderCode,
        });
        await logTakeawayPrintResult(bill._id, {
          status: res.ok ? 'SUCCESS' : 'FAILED',
          printerName: res.printerName || '',
          errorMessage: res.ok ? '' : res.error || 'Browser print failed.',
        }).catch(() => {});
        setLastSubmittedBill({
          bill,
          mode: res.ok ? 'printed' : 'error',
          localPrintFallbackError: res.ok ? '' : res.error || 'Print failed.',
        });
      } catch (err) {
        showToast(err.message || 'Failed to create Takeaway bill.', 'error');
      } finally {
        setSubmitting(false);
      }
    },
    [
      submitting,
      cart,
      user?.billingDisplayConfigured,
      customerMobile,
      customerName,
      paymentMethod,
      createTakeawayBill,
      clearCartImmediately,
      printerConfig,
      isElectronDesktop,
      settings,
      logTakeawayPrintResult,
      onOpenStaffNameModal,
      showToast,
    ]
  );

  // Keyboard shortcuts (safe against input typing conflicts!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (subTab !== 'pos' || confirmClearOpen || addCatModalOpen || activeReceiptBill) return;
      if (document.querySelector('.modal-backdrop')) return;

      const targetTag = String(e.target?.tagName || '').toLowerCase();
      const isTypingInInput =
        targetTag === 'input' || targetTag === 'textarea' || targetTag === 'select';

      // Focus search: F2, Alt+F, or '/' (only when not already typing inside a field)
      if (e.key === 'F2' || (e.altKey && e.key.toLowerCase() === 'f') || (e.key === '/' && !isTypingInInput)) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
        return;
      }

      // Focus Qty input: F4 or Alt+Q
      if (e.key === 'F4' || (e.altKey && e.key.toLowerCase() === 'q')) {
        if (latestQtyInputRef.current) {
          e.preventDefault();
          latestQtyInputRef.current.focus();
          latestQtyInputRef.current.select?.();
        }
        return;
      }

      // Payment method toggle: Alt+1 (CASH), Alt+2 (UPI)
      if (e.altKey && e.key === '1') {
        e.preventDefault();
        setPaymentMethod(PAYMENT_METHODS.CASH);
        return;
      }
      if (e.altKey && e.key === '2') {
        e.preventDefault();
        setPaymentMethod(PAYMENT_METHODS.UPI);
        return;
      }

      // Complete & Print Bill: Ctrl+Enter or F9
      if ((e.ctrlKey && e.key === 'Enter') || e.key === 'F9') {
        if (cart.length > 0 && !submitting) {
          e.preventDefault();
          handleCreateBill({ markAsPaid: true, shouldPrint: true });
        }
        return;
      }

      // New Bill / Clear Cart: Alt+N (or Escape when not typing)
      if ((e.altKey && e.key.toLowerCase() === 'n') || (e.key === 'Escape' && !isTypingInInput)) {
        if (cart.length > 0) {
          e.preventDefault();
          setConfirmClearOpen(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subTab, confirmClearOpen, addCatModalOpen, activeReceiptBill, cart.length, submitting, handleCreateBill]);

  const handleOpenSavedBills = async () => {
    setSubTab('bills');
    setLoadingBills(true);
    try {
      await fetchTakeawayBills({ limit: 50 });
    } catch (err) {
      showToast(err.message || 'Unable to load saved Takeaway bills.', 'error');
    } finally {
      setLoadingBills(false);
    }
  };

  const handleOpenPrinterSetup = async () => {
    setSubTab('printers');
    setPerfDisplay(typeof window !== 'undefined' ? window.__ALTAF_TAKEAWAY_PERF__ || {} : {});
    setLoadingPrinters(true);
    try {
      await loadPrinterSetup();
    } catch (err) {
      showToast(err.message || 'Unable to inspect Windows printers.', 'error');
    } finally {
      setLoadingPrinters(false);
    }
  };

  const handleRetryExistingBillPrint = async (bill) => {
    if (!bill) return;
    const paperWidthMm = Number(printerConfig?.paperWidthMm) === 58 ? 58 : 80;
    const html = buildThermalReceiptHtml({ bill, settings, paperWidthMm });
    if (isElectronDesktop && typeof window.__ALTAF_DESKTOP__?.enqueuePrintJob === 'function') {
      const enq = await printReceiptHtmlWithBridge({
        html,
        printerName: printerConfig?.printerName || '',
        paperWidthMm,
        silent: printerConfig?.silentPrint ?? true,
        billId: bill._id,
        billNumber: bill.billNumber || bill.orderCode,
        clientPrintKey: `retry-${bill._id}-${Date.now()}`,
        nonBlocking: true,
      });
      if (!enq?.ok) {
        showToast(enq?.error || 'Could not queue retry print.', 'error');
      } else {
        showToast(`Queued ${bill.billNumber || bill.orderCode} for reprint.`, 'info');
      }
    } else {
      setReceiptPrintError('');
      setActiveReceiptBill(bill);
    }
  };

  const handleTestPrint = async () => {
    if (testingPrint) return;
    setTestingPrint(true);
    try {
      const html = buildTestPrintHtml({
        printerName: printerDraft.printerName || systemPrinters[0]?.name || 'Default Printer',
        paperWidthMm: Number(printerDraft.paperWidthMm) === 58 ? 58 : 80,
        settings,
        billedByName: user?.billingDisplayName || user?.name || 'Admin Staff',
      });
      const res = await printReceiptHtmlWithBridge({
        html,
        printerName: printerDraft.printerName || '',
        paperWidthMm: Number(printerDraft.paperWidthMm) === 58 ? 58 : 80,
        silent: Boolean(printerDraft.silentPrint),
        billNumber: 'TEST-SLIP',
      });
      if (res.ok) {
        showToast(`Test print verified on ${res.printerName || 'printer'} (${res.durationMs || 0}ms).`, 'success');
      } else {
        showToast(res.error || 'Test print failed.', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Test print failed.', 'error');
    } finally {
      setTestingPrint(false);
    }
  };

  const filteredSavedBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return takeawayBills.filter((bill) => {
      if (billStatusFilter !== 'ALL' && bill.paymentStatus !== billStatusFilter) return false;
      if (!q) return true;
      return (
        String(bill.billNumber || '').toLowerCase().includes(q) ||
        String(bill.orderCode || '').toLowerCase().includes(q) ||
        String(bill.customerName || '').toLowerCase().includes(q) ||
        String(bill.customerMobile || '').toLowerCase().includes(q) ||
        String(bill.billedBy?.name || '').toLowerCase().includes(q)
      );
    });
  }, [takeawayBills, billSearch, billStatusFilter]);

  const syncedReceiptBill = useMemo(() => {
    if (!activeReceiptBill) return null;
    return takeawayBills.find((b) => b._id === activeReceiptBill._id) || activeReceiptBill;
  }, [takeawayBills, activeReceiptBill]);

  const latestBannerLiveJob = useMemo(() => {
    if (!lastSubmittedBill?.bill?._id) return null;
    const jobs = Array.isArray(printQueueState?.jobs) ? printQueueState.jobs : [];
    const matches = jobs.filter((j) => j.billId === lastSubmittedBill.bill._id);
    return matches.length > 0 ? matches[matches.length - 1] : null;
  }, [lastSubmittedBill, printQueueState]);

  const latestBannerSummary = useMemo(() => {
    if (!lastSubmittedBill?.bill) return null;
    const bill =
      takeawayBills.find((b) => b._id === lastSubmittedBill.bill._id) || lastSubmittedBill.bill;
    if (latestBannerLiveJob) {
      const s = latestBannerLiveJob.state;
      const isErr =
        s === 'FAILED' || s === 'PRINTER_OFFLINE' || s === 'PRINTER_DISCONNECTED';
      const isPendingWarn = s === 'WAITING_IN_QUEUE' && Boolean(latestBannerLiveJob.error);
      return {
        bill,
        state: s,
        isErr: isErr || isPendingWarn,
        isOk: s === 'PRINTED',
        badge: formatPrintStateBadge(s),
        message: latestBannerLiveJob.error || '',
      };
    }
    const isErr = lastSubmittedBill.mode === 'error' || bill.lastPrintStatus === 'FAILED';
    return {
      bill,
      state: isErr ? 'FAILED' : lastSubmittedBill.mode === 'printed' ? 'PRINTED' : 'READY',
      isErr,
      isOk: lastSubmittedBill.mode === 'printed' || bill.lastPrintStatus === 'SUCCESS',
      badge: isErr
        ? formatPrintStateBadge('FAILED')
        : { label: 'Saved Safely', cls: 'badge-available' },
      message: lastSubmittedBill.localPrintFallbackError || bill.lastPrintError || '',
    };
  }, [lastSubmittedBill, takeawayBills, latestBannerLiveJob]);

  return (
    <div className="takeaway-pos-shell">
      <header className="home-takeaway-panel__header takeaway-pos-header">
        <div className="takeaway-pos-header__left">
          <button
            type="button"
            className="takeaway-title-btn"
            onClick={() => setSubTab('pos')}
            title="Switch to Takeaway Billing Counter"
          >
            <ShoppingBag size={18} />
            <h2 className="home-takeaway-panel__title">Takeaway</h2>
          </button>

          <button
            type="button"
            className={`badge ${user?.billingDisplayConfigured ? 'badge-navy' : 'badge-limited'}`}
            style={{ cursor: 'pointer', border: 'none', gap: 5, fontSize: '0.73rem' }}
            onClick={onOpenStaffNameModal}
            title="Click to update your session Billed By name for Takeaway receipts"
          >
            <UserCheck size={12} />
            <span>
              Billed By: {user?.billingDisplayConfigured ? user.billingDisplayName : 'Set Staff Name'}
            </span>
          </button>

          <button
            type="button"
            className={`badge ${headerPrinterStatus.cls}`}
            style={{ cursor: 'pointer', border: 'none', gap: 5, fontSize: '0.71rem' }}
            onClick={handleOpenPrinterSetup}
            title="Open Printers & Queue status"
          >
            <Printer size={12} />
            <span>{headerPrinterStatus.label}</span>
          </button>

          {settings?.gstEnabled && settings?.gstMode !== GST_MODES.NONE ? (
            <span className="badge badge-silver" style={{ fontSize: '0.7rem' }}>
              GST ({settings.gstMode === GST_MODES.IGST
                ? `IGST ${settings.igstRatePercent}%`
                : `CGST ${settings.cgstRatePercent}% + SGST ${settings.sgstRatePercent}%`})
            </span>
          ) : null}
        </div>

        <nav className="takeaway-subtabs" aria-label="Takeaway Workspace Tabs">
          <button
            type="button"
            className={`filter-pill ${subTab === 'pos' ? 'filter-pill--active' : ''}`}
            onClick={() => setSubTab('pos')}
          >
            POS Billing
          </button>
          <button
            type="button"
            className={`filter-pill ${subTab === 'bills' ? 'filter-pill--active' : ''}`}
            onClick={handleOpenSavedBills}
          >
            Saved Bills ({takeawayBills.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${subTab === 'printers' ? 'filter-pill--active' : ''}`}
            onClick={handleOpenPrinterSetup}
          >
            <Printer size={13} /> Printers
            {Number(printQueueState?.pendingCount || 0) > 0
              ? ` (${printQueueState.pendingCount})`
              : ''}
          </button>
        </nav>
      </header>

      <div className="home-takeaway-panel__workspace takeaway-pos-workspace">
        {printerServiceWarning ? (
          <div
            style={{
              marginBottom: '0.65rem',
              padding: '0.55rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              background: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#92400e',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
            role="status"
          >
            <AlertTriangle size={15} />
            <span>{printerServiceWarning}</span>
          </div>
        ) : null}

        {subTab === 'pos' ? (
          <div className="takeaway-pos-grid">
            {/* LEFT: PRODUCT SELECTION */}
            <div className="takeaway-catalog-col">
              <div className="takeaway-search-row">
                <div className="search-input-wrap" style={{ flex: 1, maxWidth: 'none' }}>
                  <Search size={15} className="search-input-wrap__icon" />
                  <input
                    ref={searchInputRef}
                    id="takeaway-product-search"
                    type="search"
                    className="input-field search-input-wrap__input"
                    placeholder="F2 / Type ID (001 or 1) + Enter, or dish name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={handleQuickEnterAdd}
                  />
                </div>
              </div>

              <div className="takeaway-cat-bar">
                <div className="takeaway-cat-pills" role="tablist" aria-label="Product Categories">
                  <button
                    type="button"
                    className={`filter-pill ${selectedCategory === 'ALL' ? 'filter-pill--active' : ''}`}
                    onClick={() => setSelectedCategory('ALL')}
                  >
                    All ({indexedProducts.length})
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat._id}
                      type="button"
                      className={`filter-pill ${selectedCategory === cat._id ? 'filter-pill--active' : ''}`}
                      onClick={() => setSelectedCategory(cat._id)}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  id="takeaway-add-category-btn"
                  className="btn btn-outline btn-sm takeaway-add-cat-btn"
                  onClick={handleOpenAddCategoryModal}
                  title="Add a new Product Category"
                >
                  <Plus size={13} /> Add Category
                </button>
              </div>

              <div className="takeaway-product-grid">
                {filteredProducts.length === 0 ? (
                  <div className="takeaway-empty-box">
                    No matching products found. Add products or clear the search filter.
                  </div>
                ) : (
                  filteredProducts.map((product) => (
                    <TakeawayProductTile
                      key={product._id}
                      product={product}
                      qtyInCart={qtyByProductId.get(product._id) || 0}
                      onAdd={addToCart}
                      onDec={setItemQty}
                    />
                  ))
                )}
              </div>
            </div>

            {/* RIGHT: SIMPLIFIED CART TABLE, PAYMENT & INSTANT CHECKOUT */}
            <aside className="takeaway-cart-col" aria-label="Current Takeaway Bill">
              {latestBannerSummary ? (
                <div
                  className={`takeaway-last-bill-banner ${
                    latestBannerSummary.isErr
                      ? 'takeaway-last-bill-banner--err'
                      : 'takeaway-last-bill-banner--ok'
                  }`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong>
                        {latestBannerSummary.bill.billNumber || latestBannerSummary.bill.orderCode} •{' '}
                        {formatCurrency(latestBannerSummary.bill.totalAmount)}
                      </strong>
                      <span className={`badge ${latestBannerSummary.badge.cls}`} style={{ fontSize: '0.66rem', padding: '0.08rem 0.4rem' }}>
                        {latestBannerSummary.badge.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0.1rem 0.3rem' }}
                      onClick={() => setLastSubmittedBill(null)}
                      aria-label="Dismiss status banner"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  {latestBannerSummary.message ? (
                    <div style={{ fontSize: '0.73rem', marginTop: 3 }}>{latestBannerSummary.message}</div>
                  ) : null}
                  <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    {latestBannerSummary.isErr ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleRetryExistingBillPrint(latestBannerSummary.bill)}
                      >
                        <RefreshCw size={12} /> Retry Print
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setReceiptPrintError(latestBannerSummary.message || '');
                        setActiveReceiptBill(latestBannerSummary.bill);
                      }}
                    >
                      <Receipt size={12} /> Receipt
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Straightforward Billing Table: Product | Qty | Rate | Amount | Action */}
              <div className="takeaway-cart-table-wrap">
                {cart.length === 0 ? (
                  <div className="takeaway-empty-box" style={{ minHeight: 132 }}>
                    Cart empty. Click any dish or press F2 → ID + Enter to add items cleanly.
                  </div>
                ) : (
                  <table className="takeaway-cart-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th className="num">Qty</th>
                        <th className="num">Rate</th>
                        <th className="num">Amount</th>
                        <th className="act">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cart.map((item, idx) => {
                        const lineTotal = fromPaise(toPaise(item.unitPrice) * item.quantity);
                        const isLast = idx === cart.length - 1;
                        return (
                          <tr key={item.productId}>
                            <td className="prod-cell">
                              <div className="prod-cell__name">
                                <code>{item.productNumberCode}</code> {item.productName}
                              </div>
                            </td>
                            <td className="num">
                              <div className="takeaway-table-qty">
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm takeaway-qty-btn"
                                  onClick={() => setItemQty(item.productId, item.quantity - 1)}
                                  aria-label={`Decrease ${item.productName}`}
                                >
                                  <Minus size={11} />
                                </button>
                                <input
                                  ref={isLast ? latestQtyInputRef : null}
                                  type="number"
                                  min="1"
                                  max="999"
                                  className="input-field takeaway-qty-input"
                                  value={item.quantity}
                                  onChange={(e) => setItemQty(item.productId, e.target.value)}
                                  aria-label={`Quantity for ${item.productName}`}
                                />
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm takeaway-qty-btn"
                                  onClick={() => setItemQty(item.productId, item.quantity + 1)}
                                  aria-label={`Increase ${item.productName}`}
                                >
                                  <Plus size={11} />
                                </button>
                              </div>
                            </td>
                            <td className="num muted">{formatCurrency(item.unitPrice)}</td>
                            <td className="num amt">{formatCurrency(lineTotal)}</td>
                            <td className="act">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm takeaway-remove-btn"
                                onClick={() => setItemQty(item.productId, 0)}
                                aria-label={`Remove ${item.productName}`}
                                title="Remove item"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="takeaway-customer-box">
                <div className="takeaway-customer-inputs">
                  <input
                    type="text"
                    className="input-field"
                    style={{ padding: '0.34rem 0.55rem', fontSize: '0.78rem' }}
                    placeholder="Customer Name (Optional)"
                    maxLength={80}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                  <input
                    type="tel"
                    className="input-field"
                    style={{ padding: '0.34rem 0.55rem', fontSize: '0.78rem' }}
                    placeholder="Mobile (Optional)"
                    maxLength={20}
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                  />
                </div>
              </div>

              {/* Order Summary */}
              <div className="takeaway-totals-box">
                <div className="takeaway-totals-row">
                  <span>Items ({cartSummary.itemCount}) • Subtotal</span>
                  <strong>{formatCurrency(cartSummary.subtotalAmount)}</strong>
                </div>

                {cartSummary.taxBreakdown.gstEnabled && cartSummary.taxBreakdown.gstMode === GST_MODES.CGST_SGST ? (
                  <>
                    <div className="takeaway-totals-row">
                      <span>CGST ({cartSummary.taxBreakdown.cgstRatePercent}%)</span>
                      <span>{formatCurrency(cartSummary.taxBreakdown.cgstAmount)}</span>
                    </div>
                    <div className="takeaway-totals-row">
                      <span>SGST ({cartSummary.taxBreakdown.sgstRatePercent}%)</span>
                      <span>{formatCurrency(cartSummary.taxBreakdown.sgstAmount)}</span>
                    </div>
                    <div className="takeaway-totals-row">
                      <span>Total Tax</span>
                      <strong>{formatCurrency(cartSummary.taxAmount)}</strong>
                    </div>
                  </>
                ) : null}

                {cartSummary.taxBreakdown.gstEnabled && cartSummary.taxBreakdown.gstMode === GST_MODES.IGST ? (
                  <>
                    <div className="takeaway-totals-row">
                      <span>IGST ({cartSummary.taxBreakdown.igstRatePercent}%)</span>
                      <span>{formatCurrency(cartSummary.taxBreakdown.igstAmount)}</span>
                    </div>
                    <div className="takeaway-totals-row">
                      <span>Total Tax</span>
                      <strong>{formatCurrency(cartSummary.taxAmount)}</strong>
                    </div>
                  </>
                ) : null}

                <div className="takeaway-totals-grand">
                  <span>Grand Total</span>
                  <span>{formatCurrency(cartSummary.grandTotalAmount)}</span>
                </div>

                {/* Clear Cash & UPI Payment Selector */}
                <div className="takeaway-pay-methods" role="group" aria-label="Payment Method">
                  <button
                    type="button"
                    className={`takeaway-pay-btn ${paymentMethod === PAYMENT_METHODS.CASH ? 'takeaway-pay-btn--active' : ''}`}
                    onClick={() => setPaymentMethod(PAYMENT_METHODS.CASH)}
                    aria-pressed={paymentMethod === PAYMENT_METHODS.CASH}
                  >
                    <Banknote size={15} />
                    <span>CASH {paymentMethod === PAYMENT_METHODS.CASH ? '✓' : ''}</span>
                  </button>
                  <button
                    type="button"
                    className={`takeaway-pay-btn ${paymentMethod === PAYMENT_METHODS.UPI ? 'takeaway-pay-btn--active' : ''}`}
                    onClick={() => setPaymentMethod(PAYMENT_METHODS.UPI)}
                    aria-pressed={paymentMethod === PAYMENT_METHODS.UPI}
                  >
                    <QrCode size={15} />
                    <span>UPI {paymentMethod === PAYMENT_METHODS.UPI ? '✓' : ''}</span>
                  </button>
                </div>

                {paymentMethod === PAYMENT_METHODS.UPI ? (
                  <div className="takeaway-upi-panel">
                    {upiQrConfig.customImg ? (
                      <img
                        src={upiQrConfig.customImg}
                        alt="Store UPI QR"
                        className="takeaway-upi-panel__qr"
                      />
                    ) : upiQrConfig.uri ? (
                      <QrCodeDisplay value={upiQrConfig.uri} size={86} alt="Takeaway UPI QR" />
                    ) : null}
                    <div className="takeaway-upi-panel__info">
                      <strong>UPI Payment Selected</strong>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                        {upiQrConfig.upiId
                          ? `UPI ID: ${upiQrConfig.upiId}`
                          : 'Configure UPI ID/QR in Settings if needed.'}
                      </div>
                      <div style={{ fontSize: '0.71rem', color: '#92400e', fontWeight: 600 }}>
                        Verify customer transfer before marking Paid.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="takeaway-cash-hint">
                    <span>Selected Payment: <strong>CASH</strong></span>
                    <span className="takeaway-kbd-hint">Ctrl+Enter: Pay &amp; Print • F4: Qty</span>
                  </div>
                )}

                <div className="takeaway-checkout-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={cart.length === 0 || submitting}
                    onClick={() => setConfirmClearOpen(true)}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={cart.length === 0 || submitting}
                    onClick={() => handleCreateBill({ markAsPaid: false, shouldPrint: false })}
                  >
                    Save Pending
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={cart.length === 0 || submitting}
                    onClick={() => handleCreateBill({ markAsPaid: true, shouldPrint: true })}
                  >
                    <Printer size={15} />
                    {submitting
                      ? 'Saving Bill...'
                      : printerConfig?.autoPrintOnBill === false && isElectronDesktop
                        ? `Complete Bill (${paymentMethod})`
                        : `Complete & Print (${paymentMethod})`}
                  </button>
                </div>
              </div>
            </aside>
          </div>
        ) : null}

        {subTab === 'bills' ? (
          <div className="takeaway-bills-tab">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="availability-pills">
                {[
                  { id: 'ALL', label: 'All Bills' },
                  { id: PAYMENT_STATUS.PAID, label: 'Paid' },
                  { id: PAYMENT_STATUS.PENDING, label: 'Pending' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`filter-pill ${billStatusFilter === opt.id ? 'filter-pill--active' : ''}`}
                    onClick={() => setBillStatusFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <div className="search-input-wrap" style={{ minWidth: 210 }}>
                  <Search size={14} className="search-input-wrap__icon" />
                  <input
                    type="search"
                    className="input-field search-input-wrap__input"
                    style={{ padding: '0.38rem 0.6rem 0.38rem 2rem', fontSize: '0.82rem' }}
                    placeholder="Search TA-0001, staff, customer..."
                    value={billSearch}
                    onChange={(e) => setBillSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={loadingBills}
                  onClick={handleOpenSavedBills}
                >
                  <RefreshCw size={13} className={loadingBills ? 'spin' : undefined} /> Refresh
                </button>
              </div>
            </div>

            {filteredSavedBills.length === 0 ? (
              <div className="takeaway-empty-box" style={{ minHeight: 200 }}>
                No Takeaway bills match the current filter.
              </div>
            ) : (
              <div className="data-table-wrap" style={{ maxHeight: 460, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Bill No</th>
                      <th>Date / Billed By</th>
                      <th>Items</th>
                      <th>Customer</th>
                      <th>Total</th>
                      <th>Payment</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSavedBills.map((bill) => (
                      <tr key={bill._id}>
                        <td>
                          <strong>{bill.billNumber || bill.orderCode}</strong>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                            Prints: {Number(bill.printCount || 0)}
                            {bill.lastPrintStatus === 'FAILED' ? (
                              <span style={{ color: '#b91c1c', marginLeft: 4 }}>• Print Issue</span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.78rem' }}>{formatOrderDateTime(bill.billedAt || bill.createdAt)}</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--brand-navy)', fontWeight: 600 }}>
                            {bill.billedBy?.name || 'Admin Staff'}
                          </div>
                        </td>
                        <td style={{ maxWidth: 220, fontSize: '0.78rem' }}>
                          {(bill.items || [])
                            .map((i) => `#${formatProductCode(i)} ${i.productName} ×${i.quantity}`)
                            .join(', ')}
                        </td>
                        <td style={{ fontSize: '0.78rem' }}>
                          {bill.customerName || bill.customerMobile ? (
                            <>
                              <div>{bill.customerName || '—'}</div>
                              {bill.customerMobile ? (
                                <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>
                                  {bill.customerMobile}
                                </div>
                              ) : null}
                            </>
                          ) : (
                            <span style={{ color: 'var(--text-secondary)' }}>Walk-in</span>
                          )}
                        </td>
                        <td>
                          <strong>{formatCurrency(bill.totalAmount)}</strong>
                          {Number(bill.taxAmount || 0) > 0 ? (
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                              incl. tax {formatCurrency(bill.taxAmount)}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
                            <span className="badge badge-silver">{bill.paymentMethod}</span>
                            <PaymentStatusBadge status={bill.paymentStatus} />
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            {bill.paymentStatus === PAYMENT_STATUS.PENDING ? (
                              <button
                                type="button"
                                className="btn btn-success btn-sm"
                                onClick={() => markTakeawayBillPaid(bill._id, {})}
                              >
                                <CheckCircle2 size={13} /> Paid
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleRetryExistingBillPrint(bill)}
                            >
                              <Printer size={13} /> Reprint
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setReceiptPrintError(
                                  bill.lastPrintStatus === 'FAILED' ? bill.lastPrintError || '' : ''
                                );
                                setActiveReceiptBill(bill);
                              }}
                            >
                              <Receipt size={13} /> View
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {subTab === 'printers' ? (
          <div className="takeaway-printer-tab">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--brand-navy)', fontSize: '1rem' }}>
                  Windows Thermal Printers &amp; Spooler Queue
                </h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {isElectronDesktop
                    ? 'Live Windows Spooler telemetry checks real hardware offline/error status and processes receipts in strict FIFO order without blocking Takeaway billing.'
                    : 'Running in Web Browser preview mode: paper size applies to receipt layout, while background Windows Spooler queueing runs in the Desktop EXE.'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={loadingPrinters}
                onClick={handleOpenPrinterSetup}
              >
                <RefreshCw size={13} className={loadingPrinters ? 'spin' : undefined} /> Refresh Spooler
              </button>
            </div>

            {isElectronDesktop && systemPrinters.length > 0 ? (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Printer Name</th>
                      <th>Port</th>
                      <th>Spooler Status</th>
                      <th>Queue Jobs</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {systemPrinters.map((pr) => {
                      const isSelected = printerDraft.printerName === pr.name;
                      return (
                        <tr key={pr.name}>
                          <td>
                            <strong>{pr.displayName || pr.name}</strong>
                            {pr.likelyThermal ? (
                              <span className="badge badge-navy" style={{ marginLeft: 6, fontSize: '0.64rem' }}>
                                Thermal
                              </span>
                            ) : pr.isVirtual ? (
                              <span className="badge badge-silver" style={{ marginLeft: 6, fontSize: '0.64rem' }}>
                                Virtual
                              </span>
                            ) : null}
                          </td>
                          <td style={{ fontSize: '0.78rem' }}><code>{pr.portName || '—'}</code></td>
                          <td>
                            <span
                              className={`badge ${
                                pr.isOffline || pr.hasError || pr.isPaused
                                  ? 'badge-unavailable'
                                  : 'badge-available'
                              }`}
                            >
                              {pr.statusLabel}
                            </span>
                          </td>
                          <td style={{ fontSize: '0.78rem' }}>
                            {Number(pr.pendingJobsCount || 0)} total
                            {Number(pr.stuckErrorJobsCount || 0) > 0 ? (
                              <span style={{ color: '#b91c1c', fontWeight: 700, marginLeft: 4 }}>
                                ({pr.stuckErrorJobsCount} stuck/error)
                              </span>
                            ) : null}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              {Number(pr.stuckErrorJobsCount || 0) > 0 ? (
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  disabled={clearingPrinterName === pr.name}
                                  onClick={async () => {
                                    setClearingPrinterName(pr.name);
                                    try {
                                      await clearPrinterErrorJobs(pr.name);
                                    } finally {
                                      setClearingPrinterName('');
                                    }
                                  }}
                                >
                                  Clear Stuck Jobs
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                                onClick={() =>
                                  setPrinterDraft((p) => ({ ...p, printerName: pr.name }))
                                }
                              >
                                {isSelected ? 'Selected' : 'Use Printer'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.9rem' }}>
              <div>
                <label htmlFor="ta-printer-select" className="form-label">
                  Default Windows Printer
                </label>
                <select
                  id="ta-printer-select"
                  className="select-field"
                  value={printerDraft.printerName || ''}
                  onChange={(e) => setPrinterDraft((p) => ({ ...p, printerName: e.target.value }))}
                  disabled={!isElectronDesktop}
                >
                  <option value="">
                    {systemPrinters.length === 1
                      ? `Auto-use only printer (${systemPrinters[0].name})`
                      : '-- Auto-pick ready thermal / Select Printer --'}
                  </option>
                  {systemPrinters.map((pr) => (
                    <option key={pr.name} value={pr.name}>
                      {pr.displayName || pr.name} [{pr.statusLabel}
                      {pr.likelyThermal ? ' • Thermal' : ''}]
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ta-paper-width" className="form-label">
                  Receipt Paper Width
                </label>
                <select
                  id="ta-paper-width"
                  className="select-field"
                  value={Number(printerDraft.paperWidthMm) === 58 ? 58 : 80}
                  onChange={(e) =>
                    setPrinterDraft((p) => ({ ...p, paperWidthMm: Number(e.target.value) === 58 ? 58 : 80 }))
                  }
                >
                  <option value={80}>80mm Thermal Roll (Standard)</option>
                  <option value={58}>58mm Thermal Roll (Compact)</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={printerDraft.silentPrint !== false}
                  onChange={(e) => setPrinterDraft((p) => ({ ...p, silentPrint: e.target.checked }))}
                />
                Silent Print (Skip Windows print dialog)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={printerDraft.autoPrintOnBill !== false}
                  onChange={(e) => setPrinterDraft((p) => ({ ...p, autoPrintOnBill: e.target.checked }))}
                />
                Auto-queue print immediately on Complete &amp; Print Bill
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => savePrinterConfig(printerDraft)}
              >
                Save Printer Preferences
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={testingPrint}
                onClick={handleTestPrint}
              >
                <Printer size={14} /> {testingPrint ? 'Testing Spooler...' : 'Test Print'}
              </button>
              {perfDisplay?.lastBillSaveMs !== undefined ? (
                <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                  Last Perf: Search {perfDisplay.lastSearchMs ?? 0}ms • Add {perfDisplay.lastAddToCartMs ?? 0}ms •
                  Bill Save {perfDisplay.lastBillSaveMs ?? 0}ms • Queue Submit {perfDisplay.lastPrintEnqueueMs ?? 0}ms
                </span>
              ) : null}
            </div>

            {/* Live Electron FIFO Print Job Queue Log */}
            {Array.isArray(printQueueState?.jobs) && printQueueState.jobs.length > 0 ? (
              <div className="data-table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Bill</th>
                      <th>Printer</th>
                      <th>Status</th>
                      <th>Time</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...printQueueState.jobs].reverse().map((job) => {
                      const badge = formatPrintStateBadge(job.state);
                      return (
                        <tr key={job.jobId}>
                          <td><strong>{job.billNumber || 'Receipt'}</strong></td>
                          <td style={{ fontSize: '0.76rem' }}>{job.printerName || 'Auto'}</td>
                          <td><span className={`badge ${badge.cls}`}>{badge.label}</span></td>
                          <td style={{ fontSize: '0.76rem' }}>{job.durationMs ? `${job.durationMs}ms` : '—'}</td>
                          <td style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{job.error || (job.verifiedBySpooler ? 'Spooler verified' : 'Queued')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {addCatModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="takeaway-cat-modal-title">
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h3 id="takeaway-cat-modal-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Tags size={17} /> Add Product Category
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                disabled={addingCategory}
                onClick={() => setAddCatModalOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSubmitTakeawayCategory}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div>
                  <label htmlFor="takeaway-new-category-name" className="form-label">
                    Category Name *
                  </label>
                  <input
                    id="takeaway-new-category-name"
                    type="text"
                    className="input-field"
                    autoFocus
                    maxLength={CATEGORY_MAX_LENGTH}
                    disabled={addingCategory}
                    value={newCategoryName}
                    onChange={(e) => {
                      setNewCategoryName(e.target.value);
                      if (addCategoryError) setAddCategoryError('');
                    }}
                    placeholder="e.g. Rice, Grill, Beverages"
                  />
                </div>
                {addCategoryError ? (
                  <div
                    role="alert"
                    style={{
                      padding: '0.5rem 0.7rem',
                      borderRadius: 'var(--radius-sm)',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      color: '#b91c1c',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    {addCategoryError}
                  </div>
                ) : null}
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={addingCategory}
                  onClick={() => setAddCatModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={addingCategory}>
                  <Plus size={15} /> {addingCategory ? 'Adding...' : 'Add Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Current Takeaway Bill?"
        message={`Discard ${cart.length} item line(s) from the active Takeaway cart? Saved bills are unaffected.`}
        confirmLabel="Clear Bill"
        danger
        onConfirm={() => {
          clearCartImmediately();
          setConfirmClearOpen(false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <TakeawayReceiptModal
        bill={syncedReceiptBill}
        settings={settings}
        printerConfig={printerConfig}
        initialPrintError={receiptPrintError}
        onClose={() => {
          setActiveReceiptBill(null);
          setReceiptPrintError('');
        }}
        onMarkPaid={markTakeawayBillPaid}
        onLogPrintResult={logTakeawayPrintResult}
        showToast={showToast}
      />
    </div>
  );
}
