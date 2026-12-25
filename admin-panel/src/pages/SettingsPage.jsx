import React, { useCallback, useEffect, useState } from 'react';
import {
  Save,
  Upload,
  Server,
  QrCode,
  ChefHat,
  KeyRound,
  UserPlus,
  Trash2,
  ShieldCheck,
  DatabaseBackup,
  RotateCcw,
  RefreshCw,
  Eye,
  EyeOff,
  AlertTriangle,
  Printer,
  Users,
} from 'lucide-react';
import {
  apiRequest,
  API_BASE_URL,
  AVAILABILITY_APP_URL,
  ENV_AVAILABILITY_APP_URL,
  ENV_ORDERING_APP_URL,
  ENV_WAITER_APP_URL,
  isLocalOrPrivateUrl,
  ORDERING_APP_URL,
  WAITER_APP_URL,
  resolveOrderingBaseUrl,
} from '../api/client';
import QrCodeDisplay from '../components/QrCodeDisplay';
import { useAdmin } from '../context/AdminContext';
import { GST_MODES } from '../utils/takeawayTax';
import { buildTestPrintHtml, printReceiptHtmlWithBridge } from '../utils/thermalReceipt';

export default function SettingsPage() {
  const {
    user,
    settings,
    health,
    chefAccounts,
    waiterAccounts,
    adminStaffAccounts,
    printerConfig,
    systemPrinters,
    saveSettings,
    fetchHealth,
    loadChefAccounts,
    createChefAccount,
    updateChefAccount,
    deleteChefAccount,
    loadWaiterAccounts,
    createWaiterAccount,
    updateWaiterAccount,
    deleteWaiterAccount,
    loadAdminStaffAccounts,
    createAdminStaffAccount,
    updateAdminStaffAccount,
    loadPrinterSetup,
    savePrinterConfig,
    fetchTableReleasePasswordStatus,
    updateTableReleasePassword,
    changeOwnPassword,
    runFreshBusinessReset,
    currentApiUrl,
    showToast,
  } = useAdmin();

  const [newChef, setNewChef] = useState({ chefId: '', name: '', password: '' });
  const [creatingChef, setCreatingChef] = useState(false);
  const [resetPassById, setResetPassById] = useState({});
  const [newWaiter, setNewWaiter] = useState({ waiterId: '', name: '', password: '' });
  const [creatingWaiter, setCreatingWaiter] = useState(false);
  const [showNewWaiterPass, setShowNewWaiterPass] = useState(false);
  const [waiterResetPassById, setWaiterResetPassById] = useState({});
  const [showWaiterResetPassById, setShowWaiterResetPassById] = useState({});
  const [waiterEditDraftById, setWaiterEditDraftById] = useState({});
  const [savingWaiterId, setSavingWaiterId] = useState('');
  const [syncingWaiters, setSyncingWaiters] = useState(false);
  const [newStaff, setNewStaff] = useState({ adminId: '', name: '', password: '' });
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [staffResetPassById, setStaffResetPassById] = useState({});
  const [savingStaffId, setSavingStaffId] = useState('');
  const [printerDraft, setPrinterDraft] = useState(printerConfig);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(false);
  const [adminPassForm, setAdminPassForm] = useState({ currentPassword: '', newPassword: '' });
  const [updatingOwnPass, setUpdatingOwnPass] = useState(false);
  const [releasePassStatus, setReleasePassStatus] = useState({
    hasTableReleasePassword: false,
    updatedAt: null,
    updatedBy: '',
  });
  const [releasePassInput, setReleasePassInput] = useState('');
  const [releasePassConfirm, setReleasePassConfirm] = useState('');
  const [showReleasePass, setShowReleasePass] = useState(false);
  const [savingReleasePass, setSavingReleasePass] = useState(false);
  const [showFreshResetPanel, setShowFreshResetPanel] = useState(false);
  const [freshResetChecked, setFreshResetChecked] = useState(false);
  const [freshResetPhrase, setFreshResetPhrase] = useState('');
  const [freshResetting, setFreshResetting] = useState(false);
  const [freshResetResult, setFreshResetResult] = useState(null);

  useEffect(() => {
    loadChefAccounts().catch(() => {});
    loadWaiterAccounts().catch(() => {});
    loadAdminStaffAccounts().catch(() => {});
    loadPrinterSetup().catch(() => {});
    fetchTableReleasePasswordStatus()
      .then((st) => {
        if (st) setReleasePassStatus(st);
      })
      .catch(() => {});
  }, [loadChefAccounts, loadWaiterAccounts, loadAdminStaffAccounts, loadPrinterSetup, fetchTableReleasePasswordStatus]);

  useEffect(() => {
    setPrinterDraft(printerConfig);
  }, [printerConfig]);

  const [form, setForm] = useState({
    restaurantName: 'ALTHAF FOOD COURT',
    tagline: '',
    address: '',
    phone: '',
    openingHours: '',
    serviceRadiusKm: 2,
    upiId: '',
    upiMerchantName: '',
    orderingAppUrl: ENV_ORDERING_APP_URL || ORDERING_APP_URL,
    availabilityAppUrl: AVAILABILITY_APP_URL,
    waiterAppUrl: ENV_WAITER_APP_URL || WAITER_APP_URL,
    servingDelayThresholdMinutes: 8,
    gstEnabled: false,
    gstMode: GST_MODES.NONE,
    cgstRatePercent: 0,
    sgstRatePercent: 0,
    igstRatePercent: 0,
    gstin: '',
  });
  const [upiFile, setUpiFile] = useState(null);
  const [upiPreview, setUpiPreview] = useState('');
  const [clearUpiQr, setClearUpiQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [systemStatus, setSystemStatus] = useState(null);
  const [backingUpMongo, setBackingUpMongo] = useState(false);
  const [restoringFile, setRestoringFile] = useState('');

  const loadSystemDiagnostics = useCallback(async () => {
    try {
      const data = await apiRequest('/api/system/status');
      setSystemStatus(data);
    } catch {
      // Ignore if database is reconnecting
    }
  }, []);

  useEffect(() => {
    loadSystemDiagnostics();
  }, [loadSystemDiagnostics]);

  const handleRunBackup = async () => {
    setBackingUpMongo(true);
    try {
      const res = await apiRequest('/api/system/backup', { method: 'POST' });
      showToast(`MongoDB JSON backup created: ${res.fileName}`, 'success');
      await loadSystemDiagnostics();
    } catch (err) {
      showToast(err.message || 'MongoDB backup failed.', 'error');
    } finally {
      setBackingUpMongo(false);
    }
  };

  const handleRestoreSnapshot = async (fileName) => {
    const confirmed = window.confirm(
      `Restore MongoDB Atlas collections from snapshot "${fileName}"?\n\nThis replaces current collections cleanly with the selected snapshot.`
    );
    if (!confirmed) return;

    setRestoringFile(fileName);
    try {
      const res = await apiRequest('/api/system/restore', {
        method: 'POST',
        body: JSON.stringify({ fileName }),
      });
      showToast(res?.message || `Restored database from ${fileName}.`, 'success');
      await Promise.all([fetchHealth(), loadSystemDiagnostics()]);
    } catch (err) {
      showToast(err.message || 'MongoDB restore failed.', 'error');
    } finally {
      setRestoringFile('');
    }
  };

  const orderingUrlResolution = resolveOrderingBaseUrl(settings);

  useEffect(() => {
    if (!settings) return;
    setForm({
      restaurantName: settings.restaurantName || 'ALTHAF FOOD COURT',
      tagline: settings.tagline || '',
      address: settings.address || '',
      phone: settings.phone || '',
      openingHours: settings.openingHours || '',
      serviceRadiusKm: settings.serviceRadiusKm ?? 2,
      upiId: settings.upiId || '',
      upiMerchantName: settings.upiMerchantName || '',
      orderingAppUrl: ENV_ORDERING_APP_URL || settings.orderingAppUrl || ORDERING_APP_URL,
      availabilityAppUrl:
        (ENV_AVAILABILITY_APP_URL && !isLocalOrPrivateUrl(ENV_AVAILABILITY_APP_URL)
          ? ENV_AVAILABILITY_APP_URL
          : '') ||
        (settings.availabilityAppUrl && !isLocalOrPrivateUrl(settings.availabilityAppUrl)
          ? settings.availabilityAppUrl
          : '') ||
        AVAILABILITY_APP_URL,
      waiterAppUrl: ENV_WAITER_APP_URL || settings.waiterAppUrl || WAITER_APP_URL,
      servingDelayThresholdMinutes: Number(settings.servingDelayThresholdMinutes || 8),
      gstEnabled: Boolean(settings.gstEnabled),
      gstMode: settings.gstMode || GST_MODES.NONE,
      cgstRatePercent: Number(settings.cgstRatePercent || 0),
      sgstRatePercent: Number(settings.sgstRatePercent || 0),
      igstRatePercent: Number(settings.igstRatePercent || 0),
      gstin: settings.gstin || '',
    });
    setUpiPreview(settings.upiQrImageUrl || '');
    setUpiFile(null);
    setClearUpiQr(false);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (upiPreview && upiPreview.startsWith('blob:')) {
        URL.revokeObjectURL(upiPreview);
      }
    };
  }, [upiPreview]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUpiFile(file);
    setUpiPreview(URL.createObjectURL(file));
    setClearUpiQr(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.availabilityAppUrl && isLocalOrPrivateUrl(form.availabilityAppUrl)) {
      showToast(
        'Customer Availability Website URL cannot use localhost, 127.0.0.1, or a private LAN IP. Use your deployed https:// domain.',
        'error'
      );
      return;
    }
    if (form.gstEnabled) {
      if (form.gstMode === GST_MODES.CGST_SGST) {
        const sum = Number(form.cgstRatePercent || 0) + Number(form.sgstRatePercent || 0);
        if (sum <= 0) {
          showToast('Enter positive CGST and/or SGST percentage, or disable GST.', 'error');
          return;
        }
      } else if (form.gstMode === GST_MODES.IGST && Number(form.igstRatePercent || 0) <= 0) {
        showToast('Enter a positive IGST percentage, or disable GST.', 'error');
        return;
      } else if (form.gstMode === GST_MODES.NONE) {
        showToast('Choose CGST+SGST or IGST tax mode when GST is enabled.', 'error');
        return;
      }
    }
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)));
    if (clearUpiQr) fd.append('clearUpiQr', 'true');
    if (upiFile) fd.append('image', upiFile);

    setSaving(true);
    try {
      await saveSettings(fd);
    } catch (err) {
      showToast(err.message || 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const fallbackUpiUri = `upi://pay?pa=${encodeURIComponent(form.upiId || 'altaffoodcourt@upi')}&pn=${encodeURIComponent(form.upiMerchantName || 'Altaf Food Court')}&cu=INR`;
  const [debouncedUpiUri, setDebouncedUpiUri] = useState(fallbackUpiUri);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedUpiUri(fallbackUpiUri), 250);
    return () => window.clearTimeout(t);
  }, [fallbackUpiUri]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem', maxWidth: 900 }}>
      <section className="card" style={{ padding: '1.15rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
          <div>
            <strong style={{ color: 'var(--color-burgundy-dark)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Server size={17} /> Centralized Render Backend &amp; MongoDB Atlas Health
            </strong>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)', marginTop: 3 }}>
              Backend API: <code>{currentApiUrl || API_BASE_URL}</code> • Runtime: <code>{health?.runtime || 'render-cloud'}</code> • Shared MongoDB Database:{' '}
              <code>{health?.dbName || 'altaf_food_court'}</code>
              {health?.dbPoolMaxSize ? ` • Pool: ${health.dbPoolMaxSize}` : ''}
            </div>
            {!health?.dbConnected && health?.dbError ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--status-unavailable-text)', marginTop: 4, fontWeight: 600 }}>
                {health.dbError}
              </div>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`badge ${health?.dbConnected ? 'badge-available' : 'badge-unavailable'}`}>
              MongoDB Atlas: {health?.dbConnected ? 'Connected' : health?.state || 'Disconnected'}
            </span>
            <span className={`badge ${health?.cloudinaryConfigured ? 'badge-available' : 'badge-limited'}`}>
              Cloudinary: {health?.cloudinaryConfigured ? 'Configured' : 'Local Fallback'}
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                fetchHealth();
                loadSystemDiagnostics();
              }}
            >
              <RefreshCw size={13} /> Check Health
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={backingUpMongo || !health?.dbConnected}
              onClick={handleRunBackup}
            >
              <DatabaseBackup size={13} /> {backingUpMongo ? 'Backing up...' : 'Create Backup Snapshot'}
            </button>
          </div>
        </div>
      </section>

      <section className="card" style={{ padding: '1rem 1.25rem', display: 'grid', gap: '0.9rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <strong style={{ color: 'var(--brand-navy)', fontSize: '0.94rem' }}>
              MongoDB Atlas Backup &amp; Restore Snapshots
            </strong>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Snapshots saved to: <code>{systemStatus?.backupsDir || 'backups/'}</code>
            </div>
          </div>
          <span className="badge badge-silver">
            {(systemStatus?.backups || []).length} Snapshot(s)
          </span>
        </div>

        {(systemStatus?.backups || []).length === 0 ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            No JSON backup snapshots created yet. Click <strong>Create Backup Snapshot</strong> to export all collections safely.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.82rem' }}>
            {(systemStatus?.backups || []).slice(0, 6).map((bk) => (
              <div
                key={bk.fileName}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  padding: '0.5rem 0.7rem',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <div>
                  <strong>{bk.fileName}</strong>
                  <span style={{ marginLeft: '0.55rem', color: 'var(--text-secondary)', fontSize: '0.76rem' }}>
                    {(bk.sizeBytes / 1024).toFixed(1)} KB • {new Date(bk.createdAt).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={Boolean(restoringFile) || !health?.dbConnected}
                  onClick={() => handleRestoreSnapshot(bk.fileName)}
                >
                  <RotateCcw size={13} />{' '}
                  {restoringFile === bk.fileName ? 'Restoring...' : 'Restore'}
                </button>
              </div>
            ))}
          </div>
        )}

        {systemStatus?.auditLogs?.length ? (
          <div style={{ borderTop: '1px solid var(--border-default)', paddingTop: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <strong style={{ color: 'var(--brand-navy)', fontSize: '0.88rem' }}>
                Recent System &amp; Admin Audit Activity
              </strong>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                Latest {Math.min(6, systemStatus.auditLogs.length)} events
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.79rem' }}>
              {systemStatus.auditLogs.slice(0, 6).map((log) => (
                <div
                  key={log.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.4rem',
                    padding: '0.4rem 0.65rem',
                    borderRadius: 'var(--radius-xs)',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <span>
                    <strong>{log.action}</strong> ({log.actorAdminId}) • {log.summary}
                  </span>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem' }}>
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <form onSubmit={handleSubmit} className="card" style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)' }}>
          Restaurant, Ordering URL &amp; UPI QR Configuration
        </h2>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="s-name" className="form-label">Restaurant Name</label>
            <input id="s-name" className="input-field" value={form.restaurantName} onChange={(e) => setForm({ ...form, restaurantName: e.target.value })} />
          </div>
          <div>
            <label htmlFor="s-phone" className="form-label">Contact Phone</label>
            <input id="s-phone" className="input-field" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
        </div>

        <div>
          <label htmlFor="s-tagline" className="form-label">Tagline</label>
          <input id="s-tagline" className="input-field" value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="s-addr" className="form-label">Address</label>
            <input id="s-addr" className="input-field" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div>
            <label htmlFor="s-hours" className="form-label">Opening Hours</label>
            <input id="s-hours" className="input-field" value={form.openingHours} onChange={(e) => setForm({ ...form, openingHours: e.target.value })} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="s-avail-url" className="form-label">Customer Availability Website URL (for Table Dining QRs)</label>
            <input
              id="s-avail-url"
              className="input-field"
              placeholder="https://althaf-website.vercel.app"
              value={form.availabilityAppUrl}
              onChange={(e) => setForm({ ...form, availabilityAppUrl: e.target.value })}
            />
            {isLocalOrPrivateUrl(form.availabilityAppUrl) ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--status-unavailable-text)', marginTop: 4 }}>
                Localhost / private IPs are blocked for Customer Table QRs. Use your deployed <code>https://</code> Availability URL.
              </div>
            ) : ENV_AVAILABILITY_APP_URL && !isLocalOrPrivateUrl(ENV_AVAILABILITY_APP_URL) ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)', marginTop: 4 }}>
                Authoritative override active via <code>VITE_AVAILABILITY_APP_URL</code>: <code>{ENV_AVAILABILITY_APP_URL}</code>
              </div>
            ) : null}
          </div>
          <div>
            <label htmlFor="s-order-url" className="form-label">Customer Ordering Website Base URL (Legacy / Direct Ordering)</label>
            <input
              id="s-order-url"
              className="input-field"
              placeholder="https://your-ordering-domain.vercel.app"
              value={form.orderingAppUrl}
              onChange={(e) => setForm({ ...form, orderingAppUrl: e.target.value })}
            />
            {ENV_ORDERING_APP_URL ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)', marginTop: 4 }}>
                Authoritative override active via <code>VITE_ORDERING_APP_URL</code>: <code>{ENV_ORDERING_APP_URL}</code>
              </div>
            ) : !orderingUrlResolution.isValid ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--status-unavailable-text)', marginTop: 4 }}>
                {orderingUrlResolution.errorMessage}
              </div>
            ) : null}
          </div>
          <div>
            <label htmlFor="s-radius" className="form-label">Service Radius (KM)</label>
            <input id="s-radius" type="number" min="1" step="0.5" className="input-field" value={form.serviceRadiusKm} onChange={(e) => setForm({ ...form, serviceRadiusKm: e.target.value })} />
          </div>
          <div>
            <label htmlFor="s-delay-threshold" className="form-label">Food Serving Delay Alert (Minutes)</label>
            <input
              id="s-delay-threshold"
              type="number"
              min="1"
              max="120"
              step="1"
              className="input-field"
              value={form.servingDelayThresholdMinutes}
              onChange={(e) => setForm({ ...form, servingDelayThresholdMinutes: e.target.value })}
            />
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 4 }}>
              Default: 8 minutes after Kitchen marks a dish Ready without Waiter marking Served.
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="s-waiter-url" className="form-label">Waiter Portal Domain Base URL (for Staff-Only Table QRs)</label>
          <input
            id="s-waiter-url"
            className="input-field"
            placeholder="https://waiter.altaffoodcourt.com"
            value={form.waiterAppUrl}
            onChange={(e) => setForm({ ...form, waiterAppUrl: e.target.value })}
          />
          {ENV_WAITER_APP_URL ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)', marginTop: 4 }}>
              Override active via <code>VITE_WAITER_APP_URL</code>: <code>{ENV_WAITER_APP_URL}</code>
            </div>
          ) : null}
        </div>

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)' }}>
          Takeaway Billing Tax / GST Configuration
        </h3>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          Configure GST only if applicable. When disabled, Takeaway bills show Subtotal = Grand Total with zero tax lines.
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer' }}>
            <input
              id="s-gst-enabled"
              type="checkbox"
              checked={Boolean(form.gstEnabled)}
              onChange={(e) => {
                const enabled = e.target.checked;
                setForm((prev) => ({
                  ...prev,
                  gstEnabled: enabled,
                  gstMode: enabled
                    ? (prev.gstMode === GST_MODES.NONE ? GST_MODES.CGST_SGST : prev.gstMode)
                    : GST_MODES.NONE,
                }));
              }}
            />
            Enable Tax / GST on Takeaway Bills
          </label>
        </div>

        {form.gstEnabled ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.85rem', padding: '0.9rem', borderRadius: 'var(--radius-sm)', background: 'var(--color-ivory)', border: '1px solid var(--color-border)' }}>
            <div>
              <label htmlFor="s-gst-mode" className="form-label">GST Mode</label>
              <select
                id="s-gst-mode"
                className="select-field"
                value={form.gstMode}
                onChange={(e) => setForm((prev) => ({ ...prev, gstMode: e.target.value }))}
              >
                <option value={GST_MODES.CGST_SGST}>CGST + SGST (Split)</option>
                <option value={GST_MODES.IGST}>IGST (Single)</option>
              </select>
            </div>

            {form.gstMode === GST_MODES.CGST_SGST ? (
              <>
                <div>
                  <label htmlFor="s-cgst-rate" className="form-label">CGST (%)</label>
                  <input
                    id="s-cgst-rate"
                    type="number"
                    min="0"
                    max="50"
                    step="0.1"
                    className="input-field"
                    value={form.cgstRatePercent}
                    onChange={(e) => setForm((prev) => ({ ...prev, cgstRatePercent: e.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="s-sgst-rate" className="form-label">SGST (%)</label>
                  <input
                    id="s-sgst-rate"
                    type="number"
                    min="0"
                    max="50"
                    step="0.1"
                    className="input-field"
                    value={form.sgstRatePercent}
                    onChange={(e) => setForm((prev) => ({ ...prev, sgstRatePercent: e.target.value }))}
                  />
                </div>
              </>
            ) : (
              <div>
                <label htmlFor="s-igst-rate" className="form-label">IGST (%)</label>
                <input
                  id="s-igst-rate"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  className="input-field"
                  value={form.igstRatePercent}
                  onChange={(e) => setForm((prev) => ({ ...prev, igstRatePercent: e.target.value }))}
                />
              </div>
            )}

            <div>
              <label htmlFor="s-gstin" className="form-label">GSTIN (Optional)</label>
              <input
                id="s-gstin"
                className="input-field"
                placeholder="e.g. 33AABCU9603R1ZM"
                maxLength={24}
                value={form.gstin}
                onChange={(e) => setForm((prev) => ({ ...prev, gstin: e.target.value.toUpperCase() }))}
              />
            </div>
          </div>
        ) : null}

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <QrCode size={18} /> Configurable UPI QR Settings
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div>
              <label htmlFor="s-upi" className="form-label">UPI ID</label>
              <input id="s-upi" className="input-field" value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} />
            </div>
            <div>
              <label htmlFor="s-upin" className="form-label">Merchant Display Name</label>
              <input id="s-upin" className="input-field" value={form.upiMerchantName} onChange={(e) => setForm({ ...form, upiMerchantName: e.target.value })} />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Upload Custom UPI QR (Cloudinary)
                <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: 'none' }} />
              </label>
              {upiPreview ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setUpiPreview(''); setUpiFile(null); setClearUpiQr(true); }}>
                  Revert to Dynamic UPI QR
                </button>
              ) : null}
            </div>
          </div>

          <div style={{ padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--color-ivory)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            {upiPreview ? (
              <img src={upiPreview} alt="UPI QR Preview" style={{ width: 150, height: 150, objectFit: 'contain', background: '#fff', padding: 6, borderRadius: 10 }} />
            ) : (
              <QrCodeDisplay value={debouncedUpiUri} size={150} alt="Dynamic UPI QR Preview" />
            )}
            <span style={{ fontSize: '0.78rem', color: 'var(--color-muted)' }}>Customer Checkout UPI QR</span>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={16} /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Owner Password & Chef Role Access Management (strictly ADMIN only) */}
      <section className="card" style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ChefHat size={20} /> Staff &amp; Chef Access Management
            </h2>
            <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)', marginTop: 2 }}>
              Only Admin ({user?.adminId}) can create, update, deactivate, or revoke Chef kitchen credentials. Chefs can log in separately at <code>/chef/login</code>.
            </div>
          </div>
          <span className="badge badge-silver">
            <ShieldCheck size={13} /> Role: {user?.role}
          </span>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newChef.chefId.trim() || newChef.password.length < 6) {
              showToast('Enter Chef ID (min 3 chars) and Password (min 6 chars).', 'error');
              return;
            }
            setCreatingChef(true);
            try {
              await createChefAccount(newChef);
              setNewChef({ chefId: '', name: '', password: '' });
            } catch (err) {
              showToast(err.message || 'Unable to create Chef login.', 'error');
            } finally {
              setCreatingChef(false);
            }
          }}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end', padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--color-ivory)', border: '1px solid var(--color-border)' }}
        >
          <div>
            <label htmlFor="new-chef-id" className="form-label">Chef ID / Username *</label>
            <input
              id="new-chef-id"
              className="input-field"
              placeholder="e.g. CHEF-01"
              value={newChef.chefId}
              onChange={(e) => setNewChef((p) => ({ ...p, chefId: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="new-chef-name" className="form-label">Chef Display Name</label>
            <input
              id="new-chef-name"
              className="input-field"
              placeholder="Head Chef"
              value={newChef.name}
              onChange={(e) => setNewChef((p) => ({ ...p, name: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="new-chef-pass" className="form-label">Password * (min 6 chars)</label>
            <input
              id="new-chef-pass"
              type="password"
              className="input-field"
              placeholder="Enter password"
              value={newChef.password}
              onChange={(e) => setNewChef((p) => ({ ...p, password: e.target.value }))}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={creatingChef}>
            <UserPlus size={16} /> {creatingChef ? 'Creating...' : 'Create Chef Login'}
          </button>
        </form>

        {chefAccounts.length === 0 ? (
          <div style={{ fontSize: '0.88rem', color: 'var(--color-muted)' }}>
            No Chef accounts configured in DB yet. Create a Chef login above or configure <code>CHEF_USERNAME</code> and <code>CHEF_PASSWORD</code> in backend environment variables.
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Chef ID</th>
                  <th>Name</th>
                  <th>Status</th>
                  <th>Reset Password</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {chefAccounts.map((chef) => (
                  <tr key={chef.id}>
                    <td><strong>{chef.adminId}</strong></td>
                    <td>{chef.name}</td>
                    <td>
                      <span className={`badge ${chef.isActive ? 'badge-available' : 'badge-unavailable'}`}>
                        {chef.isActive ? 'ACTIVE' : 'DISABLED'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                        <input
                          type="password"
                          className="input-field"
                          style={{ padding: '0.35rem 0.55rem', minWidth: 135, fontSize: '0.82rem' }}
                          placeholder="New password"
                          value={resetPassById[chef.id] || ''}
                          onChange={(e) =>
                            setResetPassById((p) => ({ ...p, [chef.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={async () => {
                            const pwd = resetPassById[chef.id] || '';
                            if (pwd.length < 6) {
                              showToast('Password must be at least 6 characters.', 'error');
                              return;
                            }
                            try {
                              await updateChefAccount(chef.id, { password: pwd });
                              setResetPassById((p) => ({ ...p, [chef.id]: '' }));
                            } catch (err) {
                              showToast(err.message || 'Password update failed.', 'error');
                            }
                          }}
                        >
                          Save
                        </button>
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() =>
                            updateChefAccount(chef.id, { isActive: !chef.isActive }).catch((err) =>
                              showToast(err.message || 'Status update failed.', 'error')
                            )
                          }
                        >
                          {chef.isActive ? 'Disable' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          title="Delete Chef Account"
                          onClick={() =>
                            deleteChefAccount(chef.id).catch((err) =>
                              showToast(err.message || 'Delete failed.', 'error')
                            )
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        {/* Waiter Staff Accounts (strictly ADMIN only) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <UserPlus size={18} /> Floor Waiter Accounts
            </h3>
            <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)', marginTop: 2 }}>
              Create, edit, activate, or reset passwords for waiters using the Waiter Portal. IDs are trimmed and matched case-insensitively.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={syncingWaiters}
            onClick={async () => {
              setSyncingWaiters(true);
              try {
                const list = await loadWaiterAccounts();
                showToast(`Synced ${list.length} waiter account(s) from MongoDB Atlas.`, 'success');
              } catch (err) {
                showToast(err.message || 'Failed to sync waiter accounts from Atlas.', 'error');
              } finally {
                setSyncingWaiters(false);
              }
            }}
          >
            <RefreshCw size={14} /> {syncingWaiters ? 'Syncing...' : 'Sync Waiters'}
          </button>
        </div>

        <form
          autoComplete="off"
          onSubmit={async (e) => {
            e.preventDefault();
            const cleanWaiterId = newWaiter.waiterId.trim();
            const cleanName = newWaiter.name.trim();
            if (cleanWaiterId.length < 3 || newWaiter.password.length < 6) {
              showToast('Enter Waiter ID (min 3 chars) and Password (min 6 chars).', 'error');
              return;
            }
            setCreatingWaiter(true);
            try {
              await createWaiterAccount({
                waiterId: cleanWaiterId,
                name: cleanName || 'Floor Waiter',
                password: newWaiter.password,
              });
              setNewWaiter({ waiterId: '', name: '', password: '' });
              setShowNewWaiterPass(false);
            } catch (err) {
              showToast(err.message || 'Unable to create Waiter login.', 'error');
            } finally {
              setCreatingWaiter(false);
            }
          }}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end', padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--color-ivory)', border: '1px solid var(--color-border)' }}
        >
          <div>
            <label htmlFor="new-waiter-id" className="form-label">Waiter ID *</label>
            <input
              id="new-waiter-id"
              className="input-field"
              autoComplete="off"
              placeholder="e.g. waiter01"
              value={newWaiter.waiterId}
              onChange={(e) => setNewWaiter((p) => ({ ...p, waiterId: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="new-waiter-name" className="form-label">Waiter Name</label>
            <input
              id="new-waiter-name"
              className="input-field"
              autoComplete="off"
              placeholder="Karthik"
              value={newWaiter.name}
              onChange={(e) => setNewWaiter((p) => ({ ...p, name: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="new-waiter-pass" className="form-label">Password * (min 6 chars)</label>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <input
                id="new-waiter-pass"
                type={showNewWaiterPass ? 'text' : 'password'}
                className="input-field"
                autoComplete="new-password"
                placeholder="Enter password"
                value={newWaiter.password}
                onChange={(e) => setNewWaiter((p) => ({ ...p, password: e.target.value }))}
              />
              <button
                type="button"
                className="btn btn-outline btn-sm"
                title={showNewWaiterPass ? 'Hide password' : 'Show password'}
                onClick={() => setShowNewWaiterPass((s) => !s)}
                style={{ padding: '0.52rem 0.6rem', flexShrink: 0 }}
              >
                {showNewWaiterPass ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={creatingWaiter}>
            <UserPlus size={16} /> {creatingWaiter ? 'Creating...' : 'Create Waiter Login'}
          </button>
        </form>

        {waiterAccounts.length === 0 ? (
          <div style={{ fontSize: '0.88rem', color: 'var(--color-muted)' }}>
            No Waiter accounts created yet. Create Waiter logins above so staff can sign in and manage dining tables &amp; orders.
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Waiter ID</th>
                  <th>Name</th>
                  <th>Assigned Tables</th>
                  <th>Status</th>
                  <th>Update / Reset Password</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {waiterAccounts.map((waiter) => {
                  const draft = waiterEditDraftById[waiter.id];
                  const pendingPwd = waiterResetPassById[waiter.id] || '';
                  const isRowSaving = savingWaiterId === waiter.id;
                  const showRowPwd = Boolean(showWaiterResetPassById[waiter.id]);
                  return (
                    <tr key={waiter.id}>
                      <td>
                        {draft ? (
                          <input
                            className="input-field"
                            style={{ padding: '0.35rem 0.55rem', minWidth: 110, fontSize: '0.84rem' }}
                            value={draft.waiterId}
                            onChange={(e) =>
                              setWaiterEditDraftById((p) => ({
                                ...p,
                                [waiter.id]: { ...draft, waiterId: e.target.value },
                              }))
                            }
                          />
                        ) : (
                          <strong>{waiter.adminId}</strong>
                        )}
                      </td>
                      <td>
                        {draft ? (
                          <input
                            className="input-field"
                            style={{ padding: '0.35rem 0.55rem', minWidth: 110, fontSize: '0.84rem' }}
                            value={draft.name}
                            onChange={(e) =>
                              setWaiterEditDraftById((p) => ({
                                ...p,
                                [waiter.id]: { ...draft, name: e.target.value },
                              }))
                            }
                          />
                        ) : (
                          waiter.name
                        )}
                      </td>
                      <td>
                        {waiter.assignedTables?.length
                          ? waiter.assignedTables.map((t) => `T0${t.tableNumber}`).join(', ')
                          : '—'}
                      </td>
                      <td>
                        <span className={`badge ${waiter.isActive ? 'badge-available' : 'badge-unavailable'}`}>
                          {waiter.isActive ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                          <input
                            type={showRowPwd ? 'text' : 'password'}
                            className="input-field"
                            autoComplete="new-password"
                            style={{ padding: '0.35rem 0.55rem', minWidth: 125, fontSize: '0.82rem' }}
                            placeholder="New password"
                            value={pendingPwd}
                            onChange={(e) =>
                              setWaiterResetPassById((p) => ({ ...p, [waiter.id]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            title={showRowPwd ? 'Hide password' : 'Show password'}
                            onClick={() =>
                              setShowWaiterResetPassById((p) => ({ ...p, [waiter.id]: !showRowPwd }))
                            }
                            style={{ padding: '0.35rem 0.45rem' }}
                          >
                            {showRowPwd ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isRowSaving}
                            onClick={async () => {
                              const payload = {};
                              if (draft) {
                                const cleanId = draft.waiterId.trim();
                                const cleanName = draft.name.trim();
                                if (cleanId.length < 3) {
                                  showToast('Waiter ID must be at least 3 characters.', 'error');
                                  return;
                                }
                                if (!cleanName) {
                                  showToast('Waiter name cannot be empty.', 'error');
                                  return;
                                }
                                payload.waiterId = cleanId;
                                payload.name = cleanName;
                              }
                              if (pendingPwd) {
                                if (pendingPwd.length < 6) {
                                  showToast('Password must be at least 6 characters.', 'error');
                                  return;
                                }
                                payload.password = pendingPwd;
                              }
                              if (Object.keys(payload).length === 0) {
                                showToast('Enter a new password or click Edit to modify ID/Name.', 'info');
                                return;
                              }
                              setSavingWaiterId(waiter.id);
                              try {
                                await updateWaiterAccount(waiter.id, payload);
                                setWaiterResetPassById((p) => ({ ...p, [waiter.id]: '' }));
                                setWaiterEditDraftById((p) => {
                                  const next = { ...p };
                                  delete next[waiter.id];
                                  return next;
                                });
                              } catch (err) {
                                showToast(err.message || 'Waiter update failed.', 'error');
                              } finally {
                                setSavingWaiterId('');
                              }
                            }}
                          >
                            {isRowSaving ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                        {pendingPwd ? (
                          <div style={{ fontSize: '0.73rem', color: '#b45309', marginTop: 3 }}>
                            Click Save to store the new password in MongoDB Atlas.
                          </div>
                        ) : null}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={isRowSaving}
                            onClick={() =>
                              setWaiterEditDraftById((p) => {
                                if (p[waiter.id]) {
                                  const next = { ...p };
                                  delete next[waiter.id];
                                  return next;
                                }
                                return {
                                  ...p,
                                  [waiter.id]: { waiterId: waiter.adminId, name: waiter.name || '' },
                                };
                              })
                            }
                          >
                            {draft ? 'Cancel' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={isRowSaving}
                            onClick={() => {
                              setSavingWaiterId(waiter.id);
                              updateWaiterAccount(waiter.id, { isActive: !waiter.isActive })
                                .catch((err) => showToast(err.message || 'Status update failed.', 'error'))
                                .finally(() => setSavingWaiterId(''));
                            }}
                          >
                            {waiter.isActive ? 'Disable' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            title="Delete Waiter Account"
                            disabled={isRowSaving}
                            onClick={() => {
                              setSavingWaiterId(waiter.id);
                              deleteWaiterAccount(waiter.id)
                                .catch((err) => showToast(err.message || 'Delete failed.', 'error'))
                                .finally(() => setSavingWaiterId(''));
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        {/* Thermal Printer Configuration */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Printer size={18} /> Thermal Printer Preferences (Windows EXE)
            </h3>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)', marginTop: 2 }}>
              Choose your default 58mm/80mm thermal printer and run a test slip before counter rush.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={loadingPrinters}
            onClick={async () => {
              setLoadingPrinters(true);
              try {
                await loadPrinterSetup();
              } finally {
                setLoadingPrinters(false);
              }
            }}
          >
            <RefreshCw size={13} className={loadingPrinters ? 'spin' : undefined} /> Refresh Printers
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.8rem', padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--color-ivory)', border: '1px solid var(--color-border)' }}>
          <div>
            <label htmlFor="settings-printer-name" className="form-label">Default Printer</label>
            <select
              id="settings-printer-name"
              className="select-field"
              value={printerDraft.printerName || ''}
              onChange={(e) => setPrinterDraft((p) => ({ ...p, printerName: e.target.value }))}
              disabled={!window.__ALTAF_DESKTOP__?.isDesktop}
            >
              <option value="">
                {systemPrinters.length === 1
                  ? `Auto (${systemPrinters[0].name})`
                  : window.__ALTAF_DESKTOP__?.isDesktop
                    ? '-- Select Thermal Printer --'
                    : 'Windows Printers available in Desktop EXE'}
              </option>
              {systemPrinters.map((pr) => (
                <option key={pr.name} value={pr.name}>
                  {pr.displayName || pr.name} ({pr.statusLabel})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="settings-paper-width" className="form-label">Paper Width</label>
            <select
              id="settings-paper-width"
              className="select-field"
              value={Number(printerDraft.paperWidthMm) === 58 ? 58 : 80}
              onChange={(e) => setPrinterDraft((p) => ({ ...p, paperWidthMm: Number(e.target.value) === 58 ? 58 : 80 }))}
            >
              <option value={80}>80mm Standard Roll</option>
              <option value={58}>58mm Compact Roll</option>
            </select>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => savePrinterConfig(printerDraft)}
            >
              Save Printer Settings
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={testingPrinter}
              onClick={async () => {
                setTestingPrinter(true);
                try {
                  const html = buildTestPrintHtml({
                    printerName: printerDraft.printerName || systemPrinters[0]?.name || 'Default',
                    paperWidthMm: Number(printerDraft.paperWidthMm) === 58 ? 58 : 80,
                    settings,
                    billedByName: user?.billingDisplayName || user?.name || 'Admin',
                  });
                  const r = await printReceiptHtmlWithBridge({
                    html,
                    printerName: printerDraft.printerName || '',
                    paperWidthMm: Number(printerDraft.paperWidthMm) === 58 ? 58 : 80,
                    silent: printerDraft.silentPrint !== false,
                  });
                  if (r.ok) showToast(`Test slip sent to ${r.printerName || 'printer'}.`, 'success');
                  else showToast(r.error || 'Test print failed.', 'error');
                } finally {
                  setTestingPrinter(false);
                }
              }}
            >
              <Printer size={13} /> {testingPrinter ? 'Printing...' : 'Test Print'}
            </button>
          </div>
        </div>

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        {/* Admin / Counter Billing Staff Accounts */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', color: 'var(--color-burgundy-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={18} /> Admin &amp; Billing Staff Accounts
            </h3>
            <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)', marginTop: 2 }}>
              Create individual Admin / Counter staff logins so each cashier authenticates separately and cannot spoof another staff member&apos;s Billed By name.
            </div>
          </div>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (newStaff.adminId.trim().length < 3 || !newStaff.name.trim() || newStaff.password.length < 6) {
              showToast('Enter Staff Login ID (min 3 chars), Name, and Password (min 6 chars).', 'error');
              return;
            }
            setCreatingStaff(true);
            try {
              await createAdminStaffAccount(newStaff);
              setNewStaff({ adminId: '', name: '', password: '' });
            } catch (err) {
              showToast(err.message || 'Unable to create billing staff account.', 'error');
            } finally {
              setCreatingStaff(false);
            }
          }}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem', alignItems: 'end', padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--color-ivory)', border: '1px solid var(--color-border)' }}
        >
          <div>
            <label htmlFor="new-staff-id" className="form-label">Staff Login ID *</label>
            <input
              id="new-staff-id"
              className="input-field"
              placeholder="e.g. COUNTER-02"
              value={newStaff.adminId}
              onChange={(e) => setNewStaff((p) => ({ ...p, adminId: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="new-staff-name" className="form-label">Default Staff Name *</label>
            <input
              id="new-staff-name"
              className="input-field"
              placeholder="Cashier Name"
              value={newStaff.name}
              onChange={(e) => setNewStaff((p) => ({ ...p, name: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="new-staff-pass" className="form-label">Password * (min 6 chars)</label>
            <input
              id="new-staff-pass"
              type="password"
              className="input-field"
              placeholder="Enter password"
              value={newStaff.password}
              onChange={(e) => setNewStaff((p) => ({ ...p, password: e.target.value }))}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={creatingStaff}>
            <UserPlus size={15} /> {creatingStaff ? 'Creating...' : 'Create Staff Login'}
          </button>
        </form>

        {adminStaffAccounts.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Login ID</th>
                  <th>Name / Role</th>
                  <th>Status</th>
                  <th>Reset Password</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {adminStaffAccounts.map((st) => {
                  const isBusy = savingStaffId === st.id;
                  const pwd = staffResetPassById[st.id] || '';
                  return (
                    <tr key={st.id}>
                      <td><strong>{st.adminId}</strong></td>
                      <td>
                        <div>{st.name || 'Admin Staff'}</div>
                        <span className="badge badge-silver" style={{ fontSize: '0.68rem' }}>{st.role}</span>
                      </td>
                      <td>
                        <span className={`badge ${st.isActive ? 'badge-available' : 'badge-unavailable'}`}>
                          {st.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, maxWidth: 220 }}>
                          <input
                            type="password"
                            className="input-field"
                            placeholder="New password"
                            value={pwd}
                            onChange={(e) => setStaffResetPassById((p) => ({ ...p, [st.id]: e.target.value }))}
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={isBusy || pwd.length < 6}
                            onClick={async () => {
                              setSavingStaffId(st.id);
                              try {
                                await updateAdminStaffAccount(st.id, { password: pwd });
                                setStaffResetPassById((p) => ({ ...p, [st.id]: '' }));
                              } catch (err) {
                                showToast(err.message || 'Password update failed.', 'error');
                              } finally {
                                setSavingStaffId('');
                              }
                            }}
                          >
                            Save
                          </button>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {st.role !== 'OWNER' ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={isBusy}
                            onClick={async () => {
                              setSavingStaffId(st.id);
                              try {
                                await updateAdminStaffAccount(st.id, { isActive: !st.isActive });
                              } catch (err) {
                                showToast(err.message || 'Status update failed.', 'error');
                              } finally {
                                setSavingStaffId('');
                              }
                            }}
                          >
                            {st.isActive ? 'Disable' : 'Activate'}
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Primary Owner</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!adminPassForm.currentPassword || adminPassForm.newPassword.length < 6) {
              showToast('Enter current password and new password (min 6 chars).', 'error');
              return;
            }
            setUpdatingOwnPass(true);
            try {
              await changeOwnPassword(adminPassForm.currentPassword, adminPassForm.newPassword);
              setAdminPassForm({ currentPassword: '', newPassword: '' });
            } catch (err) {
              showToast(err.message || 'Failed to update password.', 'error');
            } finally {
              setUpdatingOwnPass(false);
            }
          }}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem', alignItems: 'end' }}
        >
          <div>
            <label htmlFor="own-curr-pass" className="form-label">Current Admin Password</label>
            <input
              id="own-curr-pass"
              type="password"
              className="input-field"
              value={adminPassForm.currentPassword}
              onChange={(e) => setAdminPassForm((p) => ({ ...p, currentPassword: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="own-new-pass" className="form-label">New Admin Password (min 6 chars)</label>
            <input
              id="own-new-pass"
              type="password"
              className="input-field"
              value={adminPassForm.newPassword}
              onChange={(e) => setAdminPassForm((p) => ({ ...p, newPassword: e.target.value }))}
            />
          </div>
          <button type="submit" className="btn btn-outline" disabled={updatingOwnPass}>
            <KeyRound size={15} /> {updatingOwnPass ? 'Updating...' : 'Update Admin Password'}
          </button>
        </form>

        <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)' }} />

        {/* Table Release Password Configuration (Waiter Pending-Payment Release Protection) */}
        <div
          style={{
            padding: '1rem 1.15rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--color-ivory)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.8rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <strong style={{ color: 'var(--color-burgundy-dark)', fontSize: '0.96rem' }}>
                Table Release Password (Pending Payment Protection)
              </strong>
              <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)', marginTop: 2 }}>
                Required in Waiter APK when releasing an occupied table with pending payment. Waiter login passwords are always rejected. Stored only as a salted hash.
              </div>
            </div>
            <span className={`badge ${releasePassStatus.hasTableReleasePassword ? 'badge-available' : 'badge-limited'}`}>
              {releasePassStatus.hasTableReleasePassword ? 'Configured' : 'Not Configured'}
            </span>
          </div>

          {releasePassStatus.updatedAt ? (
            <div style={{ fontSize: '0.76rem', color: 'var(--color-muted)' }}>
              Last updated by <strong>{releasePassStatus.updatedBy || 'Admin'}</strong> on{' '}
              {new Date(releasePassStatus.updatedAt).toLocaleString()}
            </div>
          ) : null}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const pwd = releasePassInput.trim();
              if (pwd.length < 4) {
                showToast('Table Release Password must be at least 4 characters.', 'error');
                return;
              }
              if (pwd !== releasePassConfirm.trim()) {
                showToast('Passwords do not match.', 'error');
                return;
              }
              setSavingReleasePass(true);
              try {
                const updated = await updateTableReleasePassword(pwd);
                setReleasePassStatus(updated);
                setReleasePassInput('');
                setReleasePassConfirm('');
              } catch (err) {
                showToast(err.message || 'Failed to update Table Release Password.', 'error');
              } finally {
                setSavingReleasePass(false);
              }
            }}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div>
              <label htmlFor="table-release-pwd" className="form-label">
                New Table Release Password (min 4 chars)
              </label>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <input
                  id="table-release-pwd"
                  type={showReleasePass ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="input-field"
                  placeholder={releasePassStatus.hasTableReleasePassword ? 'Enter new password to rotate' : 'Set release password'}
                  value={releasePassInput}
                  onChange={(e) => setReleasePassInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setShowReleasePass((s) => !s)}
                  title={showReleasePass ? 'Hide password' : 'Show password'}
                >
                  {showReleasePass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="table-release-pwd-confirm" className="form-label">
                Confirm Release Password
              </label>
              <input
                id="table-release-pwd-confirm"
                type={showReleasePass ? 'text' : 'password'}
                autoComplete="new-password"
                className="input-field"
                placeholder="Re-enter password"
                value={releasePassConfirm}
                onChange={(e) => setReleasePassConfirm(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={savingReleasePass}>
              <ShieldCheck size={15} /> {savingReleasePass ? 'Saving...' : releasePassStatus.hasTableReleasePassword ? 'Update Release Password' : 'Save Release Password'}
            </button>
          </form>
        </div>
      </section>

      {/* Fresh Business Setup & Data Reset */}
      <section
        className="card"
        style={{
          padding: '1.15rem 1.25rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
          border: '1px solid #fecaca',
          background: '#fffbfb',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem' }}>
          <div>
            <strong style={{ color: '#991b1b', fontSize: '1rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={18} /> Fresh Business Setup &amp; Data Reset
            </strong>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)', marginTop: 3 }}>
              Safely back up and clear old sample/business data so you can enter your real restaurant products, categories, tables, and seats from scratch.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => {
              setShowFreshResetPanel((v) => !v);
              setFreshResetChecked(false);
              setFreshResetPhrase('');
            }}
          >
            {showFreshResetPanel ? 'Hide Reset Panel' : 'Start Fresh Business Setup...'}
          </button>
        </div>

        {showFreshResetPanel ? (
          <div
            style={{
              border: '1px solid #fca5a5',
              borderRadius: 'var(--radius-sm)',
              background: '#ffffff',
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
              <div style={{ background: '#fef2f2', padding: '0.75rem', borderRadius: 8, fontSize: '0.8rem' }}>
                <strong style={{ color: '#991b1b' }}>Data that WILL be cleared:</strong>
                <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0, lineHeight: 1.55 }}>
                  <li>All Products &amp; Categories</li>
                  <li>Live, Pending, Completed &amp; Cancelled Orders</li>
                  <li>Order History, Revenue &amp; Sales Stats</li>
                  <li>Bill Groups, Table Sessions &amp; Table Configurations</li>
                  <li>Customers, Coupons, Notifications &amp; Old QR Tokens</li>
                </ul>
              </div>
              <div style={{ background: '#f0fdf4', padding: '0.75rem', borderRadius: 8, fontSize: '0.8rem' }}>
                <strong style={{ color: '#166534' }}>Data that WILL be preserved:</strong>
                <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0, lineHeight: 1.55 }}>
                  <li>Verified pre-reset MongoDB JSON Backup (taken first!)</li>
                  <li>Admin, Chef &amp; Waiter Login Accounts</li>
                  <li>Authentication &amp; JWT Configuration</li>
                  <li>Restaurant Settings &amp; Audit Logs</li>
                  <li>Sample auto-seeding disabled on future restarts</li>
                </ul>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={freshResetChecked}
                onChange={(e) => setFreshResetChecked(e.target.checked)}
              />
              I understand a verified backup will be created first, and all listed business records will be cleared.
            </label>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 260px' }}>
                <label className="form-label" htmlFor="fresh-reset-phrase">
                  Type <code>RESET BUSINESS DATA</code> to confirm
                </label>
                <input
                  id="fresh-reset-phrase"
                  type="text"
                  className="input-field"
                  placeholder="RESET BUSINESS DATA"
                  value={freshResetPhrase}
                  onChange={(e) => setFreshResetPhrase(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn btn-danger"
                disabled={
                  freshResetting ||
                  !freshResetChecked ||
                  freshResetPhrase.trim().toUpperCase() !== 'RESET BUSINESS DATA'
                }
                onClick={async () => {
                  setFreshResetting(true);
                  try {
                    const res = await runFreshBusinessReset(freshResetPhrase.trim());
                    setFreshResetResult(res);
                    setShowFreshResetPanel(false);
                    setFreshResetChecked(false);
                    setFreshResetPhrase('');
                    await loadSystemDiagnostics();
                  } catch (err) {
                    showToast(err.message || 'Fresh business reset failed.', 'error');
                  } finally {
                    setFreshResetting(false);
                  }
                }}
              >
                <Trash2 size={15} /> {freshResetting ? 'Backing up & Resetting...' : 'Backup & Reset Business Data'}
              </button>
            </div>
          </div>
        ) : null}

        {freshResetResult ? (
          <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 8, padding: '0.75rem', fontSize: '0.82rem' }}>
            <strong style={{ color: '#166534' }}>Fresh Reset Complete</strong> — Backup verified:{' '}
            <code>{freshResetResult.backup?.fileName}</code>. Post-reset counts:{' '}
            {Object.entries(freshResetResult.countsAfter || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ')}
          </div>
        ) : null}
      </section>
    </div>
  );
}
