import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Printer, RefreshCw, X } from 'lucide-react';
import { PAYMENT_METHODS, PAYMENT_STATUS } from '../../../../shared/constants/payment.js';
import { formatCurrency, formatOrderDate, formatOrderTime } from '../../../../shared/utils/formatters.js';
import { formatProductCode, GST_MODES } from '../utils/takeawayTax';
import { buildThermalReceiptHtml, printReceiptHtmlWithBridge } from '../utils/thermalReceipt';
import { PaymentStatusBadge } from './StatusBadges';

export default function TakeawayReceiptModal({
  bill,
  settings,
  printerConfig,
  initialPrintError = '',
  onClose,
  onMarkPaid,
  onLogPrintResult,
  showToast,
}) {
  const [paperWidth, setPaperWidth] = useState(
    Number(printerConfig?.paperWidthMm) === 58 ? 58 : 80
  );
  const [printing, setPrinting] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [payMethod, setPayMethod] = useState(bill?.paymentMethod || PAYMENT_METHODS.CASH);
  const [printError, setPrintError] = useState(initialPrintError || '');

  const store = bill?.storeSnapshot || {};
  const restaurantName = String(store.restaurantName || settings?.restaurantName || 'ALTHAF FOOD COURT').trim();
  const phone = String(store.phone || settings?.phone || '').trim();
  const address = String(store.address || settings?.address || '').trim();
  const tax = bill?.taxBreakdown || {};
  const gstin = String(tax.gstin || settings?.gstin || '').trim();
  const billNumber = bill?.billNumber || bill?.orderCode || '';

  const previewHtml = useMemo(
    () => buildThermalReceiptHtml({ bill, settings, paperWidthMm: paperWidth }),
    [bill, settings, paperWidth]
  );

  if (!bill) return null;

  const hasCustomer = Boolean(
    (bill.customerName && String(bill.customerName).trim()) ||
      (bill.customerMobile && String(bill.customerMobile).trim())
  );
  const subtotal = Number(bill.subtotalAmount ?? bill.totalAmount ?? 0);
  const taxAmount = Number(bill.taxAmount ?? tax.totalTaxAmount ?? 0);
  const grandTotal = Number(bill.totalAmount ?? subtotal + taxAmount);

  const handlePrint = async () => {
    if (printing) return;
    setPrinting(true);
    setPrintError('');
    try {
      const result = await printReceiptHtmlWithBridge({
        html: previewHtml,
        printerName: printerConfig?.printerName || '',
        paperWidthMm: paperWidth,
        silent: printerConfig?.silentPrint ?? true,
        billId: bill._id,
        billNumber,
        clientPrintKey: `reprint-${bill._id}-${Date.now()}`,
      });

      if (onLogPrintResult) {
        await onLogPrintResult(bill._id, {
          status: result.ok ? 'SUCCESS' : 'FAILED',
          printerName: result.printerName || printerConfig?.printerName || '',
          errorMessage: result.ok ? '' : result.error || 'Printer failed.',
        }).catch(() => {});
      }

      if (!result.ok) {
        const msg = result.error || 'Thermal printer could not print the receipt.';
        setPrintError(msg);
        showToast?.(msg, 'error');
      } else {
        showToast?.(
          `Printed ${billNumber} on ${result.printerName || 'printer'} (${paperWidth}mm).`,
          'success'
        );
      }
    } catch (err) {
      const msg = err.message || 'Print request failed.';
      setPrintError(msg);
      showToast?.(msg, 'error');
    } finally {
      setPrinting(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (!onMarkPaid || markingPaid) return;
    setMarkingPaid(true);
    try {
      await onMarkPaid(bill._id, { paymentMethod: payMethod });
    } catch (err) {
      showToast?.(err.message || 'Unable to confirm payment.', 'error');
    } finally {
      setMarkingPaid(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ta-receipt-modal-title">
      <div className="modal-card modal-card--sm" style={{ maxWidth: 460 }}>
        <div className="modal-header no-print">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h3 id="ta-receipt-modal-title" className="modal-title">
              Takeaway Bill — {billNumber}
            </h3>
            <div style={{ display: 'inline-flex', gap: 4 }}>
              {[58, 80].map((mm) => (
                <button
                  key={mm}
                  type="button"
                  className={`filter-pill ${paperWidth === mm ? 'filter-pill--active' : ''}`}
                  style={{ padding: '0.18rem 0.5rem', fontSize: '0.72rem' }}
                  onClick={() => setPaperWidth(mm)}
                >
                  {mm}mm
                </button>
              ))}
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close receipt preview">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ background: '#f8fafc', maxHeight: '72vh', overflowY: 'auto' }}>
          {printError ? (
            <div
              className="no-print"
              style={{
                marginBottom: '0.75rem',
                padding: '0.65rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                fontSize: '0.82rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 4 }}>
                <AlertTriangle size={15} /> Printer Warning (Bill Saved Safely)
              </div>
              <div>{printError}</div>
            </div>
          ) : null}

          <div
            className={`thermal-preview thermal-preview--${paperWidth}`}
            style={{
              width: paperWidth === 58 ? '58mm' : '80mm',
              maxWidth: '100%',
              margin: '0 auto',
              background: '#ffffff',
              color: '#000000',
              padding: '0.75rem',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              boxShadow: '0 4px 16px rgba(15, 23, 42, 0.08)',
              fontSize: paperWidth === 58 ? '0.76rem' : '0.82rem',
              lineHeight: 1.35,
            }}
          >
            <div style={{ textAlign: 'center', borderBottom: '1px solid #000', paddingBottom: '0.5rem', marginBottom: '0.5rem' }}>
              <div style={{ fontWeight: 800, fontSize: paperWidth === 58 ? '1.05rem' : '1.2rem', letterSpacing: '0.03em', textTransform: 'uppercase' }}>
                {restaurantName}
              </div>
              {phone ? (
                <div style={{ fontSize: '0.76rem', fontWeight: 600, marginTop: 2 }}>Tel: {phone}</div>
              ) : null}
              {address ? (
                <div style={{ fontSize: '0.68rem', color: '#1e293b', marginTop: 2 }}>{address}</div>
              ) : null}
              {tax.gstEnabled && gstin ? (
                <div style={{ fontSize: '0.7rem', fontWeight: 600, marginTop: 2 }}>GSTIN: {gstin}</div>
              ) : null}
            </div>

            <div style={{ display: 'grid', gap: 2, fontSize: '0.78rem', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Bill Number:</span>
                <strong>{billNumber}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Date / Time:</span>
                <span>
                  {formatOrderDate(bill.billedAt || bill.createdAt)} • {formatOrderTime(bill.billedAt || bill.createdAt)}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Billed By:</span>
                <strong>{bill.billedBy?.name || 'Admin Staff'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Order Type:</span>
                <strong>TAKEAWAY</strong>
              </div>
            </div>

            {hasCustomer ? (
              <div style={{ borderTop: '1px dashed #000', paddingTop: '0.4rem', marginBottom: '0.5rem', fontSize: '0.78rem', display: 'grid', gap: 2 }}>
                {bill.customerName ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Customer:</span>
                    <strong>{bill.customerName}</strong>
                  </div>
                ) : null}
                {bill.customerMobile ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Mobile:</span>
                    <strong>{bill.customerMobile}</strong>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', padding: '0.4rem 0', marginBottom: '0.5rem' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px dashed #64748b', textAlign: 'left' }}>
                    <th style={{ padding: '2px 2px', width: '14%' }}>ID</th>
                    <th style={{ padding: '2px 2px', width: '38%' }}>Item</th>
                    <th style={{ padding: '2px 2px', width: '12%', textAlign: 'center' }}>Qty</th>
                    <th style={{ padding: '2px 2px', width: '17%', textAlign: 'right' }}>Rate</th>
                    <th style={{ padding: '2px 2px', width: '19%', textAlign: 'right' }}>Amt</th>
                  </tr>
                </thead>
                <tbody>
                  {(bill.items || []).map((item, idx) => {
                    const rate = Number(item.effectiveUnitPrice ?? item.unitPrice ?? 0);
                    const amt = Number(item.lineTotal ?? rate * Number(item.quantity || 1));
                    return (
                      <tr key={`${item.productId || idx}-${idx}`}>
                        <td style={{ padding: '3px 2px', fontFamily: 'monospace', fontWeight: 700 }}>
                          {formatProductCode(item)}
                        </td>
                        <td style={{ padding: '3px 2px', fontWeight: 600 }}>{item.productName}</td>
                        <td style={{ padding: '3px 2px', textAlign: 'center' }}>{item.quantity}</td>
                        <td style={{ padding: '3px 2px', textAlign: 'right' }}>{formatCurrency(rate)}</td>
                        <td style={{ padding: '3px 2px', textAlign: 'right', fontWeight: 700 }}>{formatCurrency(amt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'grid', gap: 3, fontSize: '0.78rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Subtotal</span>
                <span>{formatCurrency(subtotal)}</span>
              </div>
              {tax.gstEnabled && taxAmount > 0 && tax.gstMode === GST_MODES.CGST_SGST ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>CGST ({tax.cgstRatePercent}%)</span>
                    <span>{formatCurrency(tax.cgstAmount)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>SGST ({tax.sgstRatePercent}%)</span>
                    <span>{formatCurrency(tax.sgstAmount)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Total Tax</span>
                    <span>{formatCurrency(taxAmount)}</span>
                  </div>
                </>
              ) : null}
              {tax.gstEnabled && taxAmount > 0 && tax.gstMode === GST_MODES.IGST ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>IGST ({tax.igstRatePercent}%)</span>
                    <span>{formatCurrency(tax.igstAmount)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Total Tax</span>
                    <span>{formatCurrency(taxAmount)}</span>
                  </div>
                </>
              ) : null}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '1rem',
                fontWeight: 800,
                borderTop: '1px solid #000',
                borderBottom: '1px solid #000',
                padding: '4px 0',
                margin: '6px 0',
              }}
            >
              <span>GRAND TOTAL</span>
              <span>{formatCurrency(grandTotal)}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem' }}>
              <span>Payment: <strong>{bill.paymentMethod || 'CASH'}</strong></span>
              <PaymentStatusBadge status={bill.paymentStatus || PAYMENT_STATUS.PENDING} />
            </div>

            <div style={{ textAlign: 'center', marginTop: 10, fontSize: '0.74rem', fontWeight: 600 }}>
              Thank you! Visit Again.
            </div>
          </div>
        </div>

        <div className="modal-footer no-print" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          {bill.paymentStatus === PAYMENT_STATUS.PENDING && onMarkPaid ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <select
                className="select-field"
                style={{ width: 'auto', padding: '0.35rem 0.5rem', fontSize: '0.78rem' }}
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                aria-label="Payment method"
              >
                <option value={PAYMENT_METHODS.CASH}>CASH</option>
                <option value={PAYMENT_METHODS.UPI}>UPI</option>
              </select>
              <button
                type="button"
                className="btn btn-success btn-sm"
                disabled={markingPaid}
                onClick={handleConfirmPaid}
              >
                <CheckCircle2 size={14} /> {markingPaid ? 'Saving...' : 'Mark Paid'}
              </button>
            </div>
          ) : (
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Prints: {Number(bill.printCount || 0)}
            </span>
          )}

          <div style={{ display: 'inline-flex', gap: 6 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={printing}
              onClick={handlePrint}
            >
              {printError ? <RefreshCw size={14} /> : <Printer size={14} />}
              {printing
                ? 'Printing...'
                : printError
                  ? 'Retry Print'
                  : Number(bill.printCount || 0) > 0
                    ? 'Reprint Bill'
                    : 'Print Bill'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
