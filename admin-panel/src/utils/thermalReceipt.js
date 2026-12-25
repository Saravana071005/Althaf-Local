import { formatProductCode, GST_MODES } from './takeawayTax';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatMoney(amount) {
  const num = Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100;
  const fixed = Math.abs(num - Math.round(num)) > 1e-6 ? num.toFixed(2) : String(Math.round(num));
  return fixed;
}

function formatReceiptDateTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  return {
    date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
  };
}

function buildReceiptBaseCss(paperWidthMm = 80) {
  const is58 = Number(paperWidthMm) === 58;
  const pageMm = is58 ? 58 : 80;
  const contentMm = is58 ? 54 : 74;
  return `
    @page { size: ${pageMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: "Segoe UI", Arial, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt {
      width: ${contentMm}mm;
      margin: 0 auto;
      padding: 2.5mm 1.5mm 4mm;
      font-size: ${is58 ? '9pt' : '9.5pt'};
      line-height: 1.3;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .store-name {
      font-size: ${is58 ? '12.5pt' : '14.5pt'};
      font-weight: 800;
      letter-spacing: 0.4px;
      text-transform: uppercase;
      line-height: 1.15;
    }
    .store-phone {
      font-size: ${is58 ? '8.5pt' : '9pt'};
      font-weight: 600;
      margin-top: 2px;
    }
    .store-address {
      font-size: ${is58 ? '7.2pt' : '7.6pt'};
      color: #111;
      margin-top: 2px;
      line-height: 1.2;
    }
    .store-gstin {
      font-size: ${is58 ? '7.5pt' : '8pt'};
      font-weight: 600;
      margin-top: 2px;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 5px 0;
    }
    .divider-solid {
      border-top: 1px solid #000;
      margin: 5px 0;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      font-size: ${is58 ? '8.2pt' : '8.8pt'};
      margin: 1.5px 0;
    }
    .meta-label { font-weight: 600; }
    table.items {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: ${is58 ? '7.8pt' : '8.6pt'};
    }
    table.items th {
      text-align: left;
      font-weight: 700;
      padding: 3px 2px;
      border-bottom: 1px dashed #000;
    }
    table.items td {
      padding: 3px 2px;
      vertical-align: top;
      word-break: break-word;
    }
    table.items .col-id { width: ${is58 ? '11%' : '11%'}; font-family: Consolas, monospace; font-weight: 700; }
    table.items .col-name { width: ${is58 ? '41%' : '43%'}; font-weight: 600; }
    table.items .col-qty { width: ${is58 ? '12%' : '11%'}; text-align: center; }
    table.items .col-rate { width: ${is58 ? '17%' : '17%'}; text-align: right; }
    table.items .col-amt { width: ${is58 ? '19%' : '18%'}; text-align: right; font-weight: 700; }
    .sum-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58 ? '8.4pt' : '9pt'};
      margin: 2px 0;
    }
    .grand-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58 ? '11pt' : '12pt'};
      font-weight: 800;
      padding: 4px 0 2px;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      margin: 4px 0;
    }
    .footer-note {
      text-align: center;
      font-size: ${is58 ? '8pt' : '8.5pt'};
      margin-top: 8px;
      font-weight: 600;
    }
  `;
}

