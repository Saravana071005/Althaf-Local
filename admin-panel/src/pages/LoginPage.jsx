import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, ShieldCheck, ChefHat, ArrowRight, Server } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { apiRequest } from '../api/client';
import { useAdmin } from '../context/AdminContext';

export default function LoginPage() {
  const {
    user,
    login,
    setupInitialAccounts,
    health,
    showToast,
    currentApiUrl,
    switchBackendUrl,
    testBackendUrl,
  } = useAdmin();
  const navigate = useNavigate();
  const location = useLocation();

  const [adminId, setAdminId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showServerPanel, setShowServerPanel] = useState(false);
  const [serverDraftUrl, setServerDraftUrl] = useState(() => currentApiUrl || '');
  const [testingServer, setTestingServer] = useState(false);
  const [serverTestMsg, setServerTestMsg] = useState('');

  // First-time owner & chef setup (active only when no Admin user exists yet)
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupForm, setSetupForm] = useState({
    adminId: '',
    adminName: 'Althaf Owner Admin',
    adminPassword: '',
    chefId: '',
    chefName: 'Kitchen Chef',
    chefPassword: '',
  });

  useEffect(() => {
    let active = true;
    apiRequest('/api/auth/setup-status')
      .then((res) => {
        if (active) setNeedsSetup(Boolean(res?.needsSetup));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (user) {
    if (user.role === 'CHEF') {
      return <Navigate to="/kitchen" replace />;
    }
    return <Navigate to={location.state?.from || '/dashboard'} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!adminId.trim() || !password) {
      setErrorMsg('Please enter both Admin ID and Password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(adminId.trim(), password, 'ADMIN');
      showToast('Signed in to ALTHAF FOOD COURT Admin Dashboard.', 'success');
      navigate(location.state?.from || '/dashboard', { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitialSetup = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!setupForm.adminId.trim() || setupForm.adminPassword.length < 6) {
      setErrorMsg('Admin ID and a password (min 6 chars) are required.');
      return;
    }
    if ((setupForm.chefId.trim() || setupForm.chefPassword) && setupForm.chefPassword.length < 6) {
      setErrorMsg('Chef password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await setupInitialAccounts(setupForm);
      showToast('Owner Admin & Chef accounts initialized securely.', 'success');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Setup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-login-shell">
      <div className="admin-login-card">
        <div style={{ textAlign: 'center', marginBottom: '1.35rem' }}>
          <BrandLogo size="md" subtitle="Master Control Center" />
          <h1
            style={{
              margin: '1rem 0 0.35rem',
              fontFamily: 'var(--font-display)',
              fontSize: '1.55rem',
              color: 'var(--brand-navy)',
            }}
          >
            {needsSetup ? 'Initial Owner & Kitchen Setup' : 'Admin Portal Sign In'}
          </h1>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.45rem' }}>
            <span className={`badge ${health?.dbConnected ? 'badge-available' : 'badge-limited'}`}>
              {health?.dbConnected
                ? 'Connected to MongoDB Atlas Backend'
                : health?.dbError || health?.error || 'Checking MongoDB Atlas Connection...'}
            </span>
          </div>
        </div>

        {needsSetup ? (
          <form onSubmit={handleInitialSetup} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)', padding: '0.6rem 0.75rem', borderRadius: 8, background: 'var(--color-ivory)', border: '1px solid var(--color-border)' }}>
              No Admin user exists yet. Configure your initial Owner Admin and optional Kitchen Chef credentials below.
            </div>
            <div>
              <label htmlFor="setup-admin-id" className="form-label">Owner Admin ID *</label>
              <input
                id="setup-admin-id"
                type="text"
                className="input-field"
                value={setupForm.adminId}
                onChange={(e) => setSetupForm((p) => ({ ...p, adminId: e.target.value }))}
                placeholder="Enter Admin ID"
              />
            </div>
            <div>
              <label htmlFor="setup-admin-pass" className="form-label">Owner Admin Password * (min 6 chars)</label>
              <input
                id="setup-admin-pass"
                type="password"
                className="input-field"
                value={setupForm.adminPassword}
                onChange={(e) => setSetupForm((p) => ({ ...p, adminPassword: e.target.value }))}
                placeholder="Enter strong Admin password"
              />
            </div>
            <hr style={{ border: 'none', borderTop: '1px dashed var(--color-border)' }} />
            <div>
              <label htmlFor="setup-chef-id" className="form-label">Initial Chef ID (optional)</label>
              <input
                id="setup-chef-id"
                type="text"
                className="input-field"
                value={setupForm.chefId}
                onChange={(e) => setSetupForm((p) => ({ ...p, chefId: e.target.value }))}
                placeholder="Enter Chef ID (e.g. CHEF-01)"
              />
            </div>
            <div>
              <label htmlFor="setup-chef-pass" className="form-label">Initial Chef Password</label>
              <input
                id="setup-chef-pass"
                type="password"
                className="input-field"
                value={setupForm.chefPassword}
                onChange={(e) => setSetupForm((p) => ({ ...p, chefPassword: e.target.value }))}
                placeholder="Enter strong Chef password"
              />
            </div>

            {errorMsg ? <div className="form-error" role="alert" style={{ fontWeight: 600 }}>{errorMsg}</div> : null}

            <button type="submit" className="btn btn-primary btn-lg" disabled={submitting} style={{ width: '100%' }}>
              <ShieldCheck size={17} />
              {submitting ? 'Creating Accounts...' : 'Initialize Admin & Chef'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="admin-id" className="form-label">Admin ID / Username</label>
              <input
                id="admin-id"
                type="text"
                className="input-field"
                value={adminId}
                onChange={(e) => setAdminId(e.target.value)}
                placeholder="Enter your Admin ID"
                autoComplete="username"
              />
            </div>

            <div>
              <label htmlFor="admin-pass" className="form-label">Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  id="admin-pass"
                  type={showPassword ? 'text' : 'password'}
                  className="input-field"
                  style={{ paddingRight: '2.7rem' }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: '0.6rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--color-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {errorMsg ? <div className="form-error" role="alert" style={{ fontWeight: 600 }}>{errorMsg}</div> : null}

            <button type="submit" className="btn btn-primary btn-lg" disabled={submitting} style={{ width: '100%' }}>
              <Lock size={17} />
              {submitting ? 'Authenticating...' : 'Sign In as Admin'}
            </button>
          </form>
        )}

        <div
          style={{
            marginTop: '1.25rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.84rem',
          }}
        >
          <span style={{ color: 'var(--color-muted)' }}>Kitchen Team?</span>
          <Link to="/chef/login" className="btn btn-outline btn-sm">
            <ChefHat size={15} /> Go to Chef Login <ArrowRight size={14} />
          </Link>
        </div>

        <div
          style={{
            marginTop: '0.85rem',
            paddingTop: '0.8rem',
            borderTop: '1px dashed var(--color-border)',
            fontSize: '0.78rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--color-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Server size={13} />
              Server: <code>{currentApiUrl}</code> ({health?.dbConnected ? 'Connected' : health?.status || 'Offline'})
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ fontSize: '0.74rem', padding: '0.2rem 0.55rem' }}
              onClick={() => {
                setServerDraftUrl(currentApiUrl || '');
                setServerTestMsg('');
                setShowServerPanel((prev) => !prev);
              }}
            >
              {showServerPanel ? 'Close Server Config' : 'Configure Render URL'}
            </button>
          </div>

          {showServerPanel ? (
            <div style={{ marginTop: '0.65rem', display: 'grid', gap: '0.5rem' }}>
              <input
                type="url"
                className="input-field"
                value={serverDraftUrl}
                onChange={(e) => setServerDraftUrl(e.target.value)}
                placeholder="https://altaf-food-court-backend.onrender.com"
              />
              {serverTestMsg ? (
                <div style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--color-burgundy-dark)' }}>
                  {serverTestMsg}
                </div>
              ) : null}
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={testingServer}
                  onClick={async () => {
                    setTestingServer(true);
                    setServerTestMsg('');
                    try {
                      const info = await testBackendUrl(serverDraftUrl);
                      setServerTestMsg(
                        info?.dbConnected
                          ? `OK • ${info.runtime || 'server'} • DB Connected (${info.dbName})`
                          : `Reachable but DB ${info?.status || 'degraded'}`
                      );
                    } catch (err) {
                      setServerTestMsg(`Failed: ${err.message}`);
                    } finally {
                      setTestingServer(false);
                    }
                  }}
                >
                  {testingServer ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    try {
                      await switchBackendUrl(serverDraftUrl);
                      setShowServerPanel(false);
                    } catch (err) {
                      setServerTestMsg(err.message);
                    }
                  }}
                >
                  Save &amp; Use Backend
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
