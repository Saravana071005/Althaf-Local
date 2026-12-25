import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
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
import { PaymentStatusBadge } from './StatusBadges';
import TakeawayReceiptModal from './TakeawayReceiptModal';

function makeClientRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ta-${crypto.randomUUID()}`;
  }
  return `ta-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function TakeawayBillingPanel({ onOpenStaffNameModal }) {
  const {
    user,
    products,
    categories,
    settings,
    takeawayBills,
    printerConfig,
    systemPrinters,
    printerServiceWarning,
    fetchTakeawayBills,
    createTakeawayBill,
    markTakeawayBillPaid,
    logTakeawayPrintResult,
    loadPrinterSetup,
    savePrinterConfig,
    showToast,
  } = useAdmin();

  const [subTab, setSubTab] = useState('pos'); // 'pos' | 'bills' | 'printers'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [cart, setCart] = useState([]); // [{ productId, productName, productNumber, productNumberCode, legacyProductId, unitPrice, quantity }]
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS.CASH);
  const [submitting, setSubmitting] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [activeReceiptBill, setActiveReceiptBill] = useState(null);
  const [receiptPrintError, setReceiptPrintError] = useState('');
  const [lastBillBanner, setLastBillBanner] = useState(null); // { bill, printOk, printError }

  // Saved Bills state
  const [billSearch, setBillSearch] = useState('');
  const [billStatusFilter, setBillStatusFilter] = useState('ALL');
  const [loadingBills, setLoadingBills] = useState(false);

  // Printer setup draft
  const [printerDraft, setPrinterDraft] = useState(printerConfig);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);

  const draftRequestIdRef = useRef(makeClientRequestId());

  useEffect(() => {
    setPrinterDraft(printerConfig);
  }, [printerConfig]);

  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => {
      const aNum = Number(a.productNumber || 999999);
      const bNum = Number(b.productNumber || 999999);
      if (aNum !== bNum) return aNum - bNum;
      return String(a.productName || '').localeCompare(String(b.productName || ''));
    });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const numericQuery = /^\d+$/.test(q) ? Number(q) : null;

    return sortedProducts.filter((p) => {
      const catId = p.categoryId?._id || p.categoryId;
      if (selectedCategory !== 'ALL' && catId !== selectedCategory) return false;
      if (!q) return true;
      const numCode = formatProductCode(p).toLowerCase();
      return (
        String(p.productName || '').toLowerCase().includes(q) ||
        numCode.includes(q) ||
        (numericQuery !== null && Number(p.productNumber) === numericQuery) ||
        String(p.productId || '').toLowerCase().includes(q) ||
        String(p.categoryId?.name || '').toLowerCase().includes(q)
      );
    });
  }, [sortedProducts, searchQuery, selectedCategory]);

  const cartByProductId = useMemo(() => {
    const map = new Map();
    cart.forEach((item) => map.set(item.productId, item));
    return map;
  }, [cart]);

  const effectiveUnitPrice = useCallback((product) => {
    const p = product?.hasActiveOffer ? product?.effectivePrice : product?.price;
    return Number(p || 0);
  }, []);

  const addToCart = useCallback(
    (product, qtyDelta = 1) => {
      if (!product) return;
      if (product.availability === AVAILABILITY.UNAVAILABLE) {
        showToast(`"${product.productName}" is marked Unavailable.`, 'error');
        return;
      }
      const rate = effectiveUnitPrice(product);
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
            productNumberCode: formatProductCode(product),
            legacyProductId: product.productId || '',
            unitPrice: rate,
            quantity: Math.max(1, qtyDelta),
          },
        ];
      });
    },
    [effectiveUnitPrice, showToast]
  );

  const setItemQty = useCallback((productId, nextQty) => {
    const q = Math.floor(Number(nextQty));
    if (!Number.isFinite(q) || q <= 0) {
      setCart((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, quantity: Math.min(999, q) } : i))
    );
  }, []);

  const handleQuickEnterAdd = (e) => {
    if (e.key !== 'Enter') return;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    e.preventDefault();

    const numericQuery = /^\d+$/.test(q) ? Number(q) : null;
    const exactMatch =
      sortedProducts.find(
        (p) =>
          (numericQuery !== null && Number(p.productNumber) === numericQuery) ||
          formatProductCode(p).toLowerCase() === q ||
          String(p.productId || '').toLowerCase() === q
      ) || (filteredProducts.length === 1 ? filteredProducts[0] : null);

    if (exactMatch) {
      addToCart(exactMatch, 1);
      setSearchQuery('');
      showToast(`Added #${formatProductCode(exactMatch)} ${exactMatch.productName}`, 'info');
    } else if (filteredProducts.length > 0) {
      addToCart(filteredProducts[0], 1);
      showToast(`Added #${formatProductCode(filteredProducts[0])} ${filteredProducts[0].productName}`, 'info');
    }
  };

  const cartSummary = useMemo(() => {
    const subtotalPaise = cart.reduce(
      (sum, item) => sum + toPaise(item.unitPrice) * Number(item.quantity || 1),
      0
    );
    const subtotalAmount = fromPaise(subtotalPaise);
    const calc = calculateOrderTaxBreakdown({ subtotalAmount, settings });
    return {
      itemCount: cart.reduce((s, i) => s + Number(i.quantity || 0), 0),
      ...calc,
    };
  }, [cart, settings]);

  const clearCartImmediately = () => {
    setCart([]);
    setCustomerName('');
    setCustomerMobile('');
    setPaymentMethod(PAYMENT_METHODS.CASH);
    draftRequestIdRef.current = makeClientRequestId();
  };

  const resolvePrinterTargetForPrint = async () => {
    const isDesktop =
      typeof window !== 'undefined' && typeof window.__ALTAF_DESKTOP__?.getPrinters === 'function';
    if (!isDesktop) {
      return {
        isDesktop: false,
        canSilentPrint: true,
        printerName: 'Browser Print',
        paperWidthMm: Number(printerConfig?.paperWidthMm) === 58 ? 58 : 80,
      };
    }

    const res = await loadPrinterSetup();
    const printers = Array.isArray(res?.printers) ? res.printers : [];
    const savedName = String(res?.config?.printerName || printerConfig?.printerName || '').trim();
    const paperWidthMm =
      Number(res?.config?.paperWidthMm || printerConfig?.paperWidthMm) === 58 ? 58 : 80;

    if (printers.length === 0) {
      return {
        isDesktop: true,
        canSilentPrint: false,
        printerName: '',
        paperWidthMm,
        error:
          'No thermal or Windows printers found. Bill was saved safely — connect your printer and click Retry Print.',
      };
    }

    if (savedName) {
      const match = printers.find((p) => p.name === savedName);
      if (!match) {
        return {
          isDesktop: true,
          canSilentPrint: false,
          printerName: savedName,
          paperWidthMm,
          error: `Saved printer "${savedName}" is currently disconnected. Reconnect or select another printer and click Retry Print.`,
        };
      }
      if (match.isOffline) {
        return {
          isDesktop: true,
          canSilentPrint: false,
          printerName: match.name,
          paperWidthMm,
          error: `Printer "${match.name}" appears ${match.statusLabel || 'Offline'}. Check power/cable and click Retry Print.`,
        };
      }
      return { isDesktop: true, canSilentPrint: true, printerName: match.name, paperWidthMm };
    }

    // Auto-select strictly if single printer exists
    if (printers.length === 1) {
      const only = printers[0];
      if (only.isOffline) {
        return {
          isDesktop: true,
          canSilentPrint: false,
          printerName: only.name,
          paperWidthMm,
          error: `Printer "${only.name}" is ${only.statusLabel || 'Offline'}. Check power/cable and click Retry Print.`,
        };
      }
      return { isDesktop: true, canSilentPrint: true, printerName: only.name, paperWidthMm };
    }

    return {
      isDesktop: true,
      canSilentPrint: false,
      printerName: '',
      paperWidthMm,
      error:
        'Multiple printers detected and no default thermal printer selected yet. Open Printer Setup, choose a printer, then click Retry Print.',
    };
  };

  const handleCreateBill = async ({ markAsPaid, shouldPrint }) => {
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

      // Bill is durably persisted in MongoDB; clear draft for next customer
      clearCartImmediately();

      if (!shouldPrint) {
        setLastBillBanner({ bill, printOk: null, printError: '' });
        return;
      }

      const target = await resolvePrinterTargetForPrint();
      if (!target.canSilentPrint) {
        const logged = await logTakeawayPrintResult(bill._id, {
          status: 'FAILED',
          printerName: target.printerName || '',
          errorMessage: target.error,
        }).catch(() => bill);
        setLastBillBanner({ bill: logged || bill, printOk: false, printError: target.error });
        setReceiptPrintError(target.error);
        setActiveReceiptBill(logged || bill);
        showToast(target.error, 'error');
        return;
      }

      const receiptHtml = buildThermalReceiptHtml({
        bill,
        settings,
        paperWidthMm: target.paperWidthMm,
      });
      const printRes = await printReceiptHtmlWithBridge({
        html: receiptHtml,
        printerName: target.printerName,
        paperWidthMm: target.paperWidthMm,
        silent: printerConfig?.silentPrint ?? true,
      });

      const updatedBill = await logTakeawayPrintResult(bill._id, {
        status: printRes.ok ? 'SUCCESS' : 'FAILED',
        printerName: printRes.printerName || target.printerName || '',
        errorMessage: printRes.ok ? '' : printRes.error || 'Printer failed.',
      }).catch(() => bill);

      if (!printRes.ok) {
        const msg = printRes.error || 'Thermal printer failed. Bill saved — click Retry Print.';
        setLastBillBanner({ bill: updatedBill || bill, printOk: false, printError: msg });
        setReceiptPrintError(msg);
        setActiveReceiptBill(updatedBill || bill);
        showToast(msg, 'error');
      } else {
        setLastBillBanner({ bill: updatedBill || bill, printOk: true, printError: '' });
        setReceiptPrintError('');
        showToast(
          `Printed ${bill.billNumber || bill.orderCode} (${target.paperWidthMm}mm).`,
          'success'
        );
      }
    } catch (err) {
      showToast(err.message || 'Failed to create Takeaway bill.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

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
    setLoadingPrinters(true);
    try {
      await loadPrinterSetup();
    } catch (err) {
      showToast(err.message || 'Unable to inspect Windows printers.', 'error');
    } finally {
      setLoadingPrinters(false);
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
      });
      if (res.ok) {
        showToast(`Test print sent to ${res.printerName || 'printer'}.`, 'success');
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

  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean(window.__ALTAF_DESKTOP__?.isDesktop);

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

          {settings?.gstEnabled && settings?.gstMode !== GST_MODES.NONE ? (
            <span className="badge badge-silver" style={{ fontSize: '0.7rem' }}>
              GST Active ({settings.gstMode === GST_MODES.IGST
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
                    id="takeaway-product-search"
                    type="search"
                    className="input-field search-input-wrap__input"
                    placeholder="Type Product ID (e.g. 001 or 1) + Enter, or dish name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={handleQuickEnterAdd}
                  />
                </div>
              </div>

              <div className="takeaway-cat-pills" role="tablist" aria-label="Product Categories">
                <button
                  type="button"
                  className={`filter-pill ${selectedCategory === 'ALL' ? 'filter-pill--active' : ''}`}
                  onClick={() => setSelectedCategory('ALL')}
                >
                  All ({sortedProducts.length})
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

              <div className="takeaway-product-grid">
                {filteredProducts.length === 0 ? (
                  <div className="takeaway-empty-box">
                    No matching products found. Add products or clear the search filter.
                  </div>
                ) : (
                  filteredProducts.map((product) => {
                    const code = formatProductCode(product);
                    const inCart = cartByProductId.get(product._id);
                    const isUnavail = product.availability === AVAILABILITY.UNAVAILABLE;
                    const rate = effectiveUnitPrice(product);
                    const thumb = product.imageUrl
                      ? resolveImageUrl(product.imageUrl, API_BASE_URL)
                      : '';
                    return (
                      <div
                        key={product._id}
                        className={`takeaway-product-card ${isUnavail ? 'takeaway-product-card--unavail' : ''} ${inCart ? 'takeaway-product-card--selected' : ''}`}
                      >
                        <div className="takeaway-product-card__top">
                          <span className="takeaway-id-pill">ID {code}</span>
                          {isUnavail ? (
                            <span className="badge badge-unavailable" style={{ fontSize: '0.64rem', padding: '0.1rem 0.4rem' }}>
                              Out
                            </span>
                          ) : product.availability === AVAILABILITY.LIMITED ? (
                            <span className="badge badge-limited" style={{ fontSize: '0.64rem', padding: '0.1rem 0.4rem' }}>
                              Limited
                            </span>
                          ) : null}
                        </div>

                        <div
                          className="takeaway-product-card__body"
                          onClick={() => !isUnavail && addToCart(product, 1)}
                          role="button"
                          tabIndex={isUnavail ? -1 : 0}
                          onKeyDown={(e) => {
                            if (!isUnavail && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              addToCart(product, 1);
                            }
                          }}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={product.productName}
                              className="takeaway-product-card__img"
                              loading="lazy"
                            />
                          ) : null}
                          <div className="takeaway-product-card__title">{product.productName}</div>
                          <div className="takeaway-product-card__meta">
                            <span>{product.categoryId?.name || 'Menu'}</span>
                            <strong>{formatCurrency(rate)}</strong>
                          </div>
                        </div>

                        <div className="takeaway-product-card__actions">
                          {inCart ? (
                            <div className="takeaway-qty-stepper">
                              <button
                                type="button"
                                className="btn btn-outline btn-sm takeaway-qty-btn"
                                onClick={() => setItemQty(product._id, inCart.quantity - 1)}
                                aria-label={`Decrease quantity for ${product.productName}`}
                              >
                                <Minus size={13} />
                              </button>
                              <span className="takeaway-qty-val">{inCart.quantity}</span>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm takeaway-qty-btn"
                                disabled={isUnavail}
                                onClick={() => addToCart(product, 1)}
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
                              onClick={() => addToCart(product, 1)}
                            >
                              <Plus size={13} /> Add
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT: CURRENT BILL CART & CHECKOUT */}
            <aside className="takeaway-cart-col" aria-label="Current Takeaway Bill">
              {lastBillBanner?.bill ? (
                <div
                  className={`takeaway-last-bill-banner ${
                    lastBillBanner.printOk === false
                      ? 'takeaway-last-bill-banner--err'
                      : 'takeaway-last-bill-banner--ok'
                  }`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong>
                      {lastBillBanner.printOk === false
                        ? `Print Warning (${lastBillBanner.bill.billNumber || lastBillBanner.bill.orderCode})`
                        : `Saved ${lastBillBanner.bill.billNumber || lastBillBanner.bill.orderCode} (${formatCurrency(lastBillBanner.bill.totalAmount)})`}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0.1rem 0.3rem' }}
                      onClick={() => setLastBillBanner(null)}
                      aria-label="Dismiss status banner"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  {lastBillBanner.printError ? (
                    <div style={{ fontSize: '0.74rem', marginTop: 3 }}>{lastBillBanner.printError}</div>
                  ) : null}
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setReceiptPrintError(lastBillBanner.printError || '');
                        setActiveReceiptBill(lastBillBanner.bill);
                      }}
                    >
                      <Printer size={12} /> {lastBillBanner.printOk === false ? 'Retry Print' : 'View / Reprint'}
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="takeaway-customer-box">
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Customer Details (Optional)
                </div>
                <div className="takeaway-customer-inputs">
                  <input
                    type="text"
                    className="input-field"
                    style={{ padding: '0.38rem 0.6rem', fontSize: '0.8rem' }}
                    placeholder="Customer Name"
                    maxLength={80}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                  <input
                    type="tel"
                    className="input-field"
                    style={{ padding: '0.38rem 0.6rem', fontSize: '0.8rem' }}
                    placeholder="Mobile (+91 optional)"
                    maxLength={20}
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                  />
                </div>
              </div>

              <div className="takeaway-cart-list">
                {cart.length === 0 ? (
                  <div className="takeaway-empty-box" style={{ minHeight: 140 }}>
                    No items in bill yet. Click any product or enter ID &amp; press Enter.
                  </div>
                ) : (
                  cart.map((item) => {
                    const lineTotal = fromPaise(toPaise(item.unitPrice) * item.quantity);
                    return (
                      <div key={item.productId} className="takeaway-cart-row">
                        <div className="takeaway-cart-row__info">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <code style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--brand-navy)' }}>
                              {item.productNumberCode}
                            </code>
                            <strong style={{ fontSize: '0.83rem', color: 'var(--brand-navy)' }}>
                              {item.productName}
                            </strong>
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            {formatCurrency(item.unitPrice)} × {item.quantity} = <strong>{formatCurrency(lineTotal)}</strong>
                          </div>
                        </div>

                        <div className="takeaway-cart-row__controls">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm takeaway-qty-btn"
                            onClick={() => setItemQty(item.productId, item.quantity - 1)}
                            aria-label={`Decrease ${item.productName}`}
                          >
                            <Minus size={12} />
                          </button>
                          <input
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
                            <Plus size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: '#b91c1c', padding: '0.25rem' }}
                            onClick={() => setItemQty(item.productId, 0)}
                            aria-label={`Remove ${item.productName}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="takeaway-totals-box">
                <div className="takeaway-totals-row">
                  <span>Items ({cartSummary.itemCount}) Subtotal</span>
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

                <div className="takeaway-pay-methods" role="group" aria-label="Payment Method">
                  {[PAYMENT_METHODS.CASH, PAYMENT_METHODS.UPI].map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`btn btn-sm ${paymentMethod === m ? 'btn-primary' : 'btn-outline'}`}
                      style={{ flex: 1 }}
                      onClick={() => setPaymentMethod(m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>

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
                    {submitting ? 'Generating...' : 'Pay & Print Bill'}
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
                              <span style={{ color: '#b91c1c', marginLeft: 4 }}>• Print Failed</span>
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
                              onClick={() => {
                                setReceiptPrintError(
                                  bill.lastPrintStatus === 'FAILED' ? bill.lastPrintError || '' : ''
                                );
                                setActiveReceiptBill(bill);
                              }}
                            >
                              <Receipt size={13} /> View / Print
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
                  Windows Thermal Printer Setup
                </h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {isElectronDesktop
                    ? 'Select the default thermal printer and paper width (58mm / 80mm) for silent POS printing.'
                    : 'Running in Web Browser preview mode: paper size works for receipt layout, and silent Windows thermal printing runs when opened inside the Admin Desktop EXE.'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={loadingPrinters}
                onClick={handleOpenPrinterSetup}
              >
                <RefreshCw size={13} className={loadingPrinters ? 'spin' : undefined} /> Refresh Printers
              </button>
            </div>

            {isElectronDesktop && systemPrinters.length === 0 ? (
              <div
                style={{
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <AlertTriangle size={16} /> No Windows printers found right now. Connect your USB/Bluetooth thermal printer and click Refresh Printers.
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
                      : '-- Select Thermal Printer --'}
                  </option>
                  {systemPrinters.map((pr) => (
                    <option key={pr.name} value={pr.name}>
                      {pr.displayName || pr.name} [{pr.statusLabel}
                      {pr.likelyThermal ? ' • Thermal Match' : ''}]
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
                Print immediately when clicking Pay &amp; Print Bill
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
                <Printer size={14} /> {testingPrint ? 'Printing Test...' : 'Test Print'}
              </button>
            </div>
          </div>
        ) : null}
      </div>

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
