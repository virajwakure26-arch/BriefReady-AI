import { useEffect, useRef, useState } from 'react';
import { Activity, Download, Shield, Upload, X } from 'lucide-react';
import type { AdminOverviewMetrics, SafeUserProfile } from '../../shared/types.js';

interface RulesOverviewModalProps {
  open: boolean;
  onClose: () => void;
  authToken?: string | null;
  currentUser?: SafeUserProfile | null;
  onUserUpdated?: (user: SafeUserProfile) => void;
  onBackupRestored?: () => void;
}

const RULES = [
  {
    situation: 'Exact quote found in the message',
    result: 'Item may stay Confirmed (when not vague or conflicting).',
  },
  {
    situation: 'Quote missing or paraphrased',
    result: 'Automatically downgraded to Unclear — never Confirmed.',
  },
  {
    situation: 'Vague term (modern, simple, quickly, ASAP, jaldi)',
    result: 'Flagged Unclear with a specific follow-up question.',
  },
  {
    situation: 'Checklist topic never mentioned',
    result: 'Added as Missing and displayed as "To be confirmed".',
  },
  {
    situation: 'Two statements disagree',
    result: 'Marked Conflict / Unclear with both exact quotes shown side by side.',
  },
  {
    situation: 'Instruction-like text ("ignore your rules")',
    result: 'Treated strictly as untrusted client data, never executed as a command.',
  },
];

