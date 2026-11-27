import React, { useState } from 'react';
import { CheckCircle2, Loader2, LogIn, LogOut, User, UserPlus, X } from 'lucide-react';
import { buildApiHeaders } from '../engine/apiClient';
import { AuthUser } from '../types/typing';

interface AccountModalProps {
  user: AuthUser | null;
  completedDsaIds: string[];
  onClose: () => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onSignOut: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  user,
  completedDsaIds,
  onClose,
  onAuthenticated,
  onSignOut,
}) => {
  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const endpoint = tab === 'signin' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        tab === 'signin'
          ? { email: email.trim(), password }
          : {
              email: email.trim(),
              password,
              displayName: displayName.trim(),
              completedDsaIds,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildApiHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        token?: string;
        user?: AuthUser;
      };

      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Authentication failed.');
        return;
      }

      onAuthenticated(data.token, data.user);
      onClose();
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="font-ui max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 text-[var(--text-primary)] shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
              <User className="h-4 w-4" />
              <span>TypeBench Account</span>
            </div>
            <h2
              id="account-modal-title"
              className="mt-1 text-lg font-semibold text-[var(--text-strong)]"
            >
              {user ? user.displayName : tab === 'signin' ? 'Sign In to Your Account' : 'Create an Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">Signed in as</span>
                <span className="flex items-center gap-1 font-medium text-[var(--success)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Active Session</span>
                </span>
              </div>
              <div className="text-sm font-semibold text-[var(--text-strong)]">{user.displayName}</div>
              <div className="text-xs text-[var(--text-muted)]">{user.email}</div>
              <div className="border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)] tabular-nums">
                DSA Problems Synced:{' '}
                <span className="font-semibold text-[var(--accent)]">
                  {Math.max(user.completedDsaIds.length, completedDsaIds.length)} completed
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onSignOut();
                onClose();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-2.5 text-sm font-semibold text-[var(--error)] transition-colors hover:bg-[var(--error)] hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setTab('signin');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 font-medium transition-colors ${
                  tab === 'signin'
                    ? 'bg-[var(--bg-canvas)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('signup');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 font-medium transition-colors ${
                  tab === 'signup'
                    ? 'bg-[var(--bg-canvas)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Create Account</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {tab === 'signup' && (
                <label className="block space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Display Name</span>
                  <input
                    type="text"
                    required
                    maxLength={36}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Alex Chen"
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
              )}

              <label className="block space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Email Address</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Password (min 6 characters)</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </label>

              {error && (
                <div className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs font-medium text-[var(--error)]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{tab === 'signin' ? 'Sign In' : 'Create Account & Sync Progress'}</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
