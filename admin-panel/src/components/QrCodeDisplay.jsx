import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { canRenderQrUrl, IS_DESKTOP_SHELL, isLocalOrPrivateUrl, isValidHttpUrl } from '../api/client';

export async function generateQrDataUrl(text, width = 360) {
  return QRCode.toDataURL(text, {
    width,
    margin: 2,
    color: { dark: '#172947', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });
}

function escapeHtmlText(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function downloadBrandedQrPng({
  heading,
  targetUrl,
  restaurantName = 'ALTHAF FOOD COURT',
  subtitle = 'SCAN TO ORDER ONLINE',
  caption = '',
  fileName = 'althaf-food-court-qr.png',
  requirePublicUrl = false,
}) {
  if (!isValidHttpUrl(targetUrl)) {
    throw new Error('Cannot generate QR PNG: Target Website URL is missing or invalid.');
  }
  if ((requirePublicUrl || (!IS_DESKTOP_SHELL && import.meta.env.PROD)) && isLocalOrPrivateUrl(targetUrl)) {
    throw new Error('Cannot download a localhost or private-IP QR code. Configure your deployed HTTPS domain first.');
  }

  const qrDataUrl = await generateQrDataUrl(targetUrl, 440);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = qrDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 820;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F5F7FA';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#C7D2E2';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = '#172947';
  ctx.fillRect(24, 24, canvas.width - 48, 136);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px Montserrat, sans-serif';
  ctx.fillText(restaurantName, canvas.width / 2, 86);
  ctx.fillStyle = '#C7D2E2';
  ctx.font = 'bold 16px Poppins, sans-serif';
  ctx.fillText(subtitle, canvas.width / 2, 128);

  ctx.fillStyle = '#172947';
  ctx.font = 'bold 38px Montserrat, sans-serif';
  ctx.fillText(heading || restaurantName, canvas.width / 2, 224, canvas.width - 64);
  if (caption) {
    ctx.fillStyle = '#64748B';
    ctx.font = '600 18px Inter, sans-serif';
    ctx.fillText(caption, canvas.width / 2, 258, canvas.width - 64);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(100, 286, 440, 440);
  ctx.strokeStyle = '#DCE3EC';
  ctx.lineWidth = 2;
  ctx.strokeRect(100, 286, 440, 440);
  ctx.drawImage(img, 120, 306, 400, 400);

  ctx.fillStyle = '#172947';
  ctx.font = '600 15px Inter, sans-serif';
  ctx.fillText(targetUrl, canvas.width / 2, 768, canvas.width - 64);

  const link = document.createElement('a');
  link.download = fileName;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export async function downloadBrandedTableQrPng({
  tableNumber,
  targetUrl,
  restaurantName = 'ALTHAF FOOD COURT',
  subtitle = 'SCAN FOR DINE-IN MENU & ORDERING',
  caption = 'Seating Capacity: 4 Members • Dine-In Only',
  filePrefix = 'althaf-food-court-table',
  requirePublicUrl = false,
}) {
  const padded = String(tableNumber).padStart(2, '0');
  return downloadBrandedQrPng({
    heading: `TABLE ${padded}`,
    targetUrl,
    restaurantName,
    subtitle,
    caption,
    fileName: `${filePrefix}-${padded}-qr.png`,
    requirePublicUrl,
  });
}

/**
 * Prints one or more branded QR cards via a clean hidden iframe so it works
 * consistently in both Electron Desktop and standard Chromium browsers.
 */
export async function printBrandedQrSheet(cards = [], { documentTitle = 'ALTHAF FOOD COURT QR Codes' } = {}) {
  const validCards = (Array.isArray(cards) ? cards : []).filter(
    (c) => c && isValidHttpUrl(c.targetUrl) && !isLocalOrPrivateUrl(c.targetUrl)
  );
  if (validCards.length === 0) {
    throw new Error('No valid public QR URLs available to print.');
  }

  const renderedCards = await Promise.all(
    validCards.map(async (card) => ({
      ...card,
      qrDataUrl: await generateQrDataUrl(card.targetUrl, 420),
    }))
  );

  const cardsHtml = renderedCards
    .map(
      (c) => `
      <div class="qr-print-card">
        <div class="qr-print-card__head">
          <div class="qr-print-card__brand">${escapeHtmlText(c.restaurantName || 'ALTHAF FOOD COURT')}</div>
          <div class="qr-print-card__sub">${escapeHtmlText(c.subtitle || 'SCAN TO ORDER')}</div>
        </div>
        <div class="qr-print-card__title">${escapeHtmlText(c.heading || '')}</div>
        ${c.caption ? `<div class="qr-print-card__caption">${escapeHtmlText(c.caption)}</div>` : ''}
        <div class="qr-print-card__box">
          <img src="${c.qrDataUrl}" alt="${escapeHtmlText(c.heading || 'QR Code')}" />
        </div>
        <div class="qr-print-card__url">${escapeHtmlText(c.targetUrl)}</div>
      </div>`
    )
    .join('');

  const single = renderedCards.length === 1;
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtmlText(documentTitle)}</title>
    <style>
      @page { size: auto; margin: 12mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        color: #172947;
        background: #ffffff;
      }
      .qr-print-grid {
        display: grid;
        grid-template-columns: ${single ? 'minmax(280px, 380px)' : 'repeat(2, minmax(260px, 1fr))'};
        justify-content: center;
        gap: 18px;
      }
      .qr-print-card {
        border: 2px solid #172947;
        border-radius: 14px;
        padding: 14px;
        text-align: center;
        background: #f8fafc;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .qr-print-card__head {
        background: #172947;
        color: #ffffff;
        border-radius: 9px;
        padding: 10px 12px;
        margin-bottom: 12px;
      }
      .qr-print-card__brand {
        font-size: 16px;
        font-weight: 800;
        letter-spacing: 0.04em;
      }
      .qr-print-card__sub {
        font-size: 11px;
        font-weight: 600;
        color: #cbd5e1;
        margin-top: 2px;
        letter-spacing: 0.06em;
      }
      .qr-print-card__title {
        font-size: 22px;
        font-weight: 800;
        margin-bottom: 4px;
      }
      .qr-print-card__caption {
        font-size: 12px;
        color: #475569;
        margin-bottom: 10px;
      }
      .qr-print-card__box {
        display: inline-block;
        padding: 10px;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
      }
      .qr-print-card__box img {
        display: block;
        width: ${single ? '260px' : '200px'};
        height: ${single ? '260px' : '200px'};
      }
      .qr-print-card__url {
        margin-top: 10px;
        font-size: 10px;
        color: #334155;
        word-break: break-all;
      }
    </style>
  </head>
  <body>
    <div class="qr-print-grid">${cardsHtml}</div>
  </body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '820px';
  iframe.style.height = '620px';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  await new Promise((resolve) => {
    let settled = false;
    const triggerPrint = async () => {
      if (settled) return;
      settled = true;
      try {
        const win = iframe.contentWindow;
        const doc = iframe.contentDocument;
        const imgs = doc ? Array.from(doc.querySelectorAll('img')) : [];
        await Promise.all(
          imgs.map((el) => (typeof el.decode === 'function' ? el.decode().catch(() => {}) : Promise.resolve()))
        );
        if (win) {
          win.onafterprint = cleanup;
          win.focus();
          win.print();
        }
      } finally {
        window.setTimeout(cleanup, 2500);
        resolve();
      }
    };
    iframe.onload = triggerPrint;
    iframe.srcdoc = html;
    window.setTimeout(triggerPrint, 350);
  });
}

export default function QrCodeDisplay({ value, size = 180, alt = 'QR Code', requirePublicUrl = false }) {
  const [dataUrl, setDataUrl] = useState('');
  const rawValue = String(value || '').trim();
  const isUpiUri = /^upi:\/\/pay\?/i.test(rawValue);
  const invalidOrBlocked = !rawValue || (!isUpiUri && !canRenderQrUrl(rawValue, { requirePublic: requirePublicUrl }));

  useEffect(() => {
    let active = true;
    if (invalidOrBlocked) {
      setDataUrl('');
      return undefined;
    }
    generateQrDataUrl(rawValue, Math.max(size * 2, 280))
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [rawValue, size, invalidOrBlocked]);

  if (invalidOrBlocked || !dataUrl) {
    return (
      <div
        style={{
          width: size,
          height: size,
          background: invalidOrBlocked ? '#FEF2F2' : '#EEF2F8',
          borderRadius: 10,
          border: invalidOrBlocked ? '1px dashed #991B1B' : '1px solid #C7D2E2',
          padding: 8,
          textAlign: 'center',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: invalidOrBlocked ? '#991B1B' : '#172947',
          fontSize: '0.76rem',
          fontWeight: 600,
        }}
      >
        {!rawValue
          ? 'QR Not Generated'
          : invalidOrBlocked
          ? 'Invalid / Blocked URL'
          : 'Generating QR...'}
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: 10,
        background: '#FFFFFF',
        padding: 6,
        border: '1px solid #DCE3EC',
      }}
    />
  );
}
