import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, QrCode } from 'lucide-react';
import { formatTableLabel } from '../../../../shared/utils/formatters.js';
import QrScannerPanel from '../components/QrScannerPanel';
import WaiterShell from '../components/WaiterShell';
import { useWaiter } from '../context/WaiterContext';

export default function ScannerPage() {
  const { scanQrToken, authorizedTablesToday, businessDate, showToast } = useWaiter();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [urlScanError, setUrlScanError] = useState('');
  const urlTokenProcessedRef = useRef('');

  const processUrlToken = useCallback(
    async (rawToken) => {
      try {
        setUrlScanError('');
        const res = await scanQrToken(rawToken);
        showToast(`Table 0${res.tableNumber} unlocked.`, 'success');
        navigate(`/table/${res.tableNumber}`, { replace: true });
      } catch (err) {
        setUrlScanError(err.message || 'QR code validation failed.');
      }
    },
    [scanQrToken, showToast, navigate]
  );

  // If authenticated waiter opens a scanned QR URL directly (?t=...)
  useEffect(() => {
    const urlToken = searchParams.get('t') || searchParams.get('token');
    if (urlToken && urlTokenProcessedRef.current !== urlToken) {
      urlTokenProcessedRef.current = urlToken;
      setSearchParams({}, { replace: true });
      processUrlToken(urlToken);
    }
  }, [searchParams, setSearchParams, processUrlToken]);

  return (
    <WaiterShell>
      <section className="card" style={{ padding: '0.9rem 1rem', marginBottom: '0.85rem' }}>
        <h1
          style={{
            margin: 0,
            fontFamily: 'var(--font-heading)',
            fontSize: '1.12rem',
            color: 'var(--brand-navy)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
          }}
        >
          <QrCode size={18} /> Scan Table QR
        </h1>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          Scan physical QR codes once per business day{businessDate ? ` (${businessDate})` : ''} to unlock Table 01 – Table 06.
        </p>
        {authorizedTablesToday?.length > 0 ? (
          <div style={{ marginTop: '0.65rem' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--brand-navy)', marginBottom: '0.35rem' }}>
              Unlocked Today (Direct Access):
            </div>
            <div className="waiter-scroll-chips">
              {authorizedTablesToday.map((tbl) => (
                <Link
                  key={tbl.tableNumber}
                  to={`/table/${tbl.tableNumber}`}
                  className="btn btn-secondary btn-sm"
                  style={{ minHeight: 36 }}
                >
                  {formatTableLabel(tbl.tableNumber)} <ArrowRight size={13} />
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {urlScanError ? (
        <div
          role="alert"
          style={{
            marginBottom: '0.9rem',
            padding: '0.75rem 0.9rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.85rem',
            display: 'flex',
            gap: '0.5rem',
          }}
        >
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{urlScanError}</span>
        </div>
      ) : null}

      <QrScannerPanel
        autoStart={false}
        onClose={() => navigate('/home')}
      />
    </WaiterShell>
  );
}
