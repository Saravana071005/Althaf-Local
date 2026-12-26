import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Power,
  Printer,
  QrCode,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { isLocalOrPrivateUrl, isValidHttpUrl, resolveCustomerDiningBaseUrl } from '../api/client';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import QrCodeDisplay, {
  downloadBrandedQrPng,
  downloadBrandedTableQrPng,
  printBrandedQrSheet,
} from '../components/QrCodeDisplay';
import { useAdmin } from '../context/AdminContext';

async function copyTextSafe(text) {
  const value = String(text || '').trim();
  if (!value) throw new Error('Nothing to copy.');
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!copied) throw new Error('Clipboard access denied.');
}

function qrStatusMeta(status) {
  if (status === 'ACTIVE') return { label: 'ACTIVE', cls: 'badge-available' };
  if (status === 'DISABLED') return { label: 'DISABLED', cls: 'badge-limited' };
  if (status === 'REVOKED') return { label: 'REVOKED', cls: 'badge-unavailable' };
  return { label: 'NOT GENERATED', cls: 'badge-silver' };
}

export default function CustomerQrCodePage() {
  const {
    tables,
    settings,
    customerQrData,
    customerQrLoading,
    loadCustomerQrCodes,
    generateTableCustomerQr,
    toggleTableCustomerQr,
    showToast,
  } = useAdmin();

  const [busyKey, setBusyKey] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [previewQr, setPreviewQr] = useState(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(null);

  useEffect(() => {
    loadCustomerQrCodes().catch((err) => {
      showToast(err?.message || 'Unable to load Table QR codes.', 'error');
    });
  }, [loadCustomerQrCodes, showToast]);

  const orderingUrlInfo = useMemo(() => resolveCustomerDiningBaseUrl(settings), [settings]);
  const orderingSiteUrl = orderingUrlInfo.baseDiningUrl || '';
  const hasValidOrderingSiteUrl =
    Boolean(orderingSiteUrl) &&
    isValidHttpUrl(orderingSiteUrl) &&
    !isLocalOrPrivateUrl(orderingSiteUrl);

  const restaurantName = settings?.restaurantName || 'ALTHAF FOOD COURT';

  const activeTableQrRows = useMemo(() => {
    const activeTableNumSet = new Set(
      (tables || [])
        .filter((t) => t.isActive !== false)
        .map((t) => Number(t.tableNumber))
    );
    const hasTableList = Array.isArray(tables) && tables.length > 0;

    return (customerQrData?.qrCodes || [])
      .filter((row) => {
        if (row.tableActive === false) return false;
        if (hasTableList) {
          return activeTableNumSet.has(Number(row.tableNumber));
        }
        return true;
      })
      .sort((a, b) => Number(a.tableNumber) - Number(b.tableNumber));
  }, [customerQrData, tables]);

  const printableTableCards = useMemo(
    () =>
      activeTableQrRows
        .filter(
          (row) =>
            row.status === 'ACTIVE' &&
            isValidHttpUrl(row.qrValue) &&
            !isLocalOrPrivateUrl(row.qrValue)
        )
        .map((row) => {
          const padded = String(row.tableNumber).padStart(2, '0');
          return {
            restaurantName,
            subtitle: 'SCAN FOR DINE-IN MENU & ORDERING',
            heading: `TABLE ${padded}`,
            caption: `${row.tableName ? `${row.tableName} • ` : ''}Seating Capacity: ${row.capacity || 4} Members`,
            targetUrl: row.qrValue,
          };
        }),
    [activeTableQrRows, restaurantName]
  );

  const handleCopyUrl = useCallback(
    async (key, url, label) => {
      try {
        await copyTextSafe(url);
        setCopiedKey(key);
        showToast(`${label} URL copied to clipboard.`, 'success');
        window.setTimeout(() => {
          setCopiedKey((cur) => (cur === key ? '' : cur));
        }, 1800);
      } catch (err) {
        showToast(err?.message || 'Unable to copy URL.', 'error');
      }
    },
    [showToast]
  );

  const handleDownloadSiteQr = async () => {
    if (!hasValidOrderingSiteUrl) {
      showToast('Valid public Customer Ordering URL is required.', 'error');
      return;
    }
    setBusyKey('site-download');
    try {
      await downloadBrandedQrPng({
        heading: 'CUSTOMER ORDERING',
        subtitle: 'SCAN TO ORDER ONLINE',
        caption: `${restaurantName} • Online Ordering Website`,
        targetUrl: orderingSiteUrl,
        restaurantName,
        fileName: 'althaf-customer-ordering-qr.png',
        requirePublicUrl: true,
      });
      showToast('Customer Ordering QR downloaded.', 'success');
    } catch (err) {
      showToast(err?.message || 'Failed to download QR PNG.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handlePrintSiteQr = async () => {
    if (!hasValidOrderingSiteUrl) {
      showToast('Valid public Customer Ordering URL is required.', 'error');
      return;
    }
    setBusyKey('site-print');
    try {
      await printBrandedQrSheet(
        [
          {
            restaurantName,
            subtitle: 'SCAN TO ORDER ONLINE',
            heading: 'CUSTOMER ORDERING WEBSITE',
            caption: 'Scan to open the official online ordering menu',
            targetUrl: orderingSiteUrl,
          },
        ],
        { documentTitle: `${restaurantName} - Customer Ordering QR` }
      );
    } catch (err) {
      showToast(err?.message || 'Unable to print Customer Ordering QR.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleGenerateTableQr = async (row) => {
    const tblNum = Number(row.tableNumber);
    const key = `gen-${tblNum}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await generateTableCustomerQr(tblNum);
      setConfirmRegenerate(null);
    } catch (err) {
      showToast(err?.message || `Unable to generate QR for Table 0${tblNum}.`, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleTableQr = async (row) => {
    const tblNum = Number(row.tableNumber);
    const nextActive = row.status !== 'ACTIVE';
    const key = `toggle-${tblNum}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await toggleTableCustomerQr(tblNum, nextActive);
    } catch (err) {
      showToast(err?.message || `Unable to update QR status for Table 0${tblNum}.`, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleDownloadTableQr = async (row) => {
    const tblNum = Number(row.tableNumber);
    setBusyKey(`dl-${tblNum}`);
    try {
      await downloadBrandedTableQrPng({
        tableNumber: tblNum,
        targetUrl: row.qrValue,
        restaurantName,
        subtitle: 'SCAN FOR DINE-IN MENU & ORDERING',
        caption: `${row.tableName ? `${row.tableName} • ` : ''}Seating Capacity: ${row.capacity || 4} Members`,
        requirePublicUrl: true,
      });
      showToast(`Table ${String(tblNum).padStart(2, '0')} QR downloaded.`, 'success');
    } catch (err) {
      showToast(err?.message || 'Unable to download Table QR PNG.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handlePrintSingleTableQr = async (row) => {
    const padded = String(row.tableNumber).padStart(2, '0');
    setBusyKey(`print-${row.tableNumber}`);
    try {
      await printBrandedQrSheet(
        [
          {
            restaurantName,
            subtitle: 'SCAN FOR DINE-IN MENU & ORDERING',
            heading: `TABLE ${padded}`,
            caption: `${row.tableName ? `${row.tableName} • ` : ''}Seating Capacity: ${row.capacity || 4} Members`,
            targetUrl: row.qrValue,
          },
        ],
        { documentTitle: `${restaurantName} - Table ${padded} QR` }
      );
    } catch (err) {
      showToast(err?.message || `Unable to print Table ${padded} QR.`, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handlePrintAllTableQrs = async () => {
    if (printableTableCards.length === 0) {
      showToast('No active table QR codes available to print.', 'error');
      return;
    }
    setBusyKey('print-all-tables');
    try {
      await printBrandedQrSheet(printableTableCards, {
        documentTitle: `${restaurantName} - Active Table QR Codes`,
      });
    } catch (err) {
      showToast(err?.message || 'Unable to print table QR sheet.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="customer-qr-page">
      <div className="card customer-qr-header-bar">
        <div>
          <h2 className="customer-qr-header-bar__title">Customer QR Code Management</h2>
          <p className="customer-qr-header-bar__sub">
            Generate, view, download, and print live Table QR codes for active tables alongside your Customer Ordering Website QR.
          </p>
        </div>
        <div className="customer-qr-header-bar__actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={customerQrLoading || Boolean(busyKey)}
            onClick={() =>
              loadCustomerQrCodes()
                .then(() => showToast('QR codes refreshed.', 'success'))
                .catch((err) => showToast(err?.message || 'Refresh failed.', 'error'))
            }
          >
            <RefreshCw size={14} className={customerQrLoading ? 'spin-icon' : ''} />
            Refresh QRs
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={printableTableCards.length === 0 || Boolean(busyKey)}
            onClick={handlePrintAllTableQrs}
          >
            <Printer size={14} />
            Print All Active Table QRs ({printableTableCards.length})
          </button>
        </div>
      </div>

      {/* SECTION B: CUSTOMER ORDERING WEBSITE QR CODE */}
      <section className="card customer-qr-site-card" aria-label="Customer Ordering QR Code">
        <div className="customer-qr-site-card__qr-col">
          <QrCodeDisplay
            value={orderingSiteUrl}
            size={196}
            alt="Customer Ordering Website QR Code"
            requirePublicUrl
          />
        </div>

        <div className="customer-qr-site-card__body">
          <div className="customer-qr-site-card__top">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="badge badge-navy" style={{ fontWeight: 800 }}>
                <Globe size={12} /> CUSTOMER ORDERING QR CODE
              </span>
              {hasValidOrderingSiteUrl ? (
                <span className="badge badge-available">PRODUCTION URL ACTIVE</span>
              ) : (
                <span className="badge badge-unavailable">CONFIGURATION REQUIRED</span>
              )}
            </div>
            <span className="customer-qr-source-note">
              Source: {orderingUrlInfo.source === 'env' ? 'Environment Config' : orderingUrlInfo.source === 'settings' ? 'Saved Settings' : 'Production Default'}
            </span>
          </div>

          <h3 className="customer-qr-site-card__title">Official Customer Ordering Website</h3>
          <p className="customer-qr-site-card__desc">
            Customers scanning this QR open your live Customer Ordering Website directly in their phone browser. Online orders appear in Live Orders labeled as <strong>CUSTOMER ONLINE</strong>.
          </p>

          {!hasValidOrderingSiteUrl ? (
            <div className="alert-banner alert-banner--error">
              <ShieldAlert size={16} />
              <span>
                Localhost or invalid development URL detected. Configure a valid HTTPS production URL in Settings before printing.
              </span>
            </div>
          ) : (
            <div className="customer-qr-url-row">
              <code className="customer-qr-url-row__code">{orderingSiteUrl}</code>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => handleCopyUrl('site-url', orderingSiteUrl, 'Customer Ordering')}
              >
                {copiedKey === 'site-url' ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === 'site-url' ? 'Copied' : 'Copy URL'}
              </button>
              <a
                href={orderingSiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-xs"
              >
                <ExternalLink size={13} /> Open
              </a>
            </div>
          )}

          {orderingUrlInfo.ignoredUrl ? (
            <div className="customer-qr-warning-note">
              Ignored non-production or availability URL ({orderingUrlInfo.ignoredUrl}); using verified public ordering URL instead.
            </div>
          ) : null}

          <div className="customer-qr-btn-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!hasValidOrderingSiteUrl}
              onClick={() =>
                setPreviewQr({
                  title: 'Customer Ordering Website QR Code',
                  subtitle: 'SCAN TO ORDER ONLINE',
                  caption: `${restaurantName} • Online Customer Ordering`,
                  targetUrl: orderingSiteUrl,
                  onDownload: handleDownloadSiteQr,
                  onPrint: handlePrintSiteQr,
                })
              }
            >
              <Eye size={14} /> View QR
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!hasValidOrderingSiteUrl || busyKey === 'site-download'}
              onClick={handleDownloadSiteQr}
            >
              <Download size={14} /> Download QR
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!hasValidOrderingSiteUrl || busyKey === 'site-print'}
              onClick={handlePrintSiteQr}
            >
              <Printer size={14} /> Print QR
            </button>
          </div>
        </div>
      </section>

      {/* SECTION A: TABLE QR CODES (ACTIVE TABLES ONLY) */}
      <section className="customer-qr-tables-section" aria-label="Table QR Codes">
        <div className="customer-qr-section-head">
          <div>
            <h3 className="customer-qr-section-head__title">Table QR Codes</h3>
            <p className="customer-qr-section-head__sub">
              Showing only currently active tables ({activeTableQrRows.length}). Each QR opens the table ordering URL with a signed table token.
            </p>
          </div>
          <Link to="/tables" className="btn btn-secondary btn-xs">
            Manage Tables
          </Link>
        </div>

        {activeTableQrRows.length === 0 ? (
          <EmptyState
            icon={QrCode}
            title="No Active Tables Found"
            description="Add or activate dining tables in Table Management to generate Table QR codes."
            action={
              <Link to="/tables" className="btn btn-primary btn-sm">
                Go to Table Management
              </Link>
            }
          />
        ) : (
          <div className="customer-qr-grid">
            {activeTableQrRows.map((row) => {
              const tblNum = Number(row.tableNumber);
              const padded = String(tblNum).padStart(2, '0');
              const statusMeta = qrStatusMeta(row.status);
              const hasActiveQr =
                row.status === 'ACTIVE' &&
                Boolean(row.qrValue) &&
                isValidHttpUrl(row.qrValue) &&
                !isLocalOrPrivateUrl(row.qrValue);
              const canToggle = row.status === 'ACTIVE' || row.status === 'DISABLED';
              const isRowBusy =
                busyKey === `gen-${tblNum}` ||
                busyKey === `toggle-${tblNum}` ||
                busyKey === `dl-${tblNum}` ||
                busyKey === `print-${tblNum}`;

              return (
                <article key={tblNum} className="card customer-qr-table-card">
                  <div className="customer-qr-table-card__head">
                    <div>
                      <div className="customer-qr-table-card__title">
                        TABLE {padded}
                        {row.tableName ? (
                          <span className="customer-qr-table-card__name"> • {row.tableName}</span>
                        ) : null}
                      </div>
                      <div className="customer-qr-table-card__meta">
                        {row.capacity || 4} Seats
                        {row.version > 0 ? ` • QR v${row.version}` : ''}
                        {row.publicRefCode ? ` • Ref ${row.publicRefCode}` : ''}
                      </div>
                    </div>
                    <span className={`badge ${statusMeta.cls}`}>{statusMeta.label}</span>
                  </div>

                  <div className="customer-qr-table-card__preview">
                    {hasActiveQr ? (
                      <QrCodeDisplay
                        value={row.qrValue}
                        size={168}
                        alt={`Table ${padded} Customer QR Code`}
                        requirePublicUrl
                      />
                    ) : (
                      <div className="customer-qr-table-card__placeholder">
                        <QrCode size={32} style={{ opacity: 0.45 }} />
                        <strong>{statusMeta.label}</strong>
                        <span>
                          {row.status === 'DISABLED'
                            ? 'Enable or regenerate to activate table scanning.'
                            : 'Click Generate QR to create an active table QR.'}
                        </span>
                      </div>
                    )}
                  </div>

                  {hasActiveQr ? (
                    <div className="customer-qr-url-row customer-qr-url-row--compact">
                      <code className="customer-qr-url-row__code" title={row.qrValue}>
                        {row.qrValue}
                      </code>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        title={`Copy Table ${padded} QR URL`}
                        onClick={() => handleCopyUrl(`tbl-${tblNum}`, row.qrValue, `Table ${padded}`)}
                      >
                        {copiedKey === `tbl-${tblNum}` ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </div>
                  ) : null}

                  <div className="customer-qr-table-card__actions">
                    {hasActiveQr ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={isRowBusy}
                          onClick={() =>
                            setPreviewQr({
                              title: `Table ${padded} QR Code`,
                              subtitle: 'SCAN FOR DINE-IN MENU & ORDERING',
                              caption: `${row.tableName ? `${row.tableName} • ` : ''}Seating Capacity: ${row.capacity || 4} Members`,
                              targetUrl: row.qrValue,
                              onDownload: () => handleDownloadTableQr(row),
                              onPrint: () => handlePrintSingleTableQr(row),
                            })
                          }
                        >
                          <Eye size={13} /> View
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          disabled={isRowBusy}
                          onClick={() => handleDownloadTableQr(row)}
                        >
                          <Download size={13} /> Download
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={isRowBusy}
                          onClick={() => handlePrintSingleTableQr(row)}
                        >
                          <Printer size={13} /> Print
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      className={`btn ${hasActiveQr ? 'btn-secondary' : 'btn-primary'} btn-xs`}
                      disabled={isRowBusy}
                      onClick={() =>
                        hasActiveQr ? setConfirmRegenerate(row) : handleGenerateTableQr(row)
                      }
                    >
                      <RotateCw size={13} />
                      {busyKey === `gen-${tblNum}`
                        ? 'Saving...'
                        : hasActiveQr
                          ? 'Regenerate'
                          : 'Generate QR'}
                    </button>

                    {canToggle ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={isRowBusy}
                        onClick={() => handleToggleTableQr(row)}
                      >
                        <Power size={13} />
                        {row.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* LARGE QR PREVIEW MODAL */}
      {previewQr ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={previewQr.title}
          onClick={() => setPreviewQr(null)}
        >
          <div className="modal-card customer-qr-modal" onClick={(e) => e.stopPropagation()}>
            <div className="customer-qr-modal__head">
              <div>
                <h3 style={{ margin: 0, color: 'var(--brand-navy)' }}>{previewQr.title}</h3>
                {previewQr.caption ? (
                  <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {previewQr.caption}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setPreviewQr(null)}
                aria-label="Close QR Preview"
              >
                <X size={15} />
              </button>
            </div>

            <div className="customer-qr-modal__body">
              <QrCodeDisplay
                value={previewQr.targetUrl}
                size={270}
                alt={previewQr.title}
                requirePublicUrl
              />
              <div className="customer-qr-url-row" style={{ width: '100%' }}>
                <code className="customer-qr-url-row__code">{previewQr.targetUrl}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => handleCopyUrl('modal-url', previewQr.targetUrl, previewQr.title)}
                >
                  {copiedKey === 'modal-url' ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === 'modal-url' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="customer-qr-modal__foot">
              <button type="button" className="btn btn-primary btn-sm" onClick={previewQr.onDownload}>
                <Download size={14} /> Download PNG
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={previewQr.onPrint}>
                <Printer size={14} /> Print QR
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmRegenerate)}
        title={`Regenerate Table ${String(confirmRegenerate?.tableNumber || 0).padStart(2, '0')} QR?`}
        message="Regenerating rotates the signed table token and revokes the previous QR code printed on this table. Continue only if you are replacing the table sticker."
        confirmLabel="Regenerate QR"
        onConfirm={() => confirmRegenerate && handleGenerateTableQr(confirmRegenerate)}
        onCancel={() => setConfirmRegenerate(null)}
      />
    </div>
  );
}
