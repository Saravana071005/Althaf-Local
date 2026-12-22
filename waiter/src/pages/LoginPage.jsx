import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import BrandLogo from '../../../../shared/components/BrandLogo.jsx';
import { useWaiter } from '../context/WaiterContext';

export default function LoginPage() {
  const { user, login } = useWaiter();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = location.state?.from || '/home';

  const [waiterId, setWaiterId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user) {
      navigate(fromPath, { replace: true });
    }
  }, [user, fromPath, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!waiterId.trim() || !password) {
      setError('Enter your Waiter ID and password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(waiterId.trim(), password);
      navigate(fromPath, { replace: true });
    } catch (err) {
      if (err?.status === 401) {
        setError('Invalid ID or password.');
      } else if (err?.status === 403) {
        setError(err.message || 'Account disabled or not authorized for Waiter access.');
      } else if (err?.status >= 500) {
        setError(err.message || 'Server or database error. Please retry shortly.');
      } else {
        setError(err.message || 'Sign-in failed. Verify your Waiter credentials.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="waiter-login-screen">
      <div className="waiter-login-card">
        <div style={{ textAlign: 'center', marginBottom: '1.35rem', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <BrandLogo size="md" showWordmark={false} />
          <h1
            style={{
              margin: '0.55rem 0 0',
              fontFamily: 'var(--font-heading)',
              fontSize: '1.3rem',
              color: 'var(--brand-navy)',
            }}
          >
            ALTHAF FOOD COURT
          </h1>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              marginTop: '0.35rem',
              padding: '0.2rem 0.65rem',
              borderRadius: '999px',
              background: '#eef2f7',
              color: 'var(--brand-navy)',
              fontSize: '0.76rem',
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={14} /> Authorized Waiter Portal
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            style={{
              marginBottom: '1rem',
              padding: '0.72rem 0.9rem',
              borderRadius: 'var(--radius-sm)',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              fontSize: '0.86rem',
              display: 'flex',
              gap: '0.5rem',
              alignItems: 'flex-start',
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div>
            <label
              htmlFor="waiterId"
              style={{ display: 'block', fontWeight: 600, fontSize: '0.84rem', marginBottom: 4 }}
            >
              Waiter ID
            </label>
            <input
              id="waiterId"
              type="text"
              className="input-field"
              placeholder="Enter Waiter ID (e.g. waiter01)"
              value={waiterId}
              onChange={(e) => setWaiterId(e.target.value)}
              autoComplete="username"
            />
          </div>

          <div>
            <label
              htmlFor="waiterPassword"
              style={{ display: 'block', fontWeight: 600, fontSize: '0.84rem', marginBottom: 4 }}
            >
              Password
            </label>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <input
                id="waiterPassword"
                type={showPassword ? 'text' : 'password'}
                className="input-field"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="btn btn-outline"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((s) => !s)}
                style={{ padding: '0.58rem 0.65rem', flexShrink: 0 }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button type="submit" className="btn btn-primary btn-touch" disabled={submitting} style={{ width: '100%' }}>
            <KeyRound size={16} /> {submitting ? 'Signing In...' : 'Sign In as Waiter'}
          </button>
        </form>

        <p
          style={{
            marginTop: '1rem',
            marginBottom: 0,
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
            textAlign: 'center',
          }}
        >
          Waiter accounts are managed securely by Admin. Unauthenticated access is blocked.
        </p>
      </div>
    </div>
  );
}
