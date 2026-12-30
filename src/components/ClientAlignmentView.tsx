import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  ApprovalStatus,
  BriefRecord,
  ClientReviewStatus,
  FeedbackResolution,
} from '../../shared/types.js';
import { deriveDeliverablesFromBrief } from '../utils/clarity.js';
import { formatRelativeTime } from '../utils/safety.js';

interface ClientAlignmentViewProps {
  brief: BriefRecord;
  onUpdateApproval: (status: ApprovalStatus, note?: string) => Promise<void>;
  onSubmitClientReview: (payload: {
    targetId: string;
    targetLabel: string;
    targetType: 'item' | 'deliverable' | 'change';
    status: ClientReviewStatus;
    comment: string;
  }) => Promise<void>;
  onCreateReviewLink?: (payload: {
    label: string;
    clientName: string;
    clientEmail: string;
    expiresInDays: number;
  }) => Promise<{ reviewUrl: string } | null>;
  onRevokeReviewLink?: (linkId: string) => Promise<void>;
  onRegenerateReviewLink?: (linkId: string) => Promise<{ reviewUrl: string } | null>;
  onRespondToClientFeedback?: (payload: {
    targetId: string;
    resolution: FeedbackResolution;
    response?: string;
    updateRequirement?: boolean;
  }) => Promise<void>;
  onSaveVersion?: (summary?: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

const APPROVAL_OPTIONS: Array<{ value: ApprovalStatus; label: string; desc: string }> = [
  { value: 'draft', label: 'Draft', desc: 'Still collecting requirements internally' },
  { value: 'ready_for_review', label: 'Ready for review', desc: 'Shared locally for client review' },
  { value: 'changes_requested', label: 'Changes requested', desc: 'Client asked for updates before sign-off' },
  { value: 'approved', label: 'Approved', desc: 'Locks snapshot as baseline scope' },
];

export function ClientAlignmentView({
  brief,
  onUpdateApproval,
  onSubmitClientReview,
  onCreateReviewLink,
  onRevokeReviewLink,
  onRegenerateReviewLink,
  onRespondToClientFeedback,
  onSaveVersion,
  onNotify,
}: ClientAlignmentViewProps) {
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [triageReplies, setTriageReplies] = useState<Record<string, string>>({});
  const [triageFilter, setTriageFilter] = useState<'all' | 'pending' | 'clarification' | 'suggested'>('all');
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [linkClientName, setLinkClientName] = useState('');
  const [linkClientEmail, setLinkClientEmail] = useState('');
  const [linkExpiryDays, setLinkExpiryDays] = useState(7);
  const [creatingLink, setCreatingLink] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [lastGeneratedUrl, setLastGeneratedUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmLockBaseline, setConfirmLockBaseline] = useState(false);

  const confirmedItems = useMemo(
    () => brief.items.filter((i) => i.label === 'confirmed'),
    [brief.items]
  );
  const unresolvedItems = useMemo(
    () => brief.items.filter((i) => i.label !== 'confirmed'),
    [brief.items]
  );
  const deliverables = useMemo(() => deriveDeliverablesFromBrief(brief), [brief]);
  const confirmedDeliverables = deliverables.filter((d) => !d.isUnresolved);
  const changeRequests = brief.changeRequests ?? [];
  const openQuestions = brief.questions.filter((q) => !q.answered);
  const currentApproval: ApprovalStatus = brief.approvalStatus ?? 'draft';
  const reviews = brief.clientReviews ?? {};
  const reviewEntries = useMemo(() => {
    const entries = Object.values(reviews);
    return entries.map((r) => {
      const item = brief.items.find((it) => it.id === r.targetId);
      const chg = (brief.changeRequests ?? []).find((c) => c.id === r.targetId);
      return {
        ...r,
        label: item?.category ?? chg?.requestedFeature ?? r.targetId,
        currentValue: item?.value ?? chg?.sourceQuote ?? '',
        isBriefItem: Boolean(item),
      };
    });
  }, [reviews, brief.items, brief.changeRequests]);

  const feedbackStats = useMemo(() => {
    const confirmed = reviewEntries.filter((r) => r.status === 'confirmed').length;
    const clarifications = reviewEntries.filter((r) => r.status === 'clarification_requested').length;
    const suggested = reviewEntries.filter(
      (r) => r.status === 'change_suggested' || r.status === 'rejected'
    ).length;
    const pending = reviewEntries.filter(
      (r) =>
        (r.status === 'clarification_requested' ||
          r.status === 'change_suggested' ||
          r.status === 'rejected') &&
        (r.developerResolution ?? 'pending') === 'pending'
    ).length;
    return { confirmed, clarifications, suggested, pending };
  }, [reviewEntries]);

  const filteredTriageEntries = useMemo(() => {
    return reviewEntries.filter((r) => {
      if (triageFilter === 'pending') {
        return (
          (r.status === 'clarification_requested' ||
            r.status === 'change_suggested' ||
            r.status === 'rejected') &&
          (r.developerResolution ?? 'pending') === 'pending'
        );
      }
      if (triageFilter === 'clarification') return r.status === 'clarification_requested';
      if (triageFilter === 'suggested') {
        return r.status === 'change_suggested' || r.status === 'rejected';
      }
      return true;
    });
  }, [reviewEntries, triageFilter]);

  const latestVerifiedApproval = brief.verifiedApprovals?.[0] ?? null;
  const activeLinks = (brief.reviewLinks ?? []).filter(
    (l) => !l.revokedAt && new Date(l.expiresAt).getTime() > Date.now()
  );

  const timelineItem = brief.items.find((i) => i.categoryKey === 'deadline');
  const clientRespItem = brief.items.find(
    (i) => i.categoryKey === 'client_responsibilities' || i.categoryKey === 'content_assets'
  );

  const handleAction = async (
    targetId: string,
    targetLabel: string,
    targetType: 'item' | 'deliverable' | 'change',
    status: ClientReviewStatus
  ) => {
    setBusyId(targetId);
    try {
      const comment = (commentDrafts[targetId] ?? reviews[targetId]?.comment ?? '').trim();
      await onSubmitClientReview({ targetId, targetLabel, targetType, status, comment });
      onNotify(`Saved client response for ${targetLabel}.`);
      setOpenCommentId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleApprovalSelect = async (next: ApprovalStatus) => {
    if (next === 'approved' && !confirmLockBaseline) {
      setConfirmLockBaseline(true);
      return;
    }
    setConfirmLockBaseline(false);
    setBusyId('approval');
    try {
      await onUpdateApproval(next, approvalNote.trim() || undefined);
      setApprovalNote('');
      onNotify(`Developer status set to ${next.replace(/_/g, ' ')} (not client-token verified).`);
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateReviewLink) return;
    setCreatingLink(true);
    try {
      const res = await onCreateReviewLink({
        label: linkClientName.trim() ? `Review for ${linkClientName.trim()}` : 'Client Review Link',
        clientName: linkClientName.trim(),
        clientEmail: linkClientEmail.trim(),
        expiresInDays: linkExpiryDays,
      });
      if (res?.reviewUrl) {
        setLastGeneratedUrl(res.reviewUrl);
        setLinkClientName('');
        setLinkClientEmail('');
        onNotify('Secure client review link created. Copy it now — it is shown only once.');
      }
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRegenerateLink = async (linkId: string) => {
    if (!onRegenerateReviewLink) return;
    setRegeneratingId(linkId);
    try {
      const res = await onRegenerateReviewLink(linkId);
      if (res?.reviewUrl) {
        setLastGeneratedUrl(res.reviewUrl);
        onNotify('Link regenerated — old link revoked and new link ready to copy.');
      }
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleTriageAction = async (
    targetId: string,
    resolution: FeedbackResolution,
    updateRequirement = false
  ) => {
    if (!onRespondToClientFeedback) return;
    setBusyId(`triage-${targetId}`);
    try {
      await onRespondToClientFeedback({
        targetId,
        resolution,
        response: (triageReplies[targetId] ?? '').trim() || undefined,
        updateRequirement,
      });
      setTriageReplies((prev) => {
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
      onNotify(
        resolution === 'accepted'
          ? 'Accepted client suggestion and updated requirement.'
          : resolution === 'rejected'
            ? 'Declined suggested change and logged response.'
            : 'Saved response to client feedback.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      onNotify('Review link copied to clipboard.');
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      onNotify('Could not copy automatically. Select the URL manually.');
    }
  };

  const renderActionRow = (
    targetId: string,
    targetLabel: string,
    targetType: 'item' | 'deliverable' | 'change'
  ) => {
    const existing = reviews[targetId];
    const isCommentOpen = openCommentId === targetId;
    const commentValue = commentDrafts[targetId] ?? existing?.comment ?? '';

    return (
      <div className="mt-3 space-y-2 border-t border-[var(--color-hairline)] pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyId === targetId}
            onClick={() => handleAction(targetId, targetLabel, targetType, 'confirmed')}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              existing?.status === 'confirmed'
                ? 'border-[var(--color-confirmed)] bg-[var(--color-confirmed)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-confirmed)]'
            }`}
          >
            <Check className="h-3 w-3" /> Confirm
          </button>
          <button
            type="button"
            disabled={busyId === targetId}
            onClick={() => handleAction(targetId, targetLabel, targetType, 'clarification_requested')}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              existing?.status === 'clarification_requested'
                ? 'border-[var(--color-unclear)] bg-[var(--color-unclear)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-unclear)]'
            }`}
          >
            <HelpCircle className="h-3 w-3" /> Request clarification
          </button>
          <button
            type="button"
            disabled={busyId === targetId}
            onClick={() => handleAction(targetId, targetLabel, targetType, 'change_suggested')}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              existing?.status === 'change_suggested'
                ? 'border-[var(--color-missing)] bg-[var(--color-missing)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-missing)]'
            }`}
          >
            <AlertCircle className="h-3 w-3" /> Suggest a change
          </button>
          <button
            type="button"
            onClick={() => setOpenCommentId(isCommentOpen ? null : targetId)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--color-accent)] hover:underline whitespace-nowrap"
          >
            <MessageSquare className="h-3 w-3" />
            {existing?.comment ? 'Edit comment' : 'Add comment'}
          </button>
        </div>

        {existing?.comment && !isCommentOpen && (
          <p className="rounded bg-[var(--color-ivory)] px-2.5 py-1.5 text-xs text-[var(--color-ink-muted)]">
            Client comment: &ldquo;{existing.comment}&rdquo;
          </p>
        )}

        {isCommentOpen && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={commentValue}
              onChange={(e) =>
                setCommentDrafts((prev) => ({ ...prev, [targetId]: e.target.value }))
              }
              placeholder="Write a clear note for the project brief..."
              className="flex-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                handleAction(
                  targetId,
                  targetLabel,
                  targetType,
                  existing?.status ?? 'pending'
                )
              }
              className="rounded-md bg-[var(--color-ink)] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
            >
              Save comment
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--color-ivory)] p-4 pb-28 sm:p-8">
      <div className="mx-auto max-w-[820px] space-y-8">
        {/* Real Client Portal Link Manager */}
        <section className="rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                <Link2 className="h-3.5 w-3.5" />
                Client Collaboration Portal
              </div>
              <h2 className="mt-1 text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Share a secure client review link
              </h2>
              <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                Links use random expiring tokens (only hashed tokens are stored on the server). Clients review requirements, request changes, and submit verified approval without seeing developer controls.
              </p>
            </div>
            <span className="font-[var(--font-mono)] text-[11px] font-semibold uppercase text-[var(--color-ink)]">
              {currentApproval.replace(/_/g, ' ')}
            </span>
          </div>

          {onCreateReviewLink && (
            <form onSubmit={handleGenerateLink} className="grid gap-2.5 sm:grid-cols-[1fr_1fr_110px_auto]">
              <input
                type="text"
                value={linkClientName}
                onChange={(e) => setLinkClientName(e.target.value)}
                placeholder="Client name (optional)"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-2 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
              <input
                type="email"
                value={linkClientEmail}
                onChange={(e) => setLinkClientEmail(e.target.value)}
                placeholder="Client email (optional)"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-2 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
              <select
                value={linkExpiryDays}
                onChange={(e) => setLinkExpiryDays(Number(e.target.value))}
                aria-label="Link expiration"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-2 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              >
                <option value={1}>1 day</option>
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
              </select>
              <button
                type="submit"
                disabled={creatingLink}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60 whitespace-nowrap"
              >
                {creatingLink ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                Generate Link
              </button>
            </form>
          )}

          {lastGeneratedUrl && (
            <div className="rounded-lg border border-emerald-300 bg-[var(--color-confirmed-tint)] p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-[var(--color-confirmed)]">
                New review link ready — copy it now (shown only once for security)
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="flex-1 truncate rounded bg-white px-2.5 py-1.5 font-[var(--font-mono)] text-[11px] text-[var(--color-ink)] border border-emerald-200">
                  {lastGeneratedUrl}
                </code>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(lastGeneratedUrl)}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)] px-3 py-1.5 text-[11px] font-semibold text-white"
                  >
                    {copiedUrl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={lastGeneratedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-400 bg-white px-3 py-1.5 text-[11px] font-semibold text-[var(--color-confirmed)]"
                  >
                    <ExternalLink className="h-3 w-3" /> Open
                  </a>
                </div>
              </div>
            </div>
          )}

          {(brief.reviewLinks ?? []).length > 0 && (
            <div className="space-y-2">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Issued review links ({(brief.reviewLinks ?? []).length})
              </div>
              <ul className="divide-y divide-[var(--color-hairline)] rounded-lg border border-[var(--color-hairline)] bg-white text-xs">
                {(brief.reviewLinks ?? []).map((link) => {
                  const expired = new Date(link.expiresAt).getTime() <= Date.now();
                  const statusLabel = link.revokedAt ? 'Revoked' : expired ? 'Expired' : 'Active';
                  return (
                    <li key={link.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--color-ink)]">{link.label}</span>
                          <span className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                            ···{link.tokenPreview}
                          </span>
                          <span
                            className={`font-[var(--font-mono)] text-[10px] font-semibold uppercase ${
                              statusLabel === 'Active'
                                ? 'text-[var(--color-confirmed)]'
                                : 'text-[var(--color-missing)]'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--color-ink-subtle)]">
                          Expires {new Date(link.expiresAt).toLocaleDateString()}
                          {link.lastAccessedAt ? ` · Last opened ${new Date(link.lastAccessedAt).toLocaleDateString()}` : ''}
                          {link.usedForApprovalAt ? ` · Used for approval` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {onRegenerateReviewLink && !link.revokedAt && (
                          <button
                            type="button"
                            disabled={regeneratingId === link.id}
                            onClick={() => handleRegenerateLink(link.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:border-[var(--color-accent)] disabled:opacity-50"
                          >
                            {regeneratingId === link.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                            Regenerate
                          </button>
                        )}
                        {statusLabel === 'Active' && onRevokeReviewLink && (
                          <button
                            type="button"
                            onClick={() => onRevokeReviewLink(link.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-[var(--color-missing)] hover:bg-[var(--color-missing-tint)]"
                          >
                            <Trash2 className="h-3 w-3" /> Revoke
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Token-Verified Client Approvals */}
          {(brief.verifiedApprovals ?? []).length > 0 && (
            <div className="rounded-lg border border-emerald-300 bg-[var(--color-confirmed-tint)] p-3.5 space-y-1.5 text-xs">
              <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-confirmed)]">
                <ShieldCheck className="h-4 w-4" />
                Verified client approvals ({brief.verifiedApprovals!.length})
              </div>
              {brief.verifiedApprovals!.map((apr) => (
                <div key={apr.id} className="text-emerald-950">
                  <strong>{apr.clientName}</strong>
                  {apr.clientEmail ? ` (${apr.clientEmail})` : ''} approved Version {apr.versionNumber} on{' '}
                  {new Date(apr.approvedAt).toLocaleString()}
                  {apr.unresolvedCountAtApproval ? ` · ${apr.unresolvedCountAtApproval} unresolved noted` : ''}
                  {apr.note ? ` — "${apr.note}"` : ''}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Client Collaboration Summary Strip */}
        <section className="grid grid-cols-2 divide-y divide-[var(--color-hairline)] rounded-xl border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] sm:grid-cols-5 sm:divide-x sm:divide-y-0 text-xs">
          <div className="p-3.5">
            <div className="text-[11px] text-[var(--color-ink-subtle)]">Client confirmed</div>
            <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-confirmed)] tabular-nums">
              {feedbackStats.confirmed}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-[var(--color-ink-subtle)]">Clarifications</div>
            <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-unclear)] tabular-nums">
              {feedbackStats.clarifications}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-[var(--color-ink-subtle)]">Suggested changes</div>
            <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-accent)] tabular-nums">
              {feedbackStats.suggested}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-[var(--color-ink-subtle)]">Pending triage</div>
            <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-missing)] tabular-nums">
              {feedbackStats.pending}
            </div>
          </div>
          <div className="col-span-2 p-3.5 sm:col-span-1">
            <div className="text-[11px] text-[var(--color-ink-subtle)]">Approval / link</div>
            <div className="mt-1 text-[11px] font-semibold text-[var(--color-ink)]">
              {latestVerifiedApproval
                ? `Approved v${latestVerifiedApproval.versionNumber}`
                : activeLinks.length > 0
                  ? 'Link active'
                  : 'No active link'}
            </div>
            {brief.lastClientFeedbackAt && (
              <div className="mt-0.5 text-[10px] text-[var(--color-ink-subtle)]">
                {formatRelativeTime(brief.lastClientFeedbackAt)}
              </div>
            )}
          </div>
        </section>

        {/* Detailed Developer Feedback Triage Panel */}
        {reviewEntries.length > 0 && onRespondToClientFeedback && (
          <section className="rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                  Feedback Triage
                </div>
                <h2 className="mt-0.5 text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                  Client feedback &amp; suggested changes
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `All (${reviewEntries.length})`],
                    ['pending', `Pending (${feedbackStats.pending})`],
                    ['clarification', `Clarifications (${feedbackStats.clarifications})`],
                    ['suggested', `Changes (${feedbackStats.suggested})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTriageFilter(key)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                      triageFilter === key
                        ? 'bg-[var(--color-ink)] text-white'
                        : 'border border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink-muted)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                {onSaveVersion && (
                  <button
                    type="button"
                    onClick={() =>
                      onSaveVersion(
                        `Updated brief after triaging client feedback (${feedbackStats.pending} pending).`
                      )
                    }
                    className="ml-1 inline-flex items-center gap-1 rounded-md bg-[var(--color-accent)] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
                  >
                    New version (v{brief.versions.length + 1})
                  </button>
                )}
              </div>
            </div>

            {filteredTriageEntries.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-white p-4 text-xs text-[var(--color-ink-subtle)]">
                No feedback items match this filter.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredTriageEntries.map((entry) => {
                  const isBusy = busyId === `triage-${entry.targetId}`;
                  const resolution = entry.developerResolution ?? 'pending';
                  const hasSuggested = Boolean(entry.suggestedWording?.trim());
                  return (
                    <div
                      key={entry.targetId}
                      className="rounded-xl border border-[var(--color-hairline)] bg-white p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--color-ink)]">{entry.label}</span>
                          <span
                            className={`font-[var(--font-mono)] text-[10px] font-semibold uppercase ${
                              entry.status === 'confirmed'
                                ? 'text-[var(--color-confirmed)]'
                                : entry.status === 'clarification_requested'
                                  ? 'text-[var(--color-unclear)]'
                                  : 'text-[var(--color-missing)]'
                            }`}
                          >
                            {entry.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <span className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                          Triage: {resolution}
                        </span>
                      </div>

                      {entry.reason && (
                        <p className="text-[var(--color-ink-muted)]">
                          <strong className="text-[var(--color-ink)]">Reason:</strong> {entry.reason}
                        </p>
                      )}
                      {entry.suggestedWording && (
                        <div className="rounded-md border border-blue-200 bg-[var(--color-accent-soft)]/50 px-3 py-2 text-[var(--color-ink)]">
                          <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-accent)]">
                            Suggested wording
                          </div>
                          <p className="mt-0.5 font-medium">&ldquo;{entry.suggestedWording}&rdquo;</p>
                        </div>
                      )}
                      {entry.comment && !entry.comments?.length && (
                        <p className="text-[var(--color-ink-muted)]">&ldquo;{entry.comment}&rdquo;</p>
                      )}

                      {(entry.comments ?? []).length > 0 && (
                        <div className="space-y-1.5 rounded-md bg-[var(--color-ivory)] p-2.5">
                          {(entry.comments ?? []).map((c) => (
                            <div
                              key={c.id}
                              className={
                                c.authorRole === 'developer'
                                  ? 'border-l-2 border-[var(--color-accent)] pl-2 text-[var(--color-ink)]'
                                  : 'border-l-2 border-[var(--color-hairline-strong)] pl-2 text-[var(--color-ink-muted)]'
                              }
                            >
                              <span className="font-semibold text-[var(--color-ink)]">
                                {c.authorName}:
                              </span>{' '}
                              {c.text}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          value={triageReplies[entry.targetId] ?? ''}
                          onChange={(e) =>
                            setTriageReplies((prev) => ({
                              ...prev,
                              [entry.targetId]: e.target.value,
                            }))
                          }
                          placeholder="Write a reply to the client..."
                          className="flex-1 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {hasSuggested && entry.isBriefItem && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTriageAction(entry.targetId, 'accepted', true)}
                              className="rounded-md bg-[var(--color-confirmed)] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                            >
                              Accept &amp; update
                            </button>
                          )}
                          {(entry.status === 'change_suggested' || entry.status === 'rejected') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTriageAction(entry.targetId, 'rejected', false)}
                              className="rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-missing)] hover:bg-[var(--color-missing-tint)] disabled:opacity-50 whitespace-nowrap"
                            >
                              Decline
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTriageAction(entry.targetId, 'responded', false)}
                            className="rounded-md bg-[var(--color-ink)] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50 whitespace-nowrap"
                          >
                            {isBusy ? 'Saving…' : 'Send reply'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Client-Facing Project Document */}
        <article className="rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 shadow-xs sm:p-10 space-y-8">
          {/* Overview */}
          <header className="space-y-2 border-b border-[var(--color-hairline)] pb-6">
            <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
              Shared Project Review · Version {brief.versions.length}
            </div>
            <h2 className="text-3xl font-semibold text-[var(--color-ink)]">{brief.title}</h2>
            <p className="text-sm leading-relaxed text-[var(--color-ink-muted)]">
              {brief.briefSections?.projectOverview ||
                'Review every item below and confirm what is accurate, request clarification, or suggest changes before development begins.'}
            </p>
          </header>

          {/* Confirmed Scope */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Confirmed scope ({confirmedItems.length})
            </h3>
            {confirmedItems.length === 0 ? (
              <p className="text-sm text-[var(--color-ink-subtle)]">No items confirmed yet.</p>
            ) : (
              <div className="space-y-3">
                {confirmedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--color-hairline)] bg-white p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--color-ink)]">
                        {item.category}
                      </span>
                      <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-confirmed)]">
                        {reviews[item.id]?.status?.replace(/_/g, ' ') || 'Confirmed'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-[var(--color-ink-muted)]">{item.value}</p>
                    {renderActionRow(item.id, item.category, 'item')}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Deliverables */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Deliverables ({confirmedDeliverables.length})
            </h3>
            <ul className="divide-y divide-[var(--color-hairline)] rounded-xl border border-[var(--color-hairline)] bg-white">
              {confirmedDeliverables.map((del) => (
                <li key={del.id} className="p-4 text-sm">
                  <div className="flex items-center gap-2 font-semibold text-[var(--color-ink)]">
                    <CheckCircle2 className="h-4 w-4 text-[var(--color-confirmed)] shrink-0" />
                    {del.name}
                  </div>
                  <p className="mt-1 pl-6 text-xs text-[var(--color-ink-muted)]">{del.description}</p>
                </li>
              ))}
              {confirmedDeliverables.length === 0 && (
                <li className="p-4 text-xs text-[var(--color-ink-subtle)]">
                  Deliverables will appear here once scope items are confirmed.
                </li>
              )}
            </ul>
          </section>

          {/* Timeline & Client Responsibilities */}
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--color-hairline)] bg-white p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink-subtle)] font-[var(--font-mono)]">
                Timeline
              </div>
              <p className="text-sm text-[var(--color-ink)]">
                {brief.briefSections?.timeline || timelineItem?.value || 'To be confirmed'}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--color-hairline)] bg-white p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink-subtle)] font-[var(--font-mono)]">
                Client responsibilities
              </div>
              <p className="text-sm text-[var(--color-ink)]">
                {brief.briefSections?.clientResponsibilities ||
                  clientRespItem?.value ||
                  'To be confirmed'}
              </p>
            </div>
          </section>

          {/* Open Questions & Unresolved Requirements */}
          {(openQuestions.length > 0 || unresolvedItems.length > 0) && (
            <section className="space-y-3">
              <h3 className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Open questions &amp; unresolved items
              </h3>
              <div className="space-y-2.5">
                {unresolvedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-dashed border-amber-300 bg-[var(--color-unclear-tint)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--color-ink)]">
                        {item.category}
                      </span>
                      <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-unclear)]">
                        {item.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                      {item.question || item.value}
                    </p>
                    {renderActionRow(item.id, item.category, 'item')}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Requested Scope Changes */}
          {changeRequests.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Requested changes ({changeRequests.length})
              </h3>
              <div className="space-y-3">
                {changeRequests.map((chg) => {
                  const hasEstimate = Boolean(
                    chg.impact.estimatedHours || chg.impact.estimatedCost || chg.impact.timelineAdjustment
                  );
                  return (
                    <div
                      key={chg.id}
                      className="rounded-xl border border-[var(--color-hairline-strong)] bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--color-ink)]">
                          {chg.requestedFeature}
                        </span>
                        <span className="font-[var(--font-mono)] text-[10px] uppercase font-semibold text-[var(--color-accent)]">
                          {chg.classification.replace(/_/g, ' ')} · {chg.decision.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-1 text-xs italic text-[var(--color-ink-muted)]">
                        &ldquo;{chg.sourceQuote}&rdquo;
                      </p>
                      <p className="mt-1.5 text-xs text-[var(--color-ink)]">
                        {hasEstimate
                          ? [
                              chg.impact.estimatedHours && `Effort: ${chg.impact.estimatedHours}`,
                              chg.impact.estimatedCost && `Cost: ${chg.impact.estimatedCost}`,
                              chg.impact.timelineAdjustment && `Timeline: ${chg.impact.timelineAdjustment}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Impact not yet estimated.'}
                      </p>
                      {renderActionRow(chg.id, chg.requestedFeature, 'change')}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* EXPLICIT APPROVAL WORKFLOW */}
          <section className="border-t border-[var(--color-hairline-strong)] pt-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Developer workflow status (not client-verified)
              </h3>
              <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                Updating this status organizes your internal workflow and locks a baseline snapshot. Only a client submitting through their secure review link creates a verified client approval.
              </p>
            </div>

            {confirmLockBaseline && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-[var(--color-unclear-tint)] px-4 py-3 text-xs text-amber-950">
                <span>
                  Lock Version {brief.versions.length} as your internal approved baseline? (This will NOT be recorded as client-token verified approval.)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmLockBaseline(false)}
                    className="rounded px-2.5 py-1 text-xs font-medium hover:bg-amber-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprovalSelect('approved')}
                    className="rounded bg-[var(--color-confirmed)] px-3 py-1 text-xs font-semibold text-white"
                  >
                    Confirm baseline lock
                  </button>
                </div>
              </div>
            )}

            <input
              type="text"
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="Optional internal note (e.g., Ready to share v1 review link)"
              className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-2 text-xs focus:border-[var(--color-accent)] focus:outline-none"
            />

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {APPROVAL_OPTIONS.map((opt) => {
                const active = currentApproval === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={busyId === 'approval'}
                    onClick={() => handleApprovalSelect(opt.value)}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? opt.value === 'approved'
                          ? 'border-[var(--color-confirmed)] bg-[var(--color-confirmed-tint)]'
                          : 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]'
                        : 'border-[var(--color-hairline)] bg-white hover:border-[var(--color-ink)]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--color-ink)]">{opt.label}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--color-ink-muted)] leading-snug">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
