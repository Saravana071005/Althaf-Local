import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Printer,
  Eye,
  ExternalLink,
  QrCode,
  Users,
  X,
  AlertTriangle,
  RefreshCw,
  Ban,
  ShieldCheck,
  Power,
  PlusCircle,
} from 'lucide-react';
import { formatOrderTime, formatTableLabel } from '../../../../shared/utils/formatters.js';
import {
  IS_DESKTOP_SHELL,
  resolveCustomerDiningBaseUrl,
  resolveWaiterBaseUrl,
} from '../api/client';
import BrandLogo from '../components/BrandLogo';
import QrCodeDisplay, { downloadBrandedTableQrPng } from '../components/QrCodeDisplay';
import { useAdmin } from '../context/AdminContext';

const SOURCE_LABELS = {
  env: 'Deployment Environment URL',
  settings: 'Saved Admin Settings',
  default: 'Verified Production URL',
  'dev-fallback': 'Local / Desktop URL',
  missing: 'Not Configured',
};

const QR_STATUS_META = {
  ACTIVE: { label: 'Active', badgeClass: 'badge-available', borderColor: 'var(--brand-navy)' },
  DISABLED: { label: 'Disabled', badgeClass: 'badge-limited', borderColor: '#d97706' },
  NOT_GENERATED: { label: 'Not Generated', badgeClass: 'badge-silver', borderColor: '#94a3b8' },
  REVOKED: { label: 'Revoked', badgeClass: 'badge-unavailable', borderColor: 'var(--status-unavailable-border)' },
};

function getQrStatusMeta(status) {
  return QR_STATUS_META[status] || QR_STATUS_META.NOT_GENERATED;
}

