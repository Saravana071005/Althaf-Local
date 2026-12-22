import officialLogoImg from '../../../../shared/assets/althaf-logo.jpg';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const MARGIN_BOTTOM = 44;

function sanitizePdfText(raw) {
  return String(raw ?? '')
    .replace(/\u20B9/g, 'Rs. ')
    .replace(/\u00D7/g, 'x')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pdfStringLiteral(text) {
  return `(${sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')})`;
}

function fmtMoney(amount) {
  const num = Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100;
  const isWhole = Math.abs(num - Math.round(num)) < 0.005;
  return `Rs. ${num.toLocaleString('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return sanitizePdfText(
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  );
}

function fmtDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return sanitizePdfText(
    d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  );
}

function wrapText(text, maxWidthPt, fontSize = 9) {
  const clean = sanitizePdfText(text);
  if (!clean) return [''];
  // Conservative Helvetica average advance (~0.52 * fontSize)
  const maxChars = Math.max(8, Math.floor(maxWidthPt / (fontSize * 0.53)));
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (word.length > maxChars) {
        let rest = word;
        while (rest.length > maxChars) {
          lines.push(rest.slice(0, maxChars));
          rest = rest.slice(maxChars);
        }
        current = rest;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function loadLogoJpegBytes() {
  try {
    const res = await fetch(officialLogoImg);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return null;
    }
    return { bytes, width: 385, height: 380 };
  } catch {
    return null;
  }
}

class PdfDocBuilder {
  constructor(title, subtitle, logoInfo) {
    this.title = title;
    this.subtitle = subtitle;
    this.logoInfo = logoInfo;
    this.pages = [];
    this.curOps = [];
    this.cursorTop = 0;
    this.newPage(true);
  }

  newPage(isFirst = false) {
    if (this.curOps.length > 0) {
      this.pages.push(this.curOps);
    }
    this.curOps = [];

    if (isFirst) {
      // Deep Navy header banner (#172947)
      this.fillRect(0, 0, PAGE_W, 84, [0.09, 0.161, 0.278]);
      this.fillRect(0, 84, PAGE_W, 3, [0.78, 0.824, 0.886]); // #C7D2E2 silver bar

      if (this.logoInfo) {
        // White pill behind circular logo artwork + JPEG image XObject
        this.fillRect(MARGIN_X, 14, 56, 56, [1, 1, 1]);
        this.drawImage(MARGIN_X + 3, 17, 50, 49.35);
      }

      const textX = this.logoInfo ? MARGIN_X + 70 : MARGIN_X;
      this.drawText('ALTHAF FOOD COURT', textX, 34, 16, true, [1, 1, 1]);
      this.drawText(this.title, textX, 53, 11, true, [0.78, 0.824, 0.886]);
      this.drawText(this.subtitle, textX, 69, 8.5, false, [0.86, 0.9, 0.95]);
      this.drawText(
        `Generated: ${fmtDateTime(new Date().toISOString())}`,
        PAGE_W - MARGIN_X,
        34,
        8,
        false,
        [0.78, 0.824, 0.886],
        'right'
      );
      this.cursorTop = 104;
    } else {
      this.fillRect(0, 0, PAGE_W, 38, [0.09, 0.161, 0.278]);
      this.drawText(`ALTHAF FOOD COURT | ${this.title}`, MARGIN_X, 24, 9.5, true, [1, 1, 1]);
      this.drawText('Continued', PAGE_W - MARGIN_X, 24, 8.5, false, [0.78, 0.824, 0.886], 'right');
      this.cursorTop = 54;
    }
  }

  ensureSpace(neededHeight) {
    if (this.cursorTop + neededHeight > PAGE_H - MARGIN_BOTTOM) {
      this.newPage(false);
    }
  }

  fillRect(left, top, width, height, rgb) {
    const y = PAGE_H - top - height;
    this.curOps.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ${left.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`
    );
  }

  strokeRect(left, top, width, height, rgb = [0.863, 0.89, 0.925], lineWidth = 0.75) {
    const y = PAGE_H - top - height;
    this.curOps.push(
      `${lineWidth.toFixed(2)} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${left.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re S`
    );
  }

  drawLine(x1, top1, x2, top2, rgb = [0.863, 0.89, 0.925], lineWidth = 0.7) {
    const y1 = PAGE_H - top1;
    const y2 = PAGE_H - top2;
    this.curOps.push(
      `${lineWidth.toFixed(2)} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
    );
  }

  drawImage(left, top, width, height) {
    const y = PAGE_H - top - height;
    this.curOps.push(
      `q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${left.toFixed(2)} ${y.toFixed(2)} cm /Im1 Do Q`
    );
  }

  drawText(text, left, baselineTop, fontSize = 9.5, bold = false, rgb = [0.09, 0.161, 0.278], align = 'left') {
    const clean = sanitizePdfText(text);
    const fontKey = bold ? '/F2' : '/F1';
    let x = left;
    if (align === 'right') {
      x = left - clean.length * (fontSize * 0.5);
    }
    const y = PAGE_H - baselineTop;
    this.curOps.push(
      `BT ${fontKey} ${fontSize.toFixed(1)} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${pdfStringLiteral(clean)} Tj ET`
    );
  }

  drawSummaryCards(boxes) {
    const gap = 10;
    const cardW = (CONTENT_W - gap * (boxes.length - 1)) / boxes.length;
    const cardH = 44;
    this.ensureSpace(cardH + 14);
    boxes.forEach((box, idx) => {
      const x = MARGIN_X + idx * (cardW + gap);
      this.fillRect(x, this.cursorTop, cardW, cardH, [0.961, 0.969, 0.98]); // #F5F7FA
      this.strokeRect(x, this.cursorTop, cardW, cardH, [0.78, 0.824, 0.886], 0.8);
      this.drawText(box.label.toUpperCase(), x + 10, this.cursorTop + 15, 7.5, true, [0.392, 0.455, 0.545]);
      this.drawText(String(box.value), x + 10, this.cursorTop + 34, 12.5, true, [0.09, 0.161, 0.278]);
    });
    this.cursorTop += cardH + 16;
  }

  drawTableHeader(cols) {
    this.ensureSpace(24);
    this.fillRect(MARGIN_X, this.cursorTop, CONTENT_W, 22, [0.933, 0.949, 0.973]); // #EEF2F8
    this.strokeRect(MARGIN_X, this.cursorTop, CONTENT_W, 22, [0.78, 0.824, 0.886], 0.75);
    let x = MARGIN_X;
    for (const col of cols) {
      this.drawText(col.label.toUpperCase(), x + 6, this.cursorTop + 14.5, 7.5, true, [0.09, 0.161, 0.278]);
      x += col.width;
    }
    this.cursorTop += 22;
  }

  drawTableRow(cols, values, zebra = false) {
    const wrapped = cols.map((col, idx) => wrapText(values[idx] ?? '-', col.width - 12, 8.5));
    const maxLines = Math.max(1, ...wrapped.map((w) => w.length));
    const rowH = Math.max(20, maxLines * 11 + 8);

    if (this.cursorTop + rowH > PAGE_H - MARGIN_BOTTOM) {
      this.newPage(false);
      this.drawTableHeader(cols);
    }

    if (zebra) {
      this.fillRect(MARGIN_X, this.cursorTop, CONTENT_W, rowH, [0.969, 0.976, 0.988]);
    } else {
      this.fillRect(MARGIN_X, this.cursorTop, CONTENT_W, rowH, [1, 1, 1]);
    }
    this.drawLine(MARGIN_X, this.cursorTop + rowH, MARGIN_X + CONTENT_W, this.cursorTop + rowH);

    let x = MARGIN_X;
    cols.forEach((col, cIdx) => {
      const lines = wrapped[cIdx];
      lines.forEach((line, lIdx) => {
        this.drawText(
          line,
          x + 6,
          this.cursorTop + 13 + lIdx * 11,
          8.5,
          Boolean(col.bold),
          col.muted ? [0.392, 0.455, 0.545] : [0.09, 0.161, 0.278]
        );
      });
      x += col.width;
    });

    this.cursorTop += rowH;
  }

  finalizeBytes() {
    if (this.curOps.length > 0) {
      this.pages.push(this.curOps);
      this.curOps = [];
    }

    const totalPages = this.pages.length;
    this.pages.forEach((ops, idx) => {
      const savedOps = this.curOps;
      this.curOps = ops;
      const footerTop = PAGE_H - 22;
      this.drawLine(MARGIN_X, footerTop - 8, PAGE_W - MARGIN_X, footerTop - 8);
      this.drawText(
        'ALTHAF FOOD COURT • Official Dining Customer Record',
        MARGIN_X,
        footerTop + 4,
        7.5,
        false,
        [0.392, 0.455, 0.545]
      );
      this.drawText(
        `Page ${idx + 1} of ${totalPages}`,
        PAGE_W - MARGIN_X,
        footerTop + 4,
        7.5,
        true,
        [0.09, 0.161, 0.278],
        'right'
      );
      this.curOps = savedOps;
    });

    const enc = new TextEncoder();
    const parts = [];
    let byteLen = 0;
    const offsets = [0]; // obj 0 free

    const pushAscii = (str) => {
      const b = enc.encode(str);
      parts.push(b);
      byteLen += b.length;
    };
    const pushBytes = (bytes) => {
      parts.push(bytes);
      byteLen += bytes.length;
    };

    pushAscii('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    // Allocate fixed object IDs cleanly
    const hasLogo = Boolean(this.logoInfo);
    const catalogId = 1;
    const pagesId = 2;
    const f1Id = 3;
    const f2Id = 4;
    const imId = hasLogo ? 5 : null;
    const firstPageObjId = hasLogo ? 6 : 5;

    const pageObjIds = [];
    const contentObjIds = [];
    for (let i = 0; i < totalPages; i += 1) {
      pageObjIds.push(firstPageObjId + i * 2);
      contentObjIds.push(firstPageObjId + i * 2 + 1);
    }

    const writeObj = (objNum, bodyWriter) => {
      offsets[objNum] = byteLen;
      pushAscii(`${objNum} 0 obj\n`);
      bodyWriter();
      pushAscii('\nendobj\n');
    };

    writeObj(catalogId, () => {
      pushAscii(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    });

    writeObj(pagesId, () => {
      const kids = pageObjIds.map((id) => `${id} 0 R`).join(' ');
      pushAscii(`<< /Type /Pages /Kids [ ${kids} ] /Count ${totalPages} >>`);
    });

    writeObj(f1Id, () => {
      pushAscii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    });

    writeObj(f2Id, () => {
      pushAscii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    });

    if (hasLogo && imId !== null) {
      writeObj(imId, () => {
        const { bytes, width, height } = this.logoInfo;
        pushAscii(
          `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`
        );
        pushBytes(bytes);
        pushAscii('\nendstream');
      });
    }

    const xObjectRes = hasLogo && imId !== null ? ` /XObject << /Im1 ${imId} 0 R >>` : '';

    for (let i = 0; i < totalPages; i += 1) {
      const pId = pageObjIds[i];
      const cId = contentObjIds[i];
      const streamBytes = enc.encode(this.pages[i].join('\n'));

      writeObj(pId, () => {
        pushAscii(
          `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >>${xObjectRes} >> /Contents ${cId} 0 R >>`
        );
      });

      writeObj(cId, () => {
        pushAscii(`<< /Length ${streamBytes.length} >>\nstream\n`);
        pushBytes(streamBytes);
        pushAscii('\nendstream');
      });
    }

    const xrefOffset = byteLen;
    const totalObjs = offsets.length;
    pushAscii(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
    for (let id = 1; id < totalObjs; id += 1) {
      pushAscii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }
    pushAscii(`trailer\n<< /Size ${totalObjs} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

    const out = new Uint8Array(byteLen);
    let pos = 0;
    for (const part of parts) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }
}