export function buildThermalReceiptHtml({ bill, settings = {}, paperWidthMm = 80 } = {}) {
  if (!bill) return '<!doctype html><html><body></body></html>';

  const store = bill.storeSnapshot || {};
  const restaurantName = String(store.restaurantName || settings?.restaurantName || 'ALTHAF FOOD COURT').trim();
  const phone = String(store.phone || settings?.phone || '').trim();
  const address = String(store.address || settings?.address || '').trim();
  const tax = bill.taxBreakdown || {};
  const gstin = String(tax.gstin || settings?.gstin || '').trim();

  const billNumber = bill.billNumber || bill.orderCode || '';
  const { date, time } = formatReceiptDateTime(bill.billedAt || bill.createdAt);
  const billedByName = bill.billedBy?.name || 'Admin Staff';

  const hasCustomer = Boolean(
    (bill.customerName && String(bill.customerName).trim()) ||
      (bill.customerMobile && String(bill.customerMobile).trim())
  );

  const items = Array.isArray(bill.items) ? bill.items : [];
  const subtotal = Number(bill.subtotalAmount ?? bill.totalAmount ?? 0);
  const taxAmount = Number(bill.taxAmount ?? tax.totalTaxAmount ?? 0);
  const grandTotal = Number(bill.totalAmount ?? subtotal + taxAmount);

  const customerHtml = hasCustomer
    ? `
      <div class="divider"></div>
      ${bill.customerName ? `<div class="meta-row"><span class="meta-label">Customer:</span><span>${escapeHtml(bill.customerName)}</span></div>` : ''}
      ${bill.customerMobile ? `<div class="meta-row"><span class="meta-label">Mobile:</span><span>${escapeHtml(bill.customerMobile)}</span></div>` : ''}
    `
    : '';

  let taxRowsHtml = '';
  if (tax.gstEnabled && taxAmount > 0) {
    if (tax.gstMode === GST_MODES.CGST_SGST) {
      taxRowsHtml = `
        <div class="sum-row"><span>CGST (${tax.cgstRatePercent}%)</span><span>&#8377;${formatMoney(tax.cgstAmount)}</span></div>
        <div class="sum-row"><span>SGST (${tax.sgstRatePercent}%)</span><span>&#8377;${formatMoney(tax.sgstAmount)}</span></div>
        <div class="sum-row"><span>Total Tax</span><span>&#8377;${formatMoney(taxAmount)}</span></div>
      `;
    } else if (tax.gstMode === GST_MODES.IGST) {
      taxRowsHtml = `
        <div class="sum-row"><span>IGST (${tax.igstRatePercent}%)</span><span>&#8377;${formatMoney(tax.igstAmount)}</span></div>
        <div class="sum-row"><span>Total Tax</span><span>&#8377;${formatMoney(taxAmount)}</span></div>
      `;
    }
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(billNumber)}</title>
  <style>${buildReceiptBaseCss(paperWidthMm)}</style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      <div class="store-name">${escapeHtml(restaurantName)}</div>
      ${phone ? `<div class="store-phone">Tel: ${escapeHtml(phone)}</div>` : ''}
      ${address ? `<div class="store-address">${escapeHtml(address)}</div>` : ''}
      ${tax.gstEnabled && gstin ? `<div class="store-gstin">GSTIN: ${escapeHtml(gstin)}</div>` : ''}
    </div>

    <div class="divider-solid"></div>

    <div class="meta-row"><span class="meta-label">Bill No:</span><strong>${escapeHtml(billNumber)}</strong></div>
    <div class="meta-row"><span class="meta-label">Date:</span><span>${escapeHtml(date)} &nbsp; ${escapeHtml(time)}</span></div>
    <div class="meta-row"><span class="meta-label">Billed By:</span><span>${escapeHtml(billedByName)}</span></div>
    <div class="meta-row"><span class="meta-label">Order Type:</span><strong>TAKEAWAY</strong></div>
    ${customerHtml}

    <div class="divider"></div>

    <table class="items">
      <thead>
        <tr>
          <th class="col-id">ID</th>
          <th class="col-name">Item</th>
          <th class="col-qty">Qty</th>
          <th class="col-rate">Rate</th>
          <th class="col-amt">Amt</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map((item) => {
            const unitRate = Number(item.effectiveUnitPrice ?? item.unitPrice ?? 0);
            const amt = Number(item.lineTotal ?? unitRate * Number(item.quantity || 1));
            return `
              <tr>
                <td class="col-id">${escapeHtml(formatProductCode(item))}</td>
                <td class="col-name">${escapeHtml(item.productName)}</td>
                <td class="col-qty">${escapeHtml(item.quantity)}</td>
                <td class="col-rate">${formatMoney(unitRate)}</td>
                <td class="col-amt">${formatMoney(amt)}</td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>

    <div class="divider"></div>

    <div class="sum-row"><span>Subtotal</span><span>&#8377;${formatMoney(subtotal)}</span></div>
    ${taxRowsHtml}

    <div class="grand-row">
      <span>GRAND TOTAL</span>
      <span>&#8377;${formatMoney(grandTotal)}</span>
    </div>

    <div class="meta-row"><span class="meta-label">Payment:</span><strong>${escapeHtml(bill.paymentMethod || 'CASH')} (${escapeHtml(bill.paymentStatus || 'PAID')})</strong></div>

    <div class="footer-note">Thank you! Visit Again.</div>
  </div>
</body>
</html>`;
}

export function buildTestPrintHtml({ printerName = 'Default', paperWidthMm = 80, settings = {}, billedByName = 'Admin Staff' } = {}) {
  const restaurantName = String(settings?.restaurantName || 'ALTHAF FOOD COURT').trim();
  const phone = String(settings?.phone || '').trim();
  const address = String(settings?.address || '').trim();
  const now = formatReceiptDateTime(new Date().toISOString());

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Thermal Printer Test</title>
  <style>${buildReceiptBaseCss(paperWidthMm)}</style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      <div class="store-name">${escapeHtml(restaurantName)}</div>
      ${phone ? `<div class="store-phone">Tel: ${escapeHtml(phone)}</div>` : ''}
      ${address ? `<div class="store-address">${escapeHtml(address)}</div>` : ''}
    </div>
    <div class="divider-solid"></div>
    <div class="center" style="font-weight:800; margin:4px 0;">THERMAL PRINTER TEST SLIP</div>
    <div class="divider"></div>
    <div class="meta-row"><span class="meta-label">Printer:</span><span>${escapeHtml(printerName)}</span></div>
    <div class="meta-row"><span class="meta-label">Paper Width:</span><strong>${escapeHtml(paperWidthMm)}mm</strong></div>
    <div class="meta-row"><span class="meta-label">Staff:</span><span>${escapeHtml(billedByName)}</span></div>
    <div class="meta-row"><span class="meta-label">Time:</span><span>${escapeHtml(now.date)} ${escapeHtml(now.time)}</span></div>
    <div class="divider"></div>
    <table class="items">
      <thead>
        <tr>
          <th class="col-id">ID</th>
          <th class="col-name">Sample Item</th>
          <th class="col-qty">Qty</th>
          <th class="col-rate">Rate</th>
          <th class="col-amt">Amt</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="col-id">001</td>
          <td class="col-name">Width Calibration Test</td>
          <td class="col-qty">1</td>
          <td class="col-rate">100</td>
          <td class="col-amt">100</td>
        </tr>
      </tbody>
    </table>
    <div class="divider"></div>
    <div class="grand-row"><span>ALIGNMENT OK</span><span>${escapeHtml(paperWidthMm)}MM</span></div>
    <div class="footer-note">Printer Test Complete</div>
  </div>
</body>
</html>`;
}

export async function printReceiptHtmlWithBridge({
  html,
  printerName = '',
  paperWidthMm = 80,
  silent = true,
} = {}) {
  const bridge = typeof window !== 'undefined' ? window.__ALTAF_DESKTOP__ : null;
  if (bridge && typeof bridge.printReceiptHtml === 'function') {
    return bridge.printReceiptHtml({
      html,
      printerName,
      paperWidthMm: Number(paperWidthMm) === 58 ? 58 : 80,
      silent: Boolean(silent),
    });
  }

  // Standard Web Browser fallback: hidden iframe print trigger so POS page stays intact
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined') {
        resolve({ ok: false, code: 'NO_DOM', error: 'Document context unavailable.' });
        return;
      }
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      const cleanup = () => {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      };

      const doc = iframe.contentWindow?.document;
      if (!doc) {
        cleanup();
        resolve({ ok: false, code: 'BROWSER_PRINT_FAILED', error: 'Unable to open browser print frame.' });
        return;
      }
      doc.open();
      doc.write(html);
      doc.close();

      window.setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          cleanup();
          resolve({ ok: true, mode: 'browser', printerName: 'Browser Print Dialog', paperWidthMm });
        } catch (err) {
          cleanup();
          resolve({ ok: false, code: 'BROWSER_PRINT_FAILED', error: err.message || 'Browser print failed.' });
        }
      }, 150);
    } catch (err) {
      resolve({ ok: false, code: 'BROWSER_PRINT_FAILED', error: err.message || 'Browser print failed.' });
    }
  });
}
