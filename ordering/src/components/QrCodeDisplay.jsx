import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export async function generateQrDataUrl(text, width = 360) {
  return QRCode.toDataURL(text, {
    width,
    margin: 2,
    color: { dark: '#172947', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });
}

export async function downloadOrderQrPng({
  orderCode,
  targetUrl,
  restaurantName = 'ALTHAF FOOD COURT',
}) {
  if (!orderCode || !targetUrl) {
    throw new Error('Order identification QR is not ready yet.');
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
  canvas.height = 780;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F5F7FA';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#C7D2E2';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = '#172947';
  ctx.fillRect(24, 24, canvas.width - 48, 124);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = 'bold 30px Montserrat, sans-serif';
  ctx.fillText(restaurantName, canvas.width / 2, 78);
  ctx.fillStyle = '#C7D2E2';
  ctx.font = 'bold 15px Poppins, sans-serif';
  ctx.fillText('ORDER IDENTIFICATION QR', canvas.width / 2, 116);

  ctx.fillStyle = '#172947';
  ctx.font = 'bold 44px Montserrat, sans-serif';
  ctx.fillText(`ORDER ${orderCode}`, canvas.width / 2, 208);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(100, 248, 440, 440);
  ctx.strokeStyle = '#DCE3EC';
  ctx.lineWidth = 2;
  ctx.strokeRect(100, 248, 440, 440);
  ctx.drawImage(img, 120, 268, 400, 400);

  ctx.fillStyle = '#475569';
  ctx.font = '600 15px Inter, sans-serif';
  ctx.fillText('Show or scan to view live kitchen order status', canvas.width / 2, 730);

  const safeCode = String(orderCode).replace(/[^a-zA-Z0-9_-]/g, '');
  const link = document.createElement('a');
  link.download = `althaf-order-${safeCode}-qr.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export default function QrCodeDisplay({ value, size = 180, alt = 'Order Identification QR Code' }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return undefined;
    }
    generateQrDataUrl(value, Math.max(size * 2, 300))
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{
          width: size,
          height: size,
          background: '#EEF2F8',
          borderRadius: 12,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#172947',
          fontSize: '0.78rem',
          fontWeight: 600,
        }}
      >
        Generating QR...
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
        borderRadius: 12,
        background: '#FFFFFF',
        padding: 8,
        border: '1px solid #DCE3EC',
        display: 'block',
      }}
    />
  );
}