function triggerPdfDownload(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const ORDER_COLS = [
  { label: 'Order', width: 50, bold: true },
  { label: 'Date & Time', width: 88, muted: true },
  { label: 'Items & Qty', width: 150 },
  { label: 'Table / Type', width: 65 },
  { label: 'Bill', width: 54, bold: true },
  { label: 'Method', width: 44 },
  { label: 'Status', width: 72.28 },
];

function formatOrderRow(ord) {
  const itemsText = (ord.items || [])
    .map((i) => `${i.productName} x${i.quantity}`)
    .join(', ');
  const tableStr =
    ord.orderType === 'TAKEAWAY' || !ord.tableNumber
      ? 'TAKEAWAY'
      : `T-${String(ord.tableNumber).padStart(2, '0')} / ${ord.orderType === 'DINE_IN' ? 'DINING' : ord.orderType || 'DINING'}`;
  const statusStr = `${ord.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID'} | ${ord.orderStatus}`;
  const savingsParts = [];
  if (Number(ord.productOfferDiscountAmount || 0) > 0) {
    savingsParts.push(`Offer -${fmtMoney(ord.productOfferDiscountAmount)}`);
  }
  if (Number(ord.couponDiscountAmount || 0) > 0) {
    savingsParts.push(`${ord.appliedCoupon?.code || 'COUPON'} -${fmtMoney(ord.couponDiscountAmount)}`);
  }
  const billText = savingsParts.length
    ? `${fmtMoney(ord.totalAmount)}\n(${savingsParts.join(', ')})`
    : fmtMoney(ord.totalAmount);
  return [
    ord.orderCode || '-',
    fmtDateTime(ord.createdAt),
    itemsText || '-',
    tableStr,
    billText,
    ord.paymentMethod || '-',
    statusStr,
  ];
}

export async function downloadCustomerListPdf({ customers = [], summary = {} }) {
  const logoInfo = await loadLogoJpegBytes();
  const doc = new PdfDocBuilder(
    'Customer Directory Report',
    'Unique Dining Customers (Normalized Mobile Records)',
    logoInfo
  );

  doc.drawSummaryCards([
    { label: 'Total Customers', value: summary.totalCustomers ?? customers.length },
    { label: 'Total Orders', value: summary.totalOrders ?? customers.reduce((s, c) => s + Number(c.totalOrders || 0), 0) },
    { label: 'Total Amount Spent', value: fmtMoney(summary.totalRevenue ?? customers.reduce((s, c) => s + Number(c.totalAmountSpent || 0), 0)) },
    { label: 'Repeat Diners', value: summary.repeatCustomers ?? customers.filter((c) => Number(c.totalOrders) > 1).length },
  ]);

  const cols = [
    { label: 'Customer Name', width: 120, bold: true },
    { label: 'Mobile Number', width: 92 },
    { label: 'Total Orders', width: 64, bold: true },
    { label: 'Total Spent', width: 82, bold: true },
    { label: 'First Order', width: 82, muted: true },
    { label: 'Last Order', width: 83.28, muted: true },
  ];

  doc.drawTableHeader(cols);
  if (customers.length === 0) {
    doc.drawTableRow(cols, ['No customer records yet', '-', '0', 'Rs. 0', '-', '-'], false);
  } else {
    customers.forEach((c, idx) => {
      doc.drawTableRow(
        cols,
        [
          c.name,
          c.mobileNumber,
          `${c.totalOrders} ${c.totalOrders === 1 ? 'Order' : 'Orders'}`,
          fmtMoney(c.totalAmountSpent),
          fmtDate(c.firstOrderDate),
          fmtDate(c.lastOrderDate),
        ],
        idx % 2 === 1
      );
    });
  }

  const bytes = doc.finalizeBytes();
  triggerPdfDownload(bytes, 'althaf-food-court-customer-list.pdf');
}

export async function downloadIndividualCustomerHistoryPdf({ customer, orders = [] }) {
  const logoInfo = await loadLogoJpegBytes();
  const doc = new PdfDocBuilder(
    `Customer Order History - ${customer?.name || 'Customer'}`,
    `Mobile: ${customer?.mobileNumber || '-'} | Complete Verified Dining Record`,
    logoInfo
  );

  doc.drawSummaryCards([
    { label: 'Customer Name', value: customer?.name || '-' },
    { label: 'Mobile Number', value: customer?.mobileNumber || '-' },
    { label: 'Total Orders', value: customer?.totalOrders ?? orders.length },
    { label: 'Total Spent', value: fmtMoney(customer?.totalAmountSpent ?? 0) },
  ]);

  doc.drawText(
    `First Order: ${fmtDate(customer?.firstOrderDate)}   |   Last Order: ${fmtDate(customer?.lastOrderDate)}`,
    MARGIN_X,
    doc.cursorTop + 4,
    8.5,
    false,
    [0.392, 0.455, 0.545]
  );
  doc.cursorTop += 16;

  doc.drawTableHeader(ORDER_COLS);
  if (orders.length === 0) {
    doc.drawTableRow(ORDER_COLS, ['-', '-', 'No orders found', '-', '-', '-', '-'], false);
  } else {
    orders.forEach((ord, idx) => {
      doc.drawTableRow(ORDER_COLS, formatOrderRow(ord), idx % 2 === 1);
    });
  }

  const bytes = doc.finalizeBytes();
  const safeMob = sanitizePdfText(customer?.mobileNumber || 'customer').replace(/[^0-9a-zA-Z_-]/g, '');
  triggerPdfDownload(bytes, `althaf-customer-${safeMob}-history.pdf`);
}

export async function downloadCompleteCustomersHistoryPdf({ entries = [], summary = {} }) {
  const logoInfo = await loadLogoJpegBytes();
  const doc = new PdfDocBuilder(
    'Complete Customer Order History Report',
    'All Customers & Individual Linked Dining Orders',
    logoInfo
  );

  doc.drawSummaryCards([
    { label: 'Unique Customers', value: summary.totalCustomers ?? entries.length },
    { label: 'Total Orders', value: summary.totalOrders ?? entries.reduce((s, e) => s + Number(e.customer?.totalOrders || 0), 0) },
    { label: 'Total Spending', value: fmtMoney(summary.totalRevenue ?? entries.reduce((s, e) => s + Number(e.customer?.totalAmountSpent || 0), 0)) },
  ]);

  entries.forEach(({ customer, orders }) => {
    doc.ensureSpace(64);
    doc.fillRect(MARGIN_X, doc.cursorTop, CONTENT_W, 24, [0.09, 0.161, 0.278]);
    doc.drawText(
      `${customer.name}  |  Mobile: ${customer.mobileNumber}`,
      MARGIN_X + 8,
      doc.cursorTop + 15.5,
      9.5,
      true,
      [1, 1, 1]
    );
    doc.drawText(
      `${customer.totalOrders} Orders  |  Spent: ${fmtMoney(customer.totalAmountSpent)}`,
      PAGE_W - MARGIN_X - 8,
      doc.cursorTop + 15.5,
      8.5,
      true,
      [0.78, 0.824, 0.886],
      'right'
    );
    doc.cursorTop += 26;

    doc.drawTableHeader(ORDER_COLS);
    if (!orders || orders.length === 0) {
      doc.drawTableRow(ORDER_COLS, ['-', '-', 'No orders found', '-', '-', '-', '-'], false);
    } else {
      orders.forEach((ord, idx) => {
        doc.drawTableRow(ORDER_COLS, formatOrderRow(ord), idx % 2 === 1);
      });
    }
    doc.cursorTop += 12;
  });

  const bytes = doc.finalizeBytes();
  triggerPdfDownload(bytes, 'althaf-food-court-complete-order-history.pdf');
}