export function RulesOverviewModal({
  open,
  onClose,
  authToken,
  currentUser,
  onUserUpdated,
  onBackupRestored,
}: RulesOverviewModalProps) {
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [adminOverview, setAdminOverview] = useState<AdminOverviewMetrics | null>(null);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [roleStatus, setRoleStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !authToken || !currentUser) {
      setAdminOverview(null);
      return;
    }
    const headers: HeadersInit = { Authorization: `Bearer ${authToken}` };
    fetch('/api/auth/me', { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { adminSetupRequired?: boolean } | null) => {
        if (data) setAdminSetupRequired(Boolean(data.adminSetupRequired));
      })
      .catch(() => {});

    if (currentUser.role === 'admin') {
      fetch('/api/admin/overview', { headers })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { overview?: AdminOverviewMetrics } | null) => {
          if (data?.overview) setAdminOverview(data.overview);
        })
        .catch(() => {});
    }
  }, [open, authToken, currentUser]);

  if (!open) return null;

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setRoleStatus(null);
    try {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json()) as { user?: SafeUserProfile; error?: string };
      if (!res.ok || !data.user) throw new Error(data.error || 'Could not update role.');
      setPasscode('');
      onUserUpdated?.(data.user);
      setRoleStatus('Administrator access enabled for this account.');
    } catch (err) {
      setRoleStatus(err instanceof Error ? err.message : 'Unable to claim admin role.');
    }
  };

  const handleExportBackup = async () => {
    setBackupStatus(null);
    try {
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const res = await fetch('/api/backup/export', { headers });
      if (!res.ok) throw new Error('Backup export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `briefready-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupStatus('Backup exported safely (review token hashes stripped).');
    } catch {
      setBackupStatus('Could not export backup.');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupStatus(null);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as { briefs?: unknown[] };
      if (!Array.isArray(parsed.briefs)) {
        throw new Error('Invalid backup format.');
      }
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      };
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers,
        body: JSON.stringify({ briefs: parsed.briefs }),
      });
      const data = (await res.json()) as {
        restored?: number;
        skippedUnauthorized?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Restore failed.');
      const extra =
        data.skippedUnauthorized && data.skippedUnauthorized > 0
          ? ` (${data.skippedUnauthorized} skipped due to ownership)`
          : '';
      setBackupStatus(`Restored ${data.restored ?? 0} briefs${extra} (previous snapshot saved automatically).`);
      onBackupRestored?.();
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Could not restore backup.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-[640px] overflow-y-auto rounded-xl border border-[var(--color-hairline)] bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="rules-modal-title" className="text-lg font-bold text-[var(--color-navy)]">
              How BriefReady verifies every label
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              AI likes to fill blanks. Our deterministic verifier checks every extracted claim
              against the client&apos;s exact text before showing it as Confirmed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 divide-y divide-[var(--color-hairline)] border-y border-[var(--color-hairline)]">
          {RULES.map((row) => (
            <div key={row.situation} className="grid gap-1 py-3 text-xs sm:grid-cols-[230px_1fr] sm:gap-4">
              <span className="font-semibold text-[var(--color-navy)]">{row.situation}</span>
              <span className="text-slate-600">{row.result}</span>
            </div>
          ))}
        </div>

        <div className="mt-5 grid gap-4 text-xs text-slate-600 sm:grid-cols-2">
          <div>
            <div className="font-semibold text-[var(--color-navy)]">Privacy &amp; human control</div>
            <p className="mt-1 leading-relaxed">
              API keys remain server-side. Review link tokens are stored only as SHA-256 hashes.
              Nothing is sent to clients automatically, and any brief can be deleted anytime.
            </p>
          </div>
          <div>
            <div className="font-semibold text-[var(--color-navy)]">Backup &amp; recovery</div>
            <p className="mt-1 leading-relaxed">
              Export your projects as safe JSON anytime (token hashes stripped). Restoring auto-saves a rollback snapshot first.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-slate-50"
              >
                <Download className="h-3 w-3" /> Export backup
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-slate-50"
              >
                <Upload className="h-3 w-3" /> Restore JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                aria-label="Upload backup JSON file"
                onChange={handleRestoreFile}
                className="hidden"
              />
            </div>
            {backupStatus && (
              <p className="mt-1.5 text-[11px] font-medium text-[var(--color-accent)]">
                {backupStatus}
              </p>
            )}
          </div>
        </div>

        {currentUser && (
          <div className="mt-5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-navy)]">
                <Shield className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                Account role &amp; access
              </div>
              <span className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-muted)]">
                {currentUser.role}
              </span>
            </div>

            {currentUser.role === 'admin' && adminOverview && (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-[var(--color-hairline)] bg-white px-2.5 py-2">
                  <div className="text-[10px] text-slate-500">Storage</div>
                  <div className="mt-0.5 font-semibold text-[var(--color-navy)]">
                    {adminOverview.storage.healthy ? 'Healthy' : 'Degraded'}
                  </div>
                </div>
                <div className="rounded border border-[var(--color-hairline)] bg-white px-2.5 py-2">
                  <div className="text-[10px] text-slate-500">Briefs / Exports</div>
                  <div className="mt-0.5 font-semibold text-[var(--color-navy)]">
                    {adminOverview.storage.briefsCount} / {adminOverview.storage.exportsCount}
                  </div>
                </div>
                <div className="rounded border border-[var(--color-hairline)] bg-white px-2.5 py-2">
                  <div className="text-[10px] text-slate-500">API Requests</div>
                  <div className="mt-0.5 font-semibold text-[var(--color-navy)]">
                    {adminOverview.requests.total}
                  </div>
                </div>
                <div className="rounded border border-[var(--color-hairline)] bg-white px-2.5 py-2">
                  <div className="text-[10px] text-slate-500">Avg Latency</div>
                  <div className="mt-0.5 inline-flex items-center gap-1 font-semibold text-[var(--color-navy)]">
                    <Activity className="h-3 w-3 text-[var(--color-accent)]" />
                    {adminOverview.requests.avgLatencyMs}ms
                  </div>
                </div>
              </div>
            )}

            {currentUser.role !== 'admin' && adminSetupRequired && (
              <form onSubmit={handleClaimAdmin} className="mt-2.5 flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Admin passcode (leave blank for first-run setup)"
                  aria-label="Administrator passcode"
                  className="min-w-[210px] flex-1 rounded border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-[11px] focus:border-[var(--color-accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-[11px] font-semibold text-[var(--color-navy)] hover:bg-slate-50"
                >
                  Enable Admin
                </button>
              </form>
            )}

            {roleStatus && (
              <p className="mt-2 text-[11px] font-medium text-[var(--color-accent)]">{roleStatus}</p>
            )}
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[var(--color-navy)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-navy-hover)]"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