export default function QrCodesPage() {
  const {
    tables,
    waiterQrCodes,
    customerQrCodes,
    loadWaiterQrCodes,
    generateWaiterQrCode,
    toggleWaiterQrStatus,
    revokeWaiterQrCode,
    loadCustomerQrCodes,
    generateCustomerQrCode,
    toggleCustomerQrStatus,
    revokeCustomerQrCode,
    settings,
    showToast,
  } = useAdmin();

  const [qrMode, setQrMode] = useState('WAITER'); // 'WAITER' | 'CUSTOMER'
  const [previewTable, setPreviewTable] = useState(null);
  const [printingSingle, setPrintingSingle] = useState(null);
  const [busyTable, setBusyTable] = useState(null);
  const [loadingWaiterQrs, setLoadingWaiterQrs] = useState(true);
  const [loadingCustomerQrs, setLoadingCustomerQrs] = useState(true);

  const {
    baseDiningUrl,
    isValid: hasValidDiningUrl,
    isLocalhost: isDiningLocalhost,
    source: diningUrlSource,
    errorMessage: diningUrlError,
  } = resolveCustomerDiningBaseUrl(settings);

  const {
    baseWaiterUrl,
    isValid: hasValidWaiterUrl,
    isLocalhost: isWaiterLocalhost,
    source: waiterUrlSource,
    errorMessage: waiterUrlError,
  } = resolveWaiterBaseUrl(settings);

  const restaurantName = settings?.restaurantName || 'ALTAF FOOD COURT';

  useEffect(() => {
    let active = true;
    setLoadingWaiterQrs(true);
    loadWaiterQrCodes(baseWaiterUrl)
      .catch((err) => {
        if (active) showToast(err?.message || 'Failed to load Waiter QR status.', 'error');
      })
      .finally(() => {
        if (active) setLoadingWaiterQrs(false);
      });
    return () => {
      active = false;
    };
  }, [baseWaiterUrl, loadWaiterQrCodes, showToast]);

  useEffect(() => {
    let active = true;
    setLoadingCustomerQrs(true);
    loadCustomerQrCodes(baseDiningUrl)
      .catch((err) => {
        if (active) showToast(err?.message || 'Failed to load Customer QR status.', 'error');
      })
      .finally(() => {
        if (active) setLoadingCustomerQrs(false);
      });
    return () => {
      active = false;
    };
  }, [baseDiningUrl, loadCustomerQrCodes, showToast]);

  // Keep Waiter & Customer QR lists synchronized whenever live table state refreshes
  useEffect(() => {
    if (!tables.length) return;
    loadWaiterQrCodes(baseWaiterUrl).catch(() => {});
    loadCustomerQrCodes(baseDiningUrl).catch(() => {});
  }, [tables, baseWaiterUrl, baseDiningUrl, loadWaiterQrCodes, loadCustomerQrCodes]);

  const handleDownloadCustomer = async (qrRow) => {
    if (!qrRow?.qrValue || qrRow.status !== 'ACTIVE') {
      showToast(`Table 0${qrRow?.tableNumber} Customer QR is ${getQrStatusMeta(qrRow?.status).label}. Activate or generate it first.`, 'warning');
      return;
    }
    if (!hasValidDiningUrl) {
      showToast(diningUrlError || 'Dining Ordering Website URL is not configured.', 'error');
      return;
    }
    try {
      await downloadBrandedTableQrPng({
        tableNumber: qrRow.tableNumber,
        targetUrl: qrRow.qrValue,
        restaurantName,
        subtitle: `SCAN TO ORDER • REF ${qrRow.publicRefCode || ''}`.trim(),
        caption: `${formatTableLabel(qrRow.tableNumber)} • Dine-In Menu & Ordering`,
        requirePublicUrl: true,
      });
      showToast(`Downloaded ${formatTableLabel(qrRow.tableNumber)} Customer Menu QR PNG.`, 'success');
    } catch (err) {
      showToast(err?.message || 'Failed to download PNG.', 'error');
    }
  };

  const handleDownloadWaiter = async (qrRow) => {
    if (!qrRow?.qrValue || qrRow.status !== 'ACTIVE') {
      showToast(`Table 0${qrRow?.tableNumber} Waiter QR is ${getQrStatusMeta(qrRow?.status).label}. Activate or generate it first.`, 'warning');
      return;
    }
    if (!hasValidWaiterUrl) {
      showToast(waiterUrlError || 'Waiter Portal URL is not configured.', 'error');
      return;
    }
    try {
      await downloadBrandedTableQrPng({
        tableNumber: qrRow.tableNumber,
        targetUrl: qrRow.qrValue,
        restaurantName,
        subtitle: `STAFF ONLY • WAITER PORTAL (REF ${qrRow.publicRefCode})`,
        caption: `Waiter Token v${qrRow.version} • Authorized Staff Scan Only`,
        filePrefix: 'althaf-waiter-table',
      });
      showToast(`Downloaded ${formatTableLabel(qrRow.tableNumber)} Waiter QR PNG.`, 'success');
    } catch (err) {
      showToast(err?.message || 'Failed to download Waiter QR PNG.', 'error');
    }
  };

  const handlePrintSingle = (tableNumber) => {
    setPrintingSingle(tableNumber);
    window.setTimeout(() => {
      window.print();
      setPrintingSingle(null);
    }, 120);
  };

  const handlePrintAll = () => {
    setPrintingSingle(null);
    window.setTimeout(() => window.print(), 100);
  };

  const runTableAction = async (tableNumber, fn, fallbackError) => {
    setBusyTable(tableNumber);
    try {
      await fn();
    } catch (err) {
      showToast(err?.message || fallbackError, 'error');
    } finally {
      setBusyTable(null);
    }
  };

  const waiterQrRows =
    waiterQrCodes.length > 0
      ? waiterQrCodes
      : tables.map((t) => ({
          tableNumber: t.tableNumber,
          capacity: t.capacity,
          status: loadingWaiterQrs ? 'LOADING' : t.waiterQrStatus || 'NOT_GENERATED',
          isActive: false,
          version: 0,
          publicRefCode: t.publicRefCode || '',
          qrValue: '',
        }));

  const customerQrRows =
    customerQrCodes.length > 0
      ? customerQrCodes
      : tables.map((t) => ({
          tableNumber: t.tableNumber,
          capacity: t.capacity,
          status: loadingCustomerQrs ? 'LOADING' : t.customerQrStatus || 'NOT_GENERATED',
          isActive: false,
          version: t.customerQrVersion || 0,
          publicRefCode: t.customerQrPublicRefCode || '',
          qrValue: '',
          legacyPath: `/order?table=${t.tableNumber}`,
        }));

  const previewTargetUrl = previewTable?.qrValue || '';

  return (
    <div>
      {/* Mode Switcher */}
      <div
        className="card no-print"
        style={{
          padding: '0.85rem 1.2rem',
          marginBottom: '1rem',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${qrMode === 'WAITER' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setQrMode('WAITER')}
          >
            <ShieldCheck size={15} /> Waiter-Only Table QRs (Opaque Tokens)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${qrMode === 'CUSTOMER' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setQrMode('CUSTOMER')}
          >
            <QrCode size={15} /> Customer Dining QRs (Dining Ordering)
          </button>
        </div>

        <button type="button" className="btn btn-primary btn-sm" onClick={handlePrintAll}>
          <Printer size={15} /> Print All 6 {qrMode === 'WAITER' ? 'Waiter' : 'Customer'} QRs
        </button>
      </div>

      {qrMode === 'WAITER' ? (
        <>
          <div
            className="card no-print"
            style={{
              padding: '0.95rem 1.2rem',
              marginBottom: '1.15rem',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
            }}
          >
            <div>
              <strong style={{ color: 'var(--color-burgundy-dark)' }}>
                Cryptographic Waiter-Only Table QR Tokens
              </strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)', marginTop: 2 }}>
                Waiter Portal Base URL:{' '}
                <code>{baseWaiterUrl || 'Not configured'}</code>{' '}
                <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                  ({SOURCE_LABELS[waiterUrlSource] || waiterUrlSource})
                </span>
                {' • '}Customer phone cameras only see an authorized-staff notice.
                {IS_DESKTOP_SHELL && isWaiterLocalhost
                  ? ' Using local Waiter Portal URL; configure your deployed HTTPS domain in Settings before printing table cards for phones.'
                  : ''}
              </div>
            </div>
            {!hasValidWaiterUrl || (IS_DESKTOP_SHELL && isWaiterLocalhost) ? (
              <Link to="/settings" className="btn btn-outline btn-sm">
                Configure Waiter Domain
              </Link>
            ) : null}
          </div>

          {!hasValidWaiterUrl ? (
            <div
              role="alert"
              className="card no-print"
              style={{
                padding: '1rem 1.2rem',
                marginBottom: '1.15rem',
                background: 'var(--status-unavailable-bg)',
                border: '1px solid var(--status-unavailable-border)',
                color: 'var(--status-unavailable-text)',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: '0.9rem' }}>
                <AlertTriangle size={18} />
                <span>{waiterUrlError}</span>
              </div>
              <Link to="/settings" className="btn btn-outline btn-sm">
                Open Admin Settings
              </Link>
            </div>
          ) : null}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
              gap: '1.15rem',
            }}
          >
            {waiterQrRows.map((qrRow) => {
              const status = qrRow.status;
              const isLoadingRow = status === 'LOADING';
              const meta = getQrStatusMeta(status);
              const isActive = status === 'ACTIVE' && Boolean(qrRow.qrValue);
              const isDisabled = status === 'DISABLED';
              const isNotGenerated = status === 'NOT_GENERATED';
              const isBusy = busyTable === qrRow.tableNumber;
              const hideInPrint = printingSingle !== null && printingSingle !== qrRow.tableNumber;

              return (
                <article
                  key={qrRow.tableNumber}
                  className={`card ${hideInPrint ? 'no-print' : ''}`}
                  style={{
                    padding: '1.2rem',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    textAlign: 'center',
                    gap: '0.65rem',
                    borderTop: `4px solid ${isLoadingRow ? 'var(--brand-navy)' : meta.borderColor}`,
                    breakInside: 'avoid',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                    <span className="badge badge-silver">v{qrRow.version || 0}</span>
                    <span className={`badge ${isLoadingRow ? 'badge-silver' : meta.badgeClass}`}>
                      {isLoadingRow ? 'Loading...' : meta.label}
                    </span>
                  </div>

                  <h2
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.36rem',
                      color: 'var(--color-burgundy-dark)',
                    }}
                  >
                    {formatTableLabel(qrRow.tableNumber)} Waiter QR
                  </h2>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)' }}>
                    Public Ref: <strong>{qrRow.publicRefCode || 'Not assigned'}</strong>
                    {qrRow.lastScannedAt ? ` • Scanned ${formatOrderTime(qrRow.lastScannedAt)}` : ''}
                  </div>

                  {isLoadingRow ? (
                    <div
                      style={{
                        width: 180,
                        height: 180,
                        borderRadius: 10,
                        border: '1px solid #C7D2E2',
                        background: '#EEF2F8',
                        color: '#172947',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                      }}
                    >
                      Loading Waiter QR...
                    </div>
                  ) : isActive && hasValidWaiterUrl ? (
                    <QrCodeDisplay
                      value={qrRow.qrValue}
                      size={180}
                      alt={`${formatTableLabel(qrRow.tableNumber)} Waiter QR`}
                    />
                  ) : isActive && !hasValidWaiterUrl ? (
                    <div
                      style={{
                        width: 180,
                        height: 180,
                        borderRadius: 10,
                        border: '1px dashed var(--status-unavailable-border)',
                        background: 'var(--status-unavailable-bg)',
                        color: 'var(--status-unavailable-text)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0.9rem',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        gap: 6,
                      }}
                    >
                      <AlertTriangle size={22} />
                      <span>Waiter URL Required</span>
                      <span style={{ fontSize: '0.71rem', fontWeight: 400 }}>
                        Token v{qrRow.version} is Active; configure Waiter Domain in Settings.
                      </span>
                    </div>
                  ) : (
                    <div
                      style={{
                        width: 180,
                        height: 180,
                        borderRadius: 10,
                        border: `1px dashed ${meta.borderColor}`,
                        background: isDisabled
                          ? '#FFFBEB'
                          : isNotGenerated
                          ? '#F8FAFC'
                          : 'var(--status-unavailable-bg)',
                        color: isDisabled
                          ? '#92400E'
                          : isNotGenerated
                          ? '#475569'
                          : 'var(--status-unavailable-text)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0.9rem',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        gap: 6,
                      }}
                    >
                      {isDisabled ? <Power size={24} /> : isNotGenerated ? <PlusCircle size={24} /> : <Ban size={24} />}
                      <span>
                        {isDisabled ? 'QR Disabled' : isNotGenerated ? 'Not Generated' : 'QR Revoked'}
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 400 }}>
                        {isDisabled
                          ? 'Click Enable to reactivate this same Waiter QR.'
                          : isNotGenerated
                          ? 'Click Generate QR to issue a unique Waiter QR.'
                          : 'Click Regenerate to issue a fresh Waiter QR token.'}
                      </span>
                    </div>
                  )}

                  <div
                    className="no-print"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '0.45rem',
                      width: '100%',
                      marginTop: 4,
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={!isActive || !hasValidWaiterUrl}
                      onClick={() => setPreviewTable({ ...qrRow, mode: 'WAITER' })}
                    >
                      <Eye size={14} /> Preview
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!isActive || !hasValidWaiterUrl}
                      onClick={() => handleDownloadWaiter(qrRow)}
                    >
                      <Download size={14} /> Download
                    </button>

                    {isActive ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => toggleWaiterQrStatus(qrRow.tableNumber, false, baseWaiterUrl),
                            'Failed to disable Waiter QR.'
                          )
                        }
                      >
                        <Power size={14} /> {isBusy ? 'Working...' : 'Disable'}
                      </button>
                    ) : isDisabled ? (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => toggleWaiterQrStatus(qrRow.tableNumber, true, baseWaiterUrl),
                            'Failed to enable Waiter QR.'
                          )
                        }
                      >
                        <Power size={14} /> {isBusy ? 'Working...' : 'Enable'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => generateWaiterQrCode(qrRow.tableNumber, baseWaiterUrl),
                            'Failed to generate Waiter QR.'
                          )
                        }
                      >
                        <RefreshCw size={14} /> {isBusy ? 'Working...' : isNotGenerated ? 'Generate QR' : 'Regenerate'}
                      </button>
                    )}

                    {(isActive || isDisabled) ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => generateWaiterQrCode(qrRow.tableNumber, baseWaiterUrl),
                            'Failed to regenerate Waiter QR.'
                          )
                        }
                      >
                        <RefreshCw size={14} /> {isBusy ? 'Working...' : 'Regenerate'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled
                      >
                        <Ban size={14} /> Revoked
                      </button>
                    )}
                  </div>

                  <div className="no-print" style={{ display: 'grid', gridTemplateColumns: isActive || isDisabled ? '1fr 1fr' : '1fr', gap: '0.45rem', width: '100%' }}>
                    {(isActive || isDisabled) ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => revokeWaiterQrCode(qrRow.tableNumber, baseWaiterUrl),
                            'Failed to revoke Waiter QR.'
                          )
                        }
                      >
                        <Ban size={14} /> Revoke
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={!isActive || !hasValidWaiterUrl}
                      onClick={() => handlePrintSingle(qrRow.tableNumber)}
                    >
                      <Printer size={14} /> Print Card
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div
            className="card no-print"
            style={{
              padding: '1rem 1.2rem',
              marginBottom: '1.2rem',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.85rem',
            }}
          >
            <div>
              <strong style={{ color: 'var(--color-burgundy-dark)' }}>
                6 Customer Dining Table QR Codes (Dining Ordering Website)
              </strong>
              <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)', marginTop: 2 }}>
                Target Dining Ordering Website URL:{' '}
                {hasValidDiningUrl ? (
                  <>
                    <code>{baseDiningUrl}</code>{' '}
                    <span style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                      ({SOURCE_LABELS[diningUrlSource] || 'Production URL'})
                    </span>
                  </>
                ) : (
                  <strong style={{ color: 'var(--status-unavailable-text)' }}>
                    Not configured — set deployed Dining Ordering Website URL in Settings
                  </strong>
                )}
              </div>
            </div>
            {!hasValidDiningUrl || isDiningLocalhost ? (
              <Link to="/settings" className="btn btn-outline btn-sm">
                Configure Dining URL
              </Link>
            ) : null}
          </div>

          {!hasValidDiningUrl ? (
            <div
              role="alert"
              className="card no-print"
              style={{
                padding: '1.1rem 1.25rem',
                marginBottom: '1.2rem',
                background: 'var(--status-unavailable-bg)',
                border: '1px solid var(--status-unavailable-border)',
                color: 'var(--status-unavailable-text)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.55rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '1rem' }}>
                <AlertTriangle size={18} />
                Admin Configuration Required: Dining Ordering Website URL
              </div>
              <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.5 }}>{diningUrlError}</p>
              <div style={{ fontSize: '0.82rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
                <span>
                  Expected example: <code>VITE_ORDERING_APP_URL=https://altaf-food-court-ordering.vercel.app</code>
                </span>
                <Link to="/settings" className="btn btn-outline btn-sm">
                  Open Admin Settings
                </Link>
              </div>
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '1.15rem' }}>
            {customerQrRows.map((qrRow) => {
              const status = qrRow.status;
              const isLoadingRow = status === 'LOADING';
              const meta = getQrStatusMeta(status);
              const isActive = status === 'ACTIVE' && Boolean(qrRow.qrValue);
              const isDisabled = status === 'DISABLED';
              const isNotGenerated = status === 'NOT_GENERATED';
              const isBusy = busyTable === qrRow.tableNumber;
              const hideInPrint = printingSingle !== null && printingSingle !== qrRow.tableNumber;
              const targetUrl = isActive && hasValidDiningUrl ? qrRow.qrValue : '';

              return (
                <article
                  key={qrRow.tableNumber}
                  className={`card ${hideInPrint ? 'no-print' : ''}`}
                  style={{
                    padding: '1.25rem',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    textAlign: 'center',
                    gap: '0.65rem',
                    borderTop: `4px solid ${isLoadingRow ? 'var(--color-burgundy)' : meta.borderColor}`,
                    breakInside: 'avoid',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                    <span className="badge badge-silver">v{qrRow.version || 0}</span>
                    <span className={`badge ${isLoadingRow ? 'badge-silver' : meta.badgeClass}`}>
                      {isLoadingRow ? 'Loading...' : meta.label}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-gold)', letterSpacing: '0.08em' }}>
                    {restaurantName}
                  </div>
                  <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.4rem', color: 'var(--color-burgundy-dark)' }}>
                    {formatTableLabel(qrRow.tableNumber)} Customer QR
                  </h2>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Users size={13} /> {qrRow.capacity} Members • Ref {qrRow.publicRefCode || 'Pending'}
                  </div>

                  {isLoadingRow ? (
                    <div
                      style={{
                        width: 180,
                        height: 180,
                        borderRadius: 10,
                        border: '1px solid #C7D2E2',
                        background: '#EEF2F8',
                        color: '#172947',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                      }}
                    >
                      Loading Customer QR...
                    </div>
                  ) : isActive && hasValidDiningUrl ? (
                    <QrCodeDisplay
                      value={targetUrl}
                      size={180}
                      alt={`${formatTableLabel(qrRow.tableNumber)} Customer QR`}
                      requirePublicUrl
                    />
                  ) : isActive && !hasValidDiningUrl ? (
                    <div
                      style={{
                        width: 180,
                        height: 180,
                        borderRadius: 10,
                        border: '1px dashed var(--status-unavailable-border)',
                        background: 'var(--status-unavailable-bg)',
                        color: 'var(--status-unavailable-text)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0.9rem',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        gap: 6,
                      }}
                    >
                      <AlertTriangle size={22} />
                      <span>Dining URL Required</span>
                      <span style={{ fontSize: '0.71rem', fontWeight: 400 }}>
                        Customer QR is Active in DB; set Dining Ordering Website URL in Settings.
                      </span>
                    </div>
                  ) : (
                    <div
                      style={{
                        width: 180,
                        height: 180,
                        borderRadius: 10,
                        border: `1px dashed ${meta.borderColor}`,
                        background: isDisabled
                          ? '#FFFBEB'
                          : isNotGenerated
                          ? '#F8FAFC'
                          : 'var(--status-unavailable-bg)',
                        color: isDisabled
                          ? '#92400E'
                          : isNotGenerated
                          ? '#475569'
                          : 'var(--status-unavailable-text)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0.9rem',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        gap: 6,
                      }}
                    >
                      {isDisabled ? <Power size={24} /> : isNotGenerated ? <PlusCircle size={24} /> : <Ban size={24} />}
                      <span>
                        {isDisabled ? 'QR Disabled' : isNotGenerated ? 'Not Generated' : 'QR Revoked'}
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 400 }}>
                        {isDisabled
                          ? 'Self-ordering paused for this table. Click Enable to resume.'
                          : isNotGenerated
                          ? 'Click Generate QR to create a Customer Dining QR.'
                          : 'Click Regenerate to issue a new Customer Dining QR.'}
                      </span>
                    </div>
                  )}

                  <code style={{ fontSize: '0.72rem', padding: '0.24rem 0.6rem', borderRadius: 6, background: 'var(--color-ivory)', color: 'var(--color-burgundy)', wordBreak: 'break-all' }}>
                    {targetUrl || `${baseDiningUrl}${qrRow.legacyPath || `/order?table=${qrRow.tableNumber}`}`}
                  </code>

                  <div className="no-print" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem', width: '100%', marginTop: 4 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={!targetUrl}
                      onClick={() => setPreviewTable({ ...qrRow, mode: 'CUSTOMER' })}
                    >
                      <Eye size={14} /> Preview
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!targetUrl}
                      onClick={() => handleDownloadCustomer(qrRow)}
                    >
                      <Download size={14} /> Download
                    </button>

                    {isActive ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => toggleCustomerQrStatus(qrRow.tableNumber, false, baseDiningUrl),
                            'Failed to disable Customer QR.'
                          )
                        }
                      >
                        <Power size={14} /> {isBusy ? 'Working...' : 'Disable'}
                      </button>
                    ) : isDisabled ? (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => toggleCustomerQrStatus(qrRow.tableNumber, true, baseDiningUrl),
                            'Failed to enable Customer QR.'
                          )
                        }
                      >
                        <Power size={14} /> {isBusy ? 'Working...' : 'Enable'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => generateCustomerQrCode(qrRow.tableNumber, baseDiningUrl),
                            'Failed to generate Customer QR.'
                          )
                        }
                      >
                        <RefreshCw size={14} /> {isBusy ? 'Working...' : isNotGenerated ? 'Generate QR' : 'Regenerate'}
                      </button>
                    )}

                    {(isActive || isDisabled) ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => generateCustomerQrCode(qrRow.tableNumber, baseDiningUrl),
                            'Failed to regenerate Customer QR.'
                          )
                        }
                      >
                        <RefreshCw size={14} /> {isBusy ? 'Working...' : 'Regenerate'}
                      </button>
                    ) : targetUrl ? (
                      <a href={targetUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
                        Open Site <ExternalLink size={13} />
                      </a>
                    ) : (
                      <button type="button" className="btn btn-danger btn-sm" disabled>
                        <Ban size={14} /> Revoked
                      </button>
                    )}
                  </div>

                  <div className="no-print" style={{ display: 'grid', gridTemplateColumns: isActive || isDisabled ? '1fr 1fr 1fr' : '1fr 1fr', gap: '0.45rem', width: '100%' }}>
                    {(isActive || isDisabled) ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          runTableAction(
                            qrRow.tableNumber,
                            () => revokeCustomerQrCode(qrRow.tableNumber, baseDiningUrl),
                            'Failed to revoke Customer QR.'
                          )
                        }
                      >
                        <Ban size={14} /> Revoke
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={!targetUrl}
                      onClick={() => handlePrintSingle(qrRow.tableNumber)}
                    >
                      <Printer size={14} /> Print
                    </button>
                    {targetUrl ? (
                      <a href={targetUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
                        Open <ExternalLink size={13} />
                      </a>
                    ) : (
                      <button type="button" className="btn btn-outline btn-sm" disabled>
                        Open <ExternalLink size={13} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {previewTable && previewTargetUrl ? (
        <div className="modal-backdrop no-print" role="dialog" aria-modal="true">
          <div className="modal-card modal-card--sm">
            <div className="modal-header">
              <div className="modal-title-row">
                <span className="modal-icon-circle"><QrCode size={18} /></span>
                <h3 className="modal-title">
                  {formatTableLabel(previewTable.tableNumber)}{' '}
                  {previewTable.mode === 'WAITER' ? 'Waiter Staff Card' : 'Customer Tent'}
                </h3>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setPreviewTable(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '0.85rem', background: 'var(--color-ivory)' }}>
              <BrandLogo size="md" />
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.6rem', fontWeight: 800, color: 'var(--color-burgundy-dark)' }}>
                {formatTableLabel(previewTable.tableNumber)}
              </div>
              {previewTable.mode === 'WAITER' ? (
                <span className="badge badge-silver">
                  STAFF ONLY • REF {previewTable.publicRefCode} (v{previewTable.version})
                </span>
              ) : (
                <span className="badge badge-available">
                  CUSTOMER DINE-IN • REF {previewTable.publicRefCode} (v{previewTable.version})
                </span>
              )}
              <QrCodeDisplay
                value={previewTargetUrl}
                size={220}
                alt={`${formatTableLabel(previewTable.tableNumber)} QR Preview`}
                requirePublicUrl={previewTable.mode === 'CUSTOMER'}
              />
              <code style={{ fontSize: '0.76rem', color: 'var(--color-burgundy)', wordBreak: 'break-all' }}>
                {previewTargetUrl}
              </code>
            </div>
            <div className="modal-footer" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  previewTable.mode === 'WAITER'
                    ? handleDownloadWaiter(previewTable)
                    : handleDownloadCustomer(previewTable)
                }
              >
                <Download size={15} /> Download PNG
              </button>
              <a href={previewTargetUrl} target="_blank" rel="noreferrer" className="btn btn-outline">
                Open Link <ExternalLink size={14} />
              </a>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const t = previewTable.tableNumber;
                  setPreviewTable(null);
                  handlePrintSingle(t);
                }}
              >
                <Printer size={15} /> Print Card
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
