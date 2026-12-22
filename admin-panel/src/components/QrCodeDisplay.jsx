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

export async function downloadBrandedTableQrPng({
  tableNumber,
  targetUrl,
  restaurantName = 'ALTHAF FOOD COURT',
  subtitle = 'SCAN FOR DINE-IN MENU & AVAILABILITY',
  caption = 'Seating Capacity: 4 Members • Dine-In Only',
  filePrefix = 'althaf-food-court-table',
  requirePublicUrl = false,
}) {
  if (!isValidHttpUrl(targetUrl)) {
    throw new Error('Cannot generate Table QR PNG: Target Website URL is missing or invalid.');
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

  const formattedTable = `TABLE ${String(tableNumber).padStart(2, '0')}`;
  ctx.fillStyle = '#172947';
  ctx.font = 'bold 42px Montserrat, sans-serif';
  ctx.fillText(formattedTable, canvas.width / 2, 224);
  ctx.fillStyle = '#64748B';
  ctx.font = '600 18px Inter, sans-serif';
  ctx.fillText(caption, canvas.width / 2, 258);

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
  link.download = `${filePrefix}-${String(tableNumber).padStart(2, '0')}-qr.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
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
