import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChefHat, Eye, EyeOff, Lock } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { useAdmin } from '../context/AdminContext';

export default function ChefLoginPage() {
  const { user, login, health, showToast } = useAdmin();
  const navigate = useNavigate();

  const [chefId, setChefId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (user) {
    return <Navigate to={user.role === 'CHEF' ? '/kitchen' : '/dashboard'} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!chefId.trim() || !password) {
      setErrorMsg('Please enter both Chef ID and Password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(chefId.trim(), password, 'CHEF');
      showToast('Signed in to Chef Live Orders Dashboard.', 'success');
      navigate('/kitchen', { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Chef authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-login-shell">
      <div className="admin-login-card">
        <div style={{ textAlign: 'center', marginBottom: '1.35rem' }}>
          <BrandLogo size="md" subtitle="Live Kitchen Display" />
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: '0.85rem', padding: '0.28rem 0.78rem', borderRadius: 999, background: 'var(--brand-navy-tint)', border: '1px solid var(--brand-silver)', color: 'var(--brand-navy)', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            <ChefHat size={15} /> Restricted Kitchen Portal
          </div>
          <h1
            style={{
              margin: '0.65rem 0 0.35rem',
              fontFamily: 'var(--font-heading)',
              fontSize: '1.55rem',
              color: 'var(--brand-navy)',
            }}
          >
            Chef Login
          </h1>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-muted)' }}>
            Access live Admin-accepted dine-in &amp; kitchen orders.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.55rem' }}>
            <span className={`badge ${health?.dbConnected ? 'badge-available' : 'badge-limited'}`}>
              {health?.dbConnected
                ? 'Kitchen Sync Connected'
                : health?.error || 'Checking Server Status...'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label htmlFor="chef-id" className="form-label">Chef ID / Username</label>
            <input
              id="chef-id"
              type="text"
              className="input-field"
              value={chefId}
              onChange={(e) => setChefId(e.target.value)}
              placeholder="Enter your Chef ID"
              autoComplete="username"
            />
          </div>

          <div>
            <label htmlFor="chef-pass" className="form-label">Password</label>
            <div style={{ position: 'relative' }}>
              <input
                id="chef-pass"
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
            {submitting ? 'Signing In...' : 'Open Chef Dashboard'}
          </button>
        </form>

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
          <span style={{ color: 'var(--color-muted)' }}>Owner / Admin?</span>
          <Link to="/login" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Admin Login Portal
          </Link>
        </div>
      </div>
    </div>
  );
}
