import { useState } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import type { SafeUserProfile } from '../../shared/types.js';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: SafeUserProfile) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = tab === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body = tab === 'register' ? { name, email, password } : { email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: SafeUserProfile;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Authentication failed.');
      }
      onAuthenticated(data.token, data.user);
      setName('');
      setEmail('');
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-accent)]">
              <Lock className="h-3 w-3" /> Optional Account
            </div>
            <h2 className="mt-1 text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              {tab === 'login' ? 'Sign in to BriefReady' : 'Create developer account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">
          Projects created while signed in are private to your account. Session tokens stay in memory only.
        </p>

        <div className="inline-flex w-full rounded-md border border-[var(--color-hairline)] bg-white p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`flex-1 rounded py-1.5 ${
              tab === 'login' ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`flex-1 rounded py-1.5 ${
              tab === 'register' ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]'
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="rounded-md border border-rose-300 bg-[var(--color-missing-tint)] px-3 py-2 text-xs text-rose-950">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {tab === 'register' && (
            <div>
              <label className="block text-[11px] font-semibold text-[var(--color-ink)]">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--color-ink)]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--color-ink)]">
              Password {tab === 'register' && <span className="font-normal text-[var(--color-ink-subtle)]">(8+ chars)</span>}
            </label>
            <input
              type="password"
              required
              minLength={tab === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {tab === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
