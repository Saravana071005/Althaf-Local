import React, { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ShieldAlert, KeyRound } from 'lucide-react';
import BrandLogo from '../../../../shared/components/BrandLogo.jsx';
import { apiRequest } from '../api/client';

export default function QrNoticePage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const tokenParam = searchParams.get('t') || searchParams.get('token') || '';
  const refParam = searchParams.get('ref') || '';

  const [notice, setNotice] = useState({
    referenceCode: refParam ? `Table Reference: ${refParam.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12)}` : null,
    message: 'This QR code is available for authorized staff only.',
  });

  useEffect(() => {
    if (!tokenParam) return;
    apiRequest(`/api/waiter/qr/public-notice?t=${encodeURIComponent(tokenParam)}`)
      .then((res) => {
        if (res?.message) {
          setNotice({
            referenceCode: res.referenceCode || null,
            message: res.message,
          });
        }
      })
      .catch(() => {
        // Retain safe generic message on error or rate limit
      });
  }, [tokenParam]);

  return (
    <div className="waiter-notice-screen">
      <div className="card waiter-notice-card">
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.75rem' }}>
          <BrandLogo size="md" showWordmark={false} />
        </div>
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: '50%',
            background: '#eef2f7',
            color: 'var(--brand-navy)',
            display: 'grid',
            placeItems: 'center',
            margin: '0 auto 0.9rem',
          }}
        >
          <ShieldAlert size={26} />
        </div>

        <h1
          style={{
            margin: '0 0 0.5rem',
            fontFamily: 'var(--font-heading)',
            fontSize: '1.22rem',
            color: 'var(--brand-navy)',
          }}
        >
          ALTHAF FOOD COURT
        </h1>

        <p style={{ margin: '0 0 0.75rem', fontSize: '0.96rem', fontWeight: 600, color: 'var(--text-primary)' }}>
          {notice.message}
        </p>

        {notice.referenceCode ? (
          <div
            style={{
              display: 'inline-block',
              padding: '0.35rem 0.85rem',
              borderRadius: '999px',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-secondary)',
              fontSize: '0.82rem',
              fontWeight: 600,
              marginBottom: '1.2rem',
            }}
          >
            {notice.referenceCode}
          </div>
        ) : (
          <div style={{ marginBottom: '1rem' }} />
        )}

        <div style={{ borderTop: '1px solid var(--border-default)', paddingTop: '1rem' }}>
          <Link
            to="/login"
            state={{ from: `${location.pathname}${location.search || ''}` }}
            className="btn btn-secondary btn-sm"
          >
            <KeyRound size={14} /> Authorized Staff Login
          </Link>
        </div>
      </div>
    </div>
  );
}
