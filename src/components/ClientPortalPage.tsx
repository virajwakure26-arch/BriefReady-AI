import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  GitCompareArrows,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ClientReviewStatus,
  FeedbackComment,
  FeedbackResolution,
} from '../../shared/types.js';
import { BrandMark } from './ui/DesignPrimitives.js';

interface PortalItem {
  id: string;
  categoryKey: string;
  category: string;
  value: string;
  label: 'confirmed' | 'unclear' | 'missing';
  evidenceStatus: 'confirmed' | 'unclear' | 'missing' | 'conflict';
  sourceQuote: string | null;
  quoteVerified: boolean;
  downgradeReason: string | null;
  question: string | null;
  contradiction: {
    quoteA: string;
    quoteB: string;
    explanation: string;
    resolved?: boolean;
  } | null;
}

interface PortalChangeRequest {
  id: string;
  requestedFeature: string;
  sourceQuote: string;
  classification: string;
  relatedApprovedCategory: string | null;
  relatedApprovedValue: string | null;
  relatedApprovedQuote: string | null;
  baselineVersionId: string | null;
  differenceSummary: string | null;
  reason: string;
  decision: string;
  decisionNote: string | null;
  alternativeProposal: string | null;
  proposalStatus: 'draft' | 'awaiting_client_approval' | 'approved_into_baseline' | 'rejected' | 'clarification_pending';
  proposedVersionNumber: number | null;
  acceptedVersionNumber: number | null;
  clarificationQuestion: string | null;
  clarificationResponse: string | null;
  clarificationRespondedAt: string | null;
  clarificationHistory: Array<{
    id: string;
    authorRole: 'developer' | 'client';
    authorName: string;
    text: string;
    createdAt: string;
  }>;
  clientApprovalStatus: string;
  clientDecisionBy: string | null;
  clientDecisionAt: string | null;
  clientDecisionNote: string | null;
  clientVerifiedByToken: boolean;
  impact: {
    newFunctionality: string;
    affectedDeliverables: string[];
    newDeliverables: string[];
    technicalDependencies: string[];
    potentialRisks: string[];
    estimateApprovedByDeveloper: boolean;
    developmentEffort: string | null;
    estimatedHours: string | null;
    estimatedCost: string | null;
    timelineAdjustment: string | null;
  };
  createdAt: string;
}

interface PortalReviewEntry {
  targetId: string;
  targetType: string;
  status: ClientReviewStatus;
  comment: string;
  reason?: string;
  suggestedWording?: string;
  clientName?: string;
  developerResolution?: FeedbackResolution;
  developerResponse?: string;
  developerResolvedAt?: string | null;
  comments?: FeedbackComment[];
  updatedAt: string;
}

interface PortalProject {
  id: string;
  title: string;
  versionNumber: number;
  approvalStatus: string;
  approvedVersionNumber: number | null;
  updatedAt: string;
  linkMeta: {
    label: string;
    clientName: string;
    clientEmail: string;
    expiresAt: string;
    usedForApprovalAt: string | null;
  };
  approvedBaseline: {
    versionNumber: number;
    versionId: string;
    approvedAt: string;
    approvedBy: string | null;
    label: string;
    timeline: string | null;
    budget: string | null;
    confirmedScope: Array<{
      id: string;
      category: string;
      value: string;
      sourceQuote: string | null;
    }>;
    deliverables: string[];
  } | null;
  overview: string;
  timeline: string;
  clientResponsibilities: string;
  definitionOfDone: string;
  originalMessages: Array<{
    id: string;
    role: string;
    label: string;
    text: string;
    createdAt: string;
  }>;
  items: PortalItem[];
  deliverables: Array<{
    id: string;
    name: string;
    description: string;
    completed: boolean;
    isUnresolved: boolean;
  }>;
  openQuestions: Array<{ id: string; category: string; text: string }>;
  changeRequests: PortalChangeRequest[];
  clientReviews: Record<string, PortalReviewEntry>;
  verifiedApprovals: Array<{
    id?: string;
    briefId?: string;
    clientName: string;
    clientEmail: string;
    note: string;
    versionNumber: number;
    versionId?: string;
    reviewTokenPreview?: string;
    unresolvedCountAtApproval?: number;
    approvalStatus?: 'approved';
    approvedAt: string;
    verifiedByToken: true;
  }>;
}

interface DraftFeedback {
  targetId: string;
  targetLabel: string;
  targetType: 'item' | 'deliverable' | 'change';
  status: ClientReviewStatus;
  comment: string;
  reason: string;
  suggestedWording: string;
}

interface ClientPortalPageProps {
  token: string;
}

export function ClientPortalPage({ token }: ClientPortalPageProps) {
  const [project, setProject] = useState<PortalProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);

  const [reviewerName, setReviewerName] = useState('');
  const [reviewerEmail, setReviewerEmail] = useState('');
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [wordingDrafts, setWordingDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, ClientReviewStatus>>({});
  const [openEditorId, setOpenEditorId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submittingBatch, setSubmittingBatch] = useState(false);

  const [changeText, setChangeText] = useState('');
  const [submittingChange, setSubmittingChange] = useState(false);
  const [changeDecisionNotes, setChangeDecisionNotes] = useState<Record<string, string>>({});
  const [clarifyReplies, setClarifyReplies] = useState<Record<string, string>>({});
  const [busyChangeId, setBusyChangeId] = useState<string | null>(null);

  const [approvalNote, setApprovalNote] = useState('');
  const [approvalChecked, setApprovalChecked] = useState(false);
  const [approvalConfirmOpen, setApprovalConfirmOpen] = useState(false);
  const [submittingApproval, setSubmittingApproval] = useState(false);

  const [banner, setBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setBanner(msg);
    setActionError(null);
    setTimeout(() => setBanner((curr) => (curr === msg ? null : curr)), 4500);
  };

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}`);
      const data = (await res.json()) as { project?: PortalProject; error?: string };
      if (!res.ok || !data.project) {
        setError({
          status: res.status,
          message: data.error || 'This review link could not be opened.',
        });
        return;
      }
      setProject(data.project);
      setReviewerName((curr) => curr || data.project!.linkMeta.clientName || '');
      setReviewerEmail((curr) => curr || data.project!.linkMeta.clientEmail || '');
    } catch {
      setError({ status: 0, message: 'Could not reach the project server. Please try again.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  // Drafts queued across items for one-click batch submission
  const pendingDraftEntries = useMemo<DraftFeedback[]>(() => {
    if (!project) return [];
    const targetIds = new Set<string>([
      ...Object.keys(statusDrafts),
      ...Object.keys(commentDrafts),
      ...Object.keys(reasonDrafts),
      ...Object.keys(wordingDrafts),
    ]);
    const list: DraftFeedback[] = [];
    for (const id of targetIds) {
      const existing = project.clientReviews[id];
      const status = statusDrafts[id] ?? existing?.status ?? 'pending';
      const comment = (commentDrafts[id] ?? '').trim();
      const reason = (reasonDrafts[id] ?? '').trim();
      const suggestedWording = (wordingDrafts[id] ?? '').trim();
      if (!comment && !reason && !suggestedWording && !(id in statusDrafts)) continue;

      const item = project.items.find((i) => i.id === id);
      const chg = project.changeRequests.find((c) => c.id === id);
      const targetLabel = item?.category ?? chg?.requestedFeature ?? id;
      const targetType: 'item' | 'change' = chg ? 'change' : 'item';

      list.push({
        targetId: id,
        targetLabel,
        targetType,
        status,
        comment,
        reason,
        suggestedWording,
      });
    }
    return list;
  }, [project, statusDrafts, commentDrafts, reasonDrafts, wordingDrafts]);

  const clearDraftFor = (targetId: string) => {
    setCommentDrafts((p) => {
      const next = { ...p };
      delete next[targetId];
      return next;
    });
    setReasonDrafts((p) => {
      const next = { ...p };
      delete next[targetId];
      return next;
    });
    setWordingDrafts((p) => {
      const next = { ...p };
      delete next[targetId];
      return next;
    });
    setStatusDrafts((p) => {
      const next = { ...p };
      delete next[targetId];
      return next;
    });
  };

  const submitFeedback = async (
    targetId: string,
    targetLabel: string,
    targetType: 'item' | 'deliverable' | 'change',
    status: ClientReviewStatus
  ) => {
    if (!project) return;
    setBusyId(targetId);
    setActionError(null);
    try {
      const comment = (commentDrafts[targetId] ?? '').trim();
      const reason = (reasonDrafts[targetId] ?? '').trim();
      const suggestedWording = (wordingDrafts[targetId] ?? '').trim();
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetId,
          targetLabel,
          targetType,
          status,
          comment,
          reason,
          suggestedWording,
          clientName: reviewerName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { project?: PortalProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not save your response.');
      }
      setProject(data.project);
      clearDraftFor(targetId);
      setOpenEditorId(null);
      showNotice(`Response saved for "${targetLabel}".`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save response.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitBatchFeedback = async () => {
    if (!project || pendingDraftEntries.length === 0) return;
    setSubmittingBatch(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/feedback/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: reviewerName.trim() || undefined,
          entries: pendingDraftEntries,
        }),
      });
      const data = (await res.json()) as {
        project?: PortalProject;
        savedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not submit feedback batch.');
      }
      setProject(data.project);
      setCommentDrafts({});
      setReasonDrafts({});
      setWordingDrafts({});
      setStatusDrafts({});
      setOpenEditorId(null);
      showNotice(`Submitted ${data.savedCount ?? pendingDraftEntries.length} feedback items.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not submit feedback batch.');
    } finally {
      setSubmittingBatch(false);
    }
  };

  const handleSubmitChangeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeText.trim()) return;
    setSubmittingChange(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/change-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: changeText.trim(),
          clientName: reviewerName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { project?: PortalProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not submit change request.');
      }
      setProject(data.project);
      setChangeText('');
      showNotice('Your change request was sent to the developer for review.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send change request.');
    } finally {
      setSubmittingChange(false);
    }
  };

  const handleScopeChangeDecision = async (
    changeId: string,
    featureName: string,
    decision: 'approved' | 'rejected'
  ) => {
    if (!project) return;
    if (reviewerName.trim().length < 2) {
      setActionError('Please enter your name in the overview section above before approving or rejecting a scope change.');
      return;
    }
    setBusyChangeId(changeId);
    setActionError(null);
    try {
      const note = (changeDecisionNotes[changeId] ?? '').trim();
      const res = await fetch(
        `/api/portal/${encodeURIComponent(token)}/scope-changes/${encodeURIComponent(changeId)}/decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            decision,
            clientName: reviewerName.trim(),
            clientEmail: reviewerEmail.trim(),
            note,
          }),
        }
      );
      const data = (await res.json()) as { project?: PortalProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not record your scope change decision.');
      }
      setProject(data.project);
      setChangeDecisionNotes((p) => ({ ...p, [changeId]: '' }));
      showNotice(
        decision === 'approved'
          ? `Approved scope change "${featureName}" — baseline updated.`
          : `Rejected scope change "${featureName}" — original baseline preserved.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save scope change decision.');
    } finally {
      setBusyChangeId(null);
    }
  };

  const handleClarificationReply = async (changeId: string, featureName: string) => {
    if (!project) return;
    const response = (clarifyReplies[changeId] ?? '').trim();
    if (response.length < 3) return;
    setBusyChangeId(changeId);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/portal/${encodeURIComponent(token)}/scope-changes/${encodeURIComponent(changeId)}/clarify`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            response,
            clientName: reviewerName.trim() || undefined,
          }),
        }
      );
      const data = (await res.json()) as { project?: PortalProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not submit clarification answer.');
      }
      setProject(data.project);
      setClarifyReplies((p) => ({ ...p, [changeId]: '' }));
      showNotice(`Clarification reply sent for "${featureName}".`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to send clarification reply.');
    } finally {
      setBusyChangeId(null);
    }
  };

  const handleOpenApprovalConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalChecked || reviewerName.trim().length < 2) return;
    setApprovalConfirmOpen(true);
  };

  const handleConfirmFinalApproval = async () => {
    if (!project || !approvalChecked || reviewerName.trim().length < 2) return;
    setSubmittingApproval(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: reviewerName.trim(),
          clientEmail: reviewerEmail.trim(),
          note: approvalNote.trim(),
          confirmedExplicitly: approvalChecked,
        }),
      });
      const data = (await res.json()) as {
        project?: PortalProject;
        alreadyApproved?: boolean;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not record approval.');
      }
      setProject(data.project);
      setApprovalConfirmOpen(false);
      setApprovalNote('');
      setApprovalChecked(false);
      showNotice(
        data.alreadyApproved
          ? `Version ${project.versionNumber} was already approved with this link — no duplicate created.`
          : `Verified approval recorded for Version ${project.versionNumber}.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to submit approval.');
    } finally {
      setSubmittingApproval(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--color-ivory)] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[var(--color-ink-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--color-accent)]" />
          Loading your project review portal…
        </div>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="min-h-screen bg-[var(--color-ivory)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-8 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-missing-tint)] text-[var(--color-missing)]">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-semibold text-[var(--color-ink)]">
            {error?.status === 410 ? 'Review link unavailable' : 'Link not found'}
          </h1>
          <p className="text-sm text-[var(--color-ink-muted)] leading-relaxed">
            {error?.message ||
              'Please check the link sent by your developer or ask them to generate a new review link.'}
          </p>
        </div>
      </div>
    );
  }

  const confirmedItems = project.items.filter((i) => i.evidenceStatus === 'confirmed');
  const attentionItems = project.items.filter((i) => i.evidenceStatus !== 'confirmed');
  const latestApproval = project.verifiedApprovals[0] ?? null;
  const currentVersionApproved = project.verifiedApprovals.some(
    (a) => a.versionNumber === project.versionNumber
  );
  const expiresLabel = new Date(project.linkMeta.expiresAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const renderFeedbackControls = (
    targetId: string,
    targetLabel: string,
    targetType: 'item' | 'deliverable' | 'change'
  ) => {
    const existing = project.clientReviews[targetId];
    const activeStatus = statusDrafts[targetId] ?? existing?.status;
    const isEditorOpen = openEditorId === targetId;
    const commentDraft = commentDrafts[targetId] ?? '';
    const reasonDraft = reasonDrafts[targetId] ?? existing?.reason ?? '';
    const wordingDraft = wordingDrafts[targetId] ?? existing?.suggestedWording ?? '';
    const disabled = busyId === targetId || submittingBatch;
    const thread = existing?.comments ?? [];

    return (
      <div className="mt-3 space-y-2.5 border-t border-[var(--color-hairline)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => submitFeedback(targetId, targetLabel, targetType, 'confirmed')}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeStatus === 'confirmed'
                ? 'border-[var(--color-confirmed)] bg-[var(--color-confirmed)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-confirmed)]'
            }`}
          >
            <Check className="h-3 w-3" /> Confirm
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setStatusDrafts((p) => ({ ...p, [targetId]: 'clarification_requested' }));
              setOpenEditorId(targetId);
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeStatus === 'clarification_requested'
                ? 'border-[var(--color-unclear)] bg-[var(--color-unclear)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-unclear)]'
            }`}
          >
            <HelpCircle className="h-3 w-3" /> Request clarification
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setStatusDrafts((p) => ({ ...p, [targetId]: 'change_suggested' }));
              setOpenEditorId(targetId);
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeStatus === 'change_suggested'
                ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-accent)]'
            }`}
          >
            <AlertCircle className="h-3 w-3" /> Suggest a change
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => submitFeedback(targetId, targetLabel, targetType, 'rejected')}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeStatus === 'rejected'
                ? 'border-[var(--color-missing)] bg-[var(--color-missing)] text-white'
                : 'border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink)] hover:border-[var(--color-missing)]'
            }`}
          >
            <XCircle className="h-3 w-3" /> Reject
          </button>
          <button
            type="button"
            onClick={() => setOpenEditorId(isEditorOpen ? null : targetId)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[var(--color-accent)] hover:underline whitespace-nowrap"
          >
            <MessageSquare className="h-3 w-3" />
            {isEditorOpen ? 'Close note' : thread.length > 0 ? `Comments (${thread.length})` : 'Add note'}
          </button>
          {existing?.developerResolution && existing.developerResolution !== 'pending' && (
            <span
              className={`font-[var(--font-mono)] text-[10px] font-semibold uppercase ${
                existing.developerResolution === 'accepted'
                  ? 'text-[var(--color-confirmed)]'
                  : existing.developerResolution === 'rejected'
                    ? 'text-[var(--color-missing)]'
                    : 'text-[var(--color-accent)]'
              }`}
            >
              Developer: {existing.developerResolution}
            </span>
          )}
        </div>

        {/* Thread History */}
        {thread.length > 0 && (
          <div className="space-y-1.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory)] p-3 text-xs">
            {thread.map((cmt) => (
              <div
                key={cmt.id}
                className={
                  cmt.authorRole === 'developer'
                    ? 'border-l-2 border-[var(--color-accent)] pl-2.5 text-[var(--color-ink)]'
                    : 'border-l-2 border-[var(--color-hairline-strong)] pl-2.5 text-[var(--color-ink-muted)]'
                }
              >
                <div className="flex items-center gap-1.5 text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
                  <span className="font-semibold text-[var(--color-ink)]">
                    {cmt.authorName} ({cmt.authorRole})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(cmt.createdAt).toLocaleString()}</span>
                </div>
                <p className="mt-0.5 leading-relaxed">{cmt.text}</p>
              </div>
            ))}
          </div>
        )}

        {/* Structured Editor (Reason + Suggested Wording + Comment) */}
        {isEditorOpen && (
          <div className="space-y-2.5 rounded-lg border border-[var(--color-hairline-strong)] bg-white p-3.5 text-xs">
            {(activeStatus === 'change_suggested' || activeStatus === 'rejected') && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--color-ink)]">
                    Why does this need changing?
                  </label>
                  <input
                    type="text"
                    value={reasonDraft}
                    onChange={(e) =>
                      setReasonDrafts((prev) => ({ ...prev, [targetId]: e.target.value }))
                    }
                    placeholder="e.g. We need 6 pages including Gallery"
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--color-ink)]">
                    Suggested revised wording
                  </label>
                  <input
                    type="text"
                    value={wordingDraft}
                    onChange={(e) =>
                      setWordingDrafts((prev) => ({ ...prev, [targetId]: e.target.value }))
                    }
                    placeholder="e.g. Six pages: Home, Menu, Gallery, About, Order, Contact"
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                </div>
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[var(--color-ink)]">
                Comment for the developer
              </label>
              <input
                type="text"
                value={commentDraft}
                onChange={(e) =>
                  setCommentDrafts((prev) => ({ ...prev, [targetId]: e.target.value }))
                }
                placeholder="Write a clear note or question..."
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  clearDraftFor(targetId);
                  setOpenEditorId(null);
                }}
                className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink-subtle)] hover:text-[var(--color-ink)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  submitFeedback(
                    targetId,
                    targetLabel,
                    targetType,
                    activeStatus ?? existing?.status ?? 'pending'
                  )
                }
                className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50"
              >
                {busyId === targetId && <Loader2 className="h-3 w-3 animate-spin" />}
                Send feedback
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[var(--color-ivory)] text-[var(--color-ink)]">
      {/* Minimal Isolated Client Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[920px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <div>
              <div className="text-sm font-semibold text-[var(--color-ink)]">
                BriefReady Client Review
              </div>
              <div className="text-[11px] text-[var(--color-ink-subtle)]">
                {project.linkMeta.label} · Version {project.versionNumber}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Expires {expiresLabel}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[920px] space-y-8 px-4 py-8 pb-28 sm:px-6">
        {banner && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 bg-[var(--color-confirmed-tint)] px-4 py-2.5 text-xs font-medium text-emerald-950"
          >
            {banner}
          </div>
        )}
        {actionError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 bg-[var(--color-missing-tint)] px-4 py-2.5 text-xs font-medium text-rose-950"
          >
            {actionError}
          </div>
        )}

        {/* Project Overview */}
        <section className="rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-hairline)] pb-4">
            <div className="space-y-1">
              <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                Project Brief · Version {project.versionNumber}
              </div>
              <h1 className="text-3xl font-semibold text-[var(--color-ink)]">{project.title}</h1>
            </div>
            {latestApproval ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-[var(--color-confirmed-tint)] px-3 py-1.5 text-xs font-semibold text-[var(--color-confirmed)]">
                <ShieldCheck className="h-4 w-4" />
                Approved v{latestApproval.versionNumber} by {latestApproval.clientName}
              </div>
            ) : (
              <span className="font-[var(--font-mono)] text-[11px] font-semibold uppercase text-[var(--color-unclear)]">
                Pending client approval
              </span>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[var(--color-ink-muted)]">
            {project.overview ||
              'Please review each requirement below. Every Confirmed point links back to an exact quote from your messages. Nothing is guessed or silently assumed.'}
          </p>

          <div className="grid gap-3 pt-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor="portal-client-name"
                className="block text-[11px] font-semibold text-[var(--color-ink)]"
              >
                Your name (attached to your feedback)
              </label>
              <input
                id="portal-client-name"
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="e.g. Priya Sharma"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="portal-client-email"
                className="block text-[11px] font-semibold text-[var(--color-ink)]"
              >
                Your email (optional)
              </label>
              <input
                id="portal-client-email"
                type="email"
                value={reviewerEmail}
                onChange={(e) => setReviewerEmail(e.target.value)}
                placeholder="priya@example.com"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
            </div>
          </div>

          {project.approvedBaseline && (
            <div className="mt-2 rounded-xl border border-emerald-300 bg-[var(--color-confirmed-tint)] p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-confirmed)]">
                  <Lock className="h-3.5 w-3.5" />
                  Immutable Approved Baseline · {project.approvedBaseline.versionId}
                </div>
                <span className="text-[11px] text-emerald-950">
                  {project.approvedBaseline.approvedBy ? `Approved by ${project.approvedBaseline.approvedBy} · ` : ''}
                  {new Date(project.approvedBaseline.approvedAt).toLocaleDateString()}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 text-[11px] text-emerald-950">
                <div>
                  <span className="font-semibold">Confirmed items:</span>{' '}
                  {project.approvedBaseline.confirmedScope.length}
                </div>
                <div>
                  <span className="font-semibold">Timeline:</span>{' '}
                  {project.approvedBaseline.timeline || 'Not specified'}
                </div>
                <div>
                  <span className="font-semibold">Budget:</span>{' '}
                  {project.approvedBaseline.budget || 'Not specified'}
                </div>
              </div>
              {project.versionNumber !== project.approvedBaseline.versionNumber && (
                <div className="border-t border-emerald-200 pt-2 text-[11px] font-medium text-emerald-950">
                  Note: You are viewing Version {project.versionNumber}. The locked baseline above remains at Version {project.approvedBaseline.versionNumber} until a new version is explicitly approved below.
                </div>
              )}
            </div>
          )}
        </section>

        {/* Verified Requirements */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
            Confirmed requirements ({confirmedItems.length})
          </h2>
          {confirmedItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 text-sm text-[var(--color-ink-subtle)]">
              No requirements have been verified with exact quotes yet.
            </p>
          ) : (
            <div className="space-y-3">
              {confirmedItems.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                      {item.category}
                    </h3>
                    <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-confirmed)]">
                      Confirmed · Exact quote verified
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[var(--color-ink)]">{item.value}</p>
                  {item.sourceQuote && (
                    <blockquote className="mt-2 rounded-md border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3 py-2 text-xs italic text-emerald-950">
                      &ldquo;{item.sourceQuote}&rdquo;
                    </blockquote>
                  )}
                  {renderFeedbackControls(item.id, item.category, 'item')}
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Items Needing Clarification / Missing / Conflicts */}
        {attentionItems.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Items needing your confirmation ({attentionItems.length})
            </h2>
            <div className="space-y-3">
              {attentionItems.map((item) => {
                const isConflict = item.evidenceStatus === 'conflict';
                return (
                  <article
                    key={item.id}
                    className={`rounded-xl border p-5 ${
                      isConflict
                        ? 'border-rose-300 bg-[var(--color-missing-tint)]'
                        : item.evidenceStatus === 'missing'
                          ? 'border-dashed border-rose-300 bg-[var(--color-ivory-bright)]'
                          : 'border-dashed border-amber-300 bg-[var(--color-unclear-tint)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                        {item.category}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 font-[var(--font-mono)] text-[10px] font-semibold uppercase ${
                          isConflict || item.evidenceStatus === 'missing'
                            ? 'text-[var(--color-missing)]'
                            : 'text-[var(--color-unclear)]'
                        }`}
                      >
                        {isConflict && <GitCompareArrows className="h-3 w-3" />}
                        {item.evidenceStatus}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-[var(--color-ink)]">{item.value}</p>
                    {item.contradiction && !item.contradiction.resolved && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2 text-xs">
                        <div className="rounded bg-white p-2 border border-rose-200">
                          <span className="font-semibold text-[var(--color-missing)]">Quote A:</span>{' '}
                          &ldquo;{item.contradiction.quoteA}&rdquo;
                        </div>
                        <div className="rounded bg-white p-2 border border-rose-200">
                          <span className="font-semibold text-[var(--color-missing)]">Quote B:</span>{' '}
                          &ldquo;{item.contradiction.quoteB}&rdquo;
                        </div>
                      </div>
                    )}
                    {item.question && (
                      <p className="mt-2 text-xs font-medium text-[var(--color-ink-muted)]">
                        Question: {item.question}
                      </p>
                    )}
                    {item.downgradeReason && (
                      <p className="mt-1 text-[11px] text-[var(--color-ink-subtle)]">
                        Why this isn&apos;t Confirmed yet: {item.downgradeReason}
                      </p>
                    )}
                    {renderFeedbackControls(item.id, item.category, 'item')}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Deliverables & Responsibilities */}
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 space-y-2.5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Deliverables
            </h2>
            <ul className="space-y-2 text-xs">
              {project.deliverables
                .filter((d) => !d.isUnresolved)
                .map((del) => (
                  <li key={del.id} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-confirmed)]" />
                    <div>
                      <div className="font-semibold text-[var(--color-ink)]">{del.name}</div>
                      <div className="text-[var(--color-ink-muted)]">{del.description}</div>
                    </div>
                  </li>
                ))}
              {project.deliverables.filter((d) => !d.isUnresolved).length === 0 && (
                <li className="text-[var(--color-ink-subtle)]">
                  Deliverables will finalize once requirements are confirmed.
                </li>
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 space-y-3 text-xs">
            <div>
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Timeline
              </div>
              <p className="mt-1 text-[var(--color-ink)]">{project.timeline || 'To be confirmed'}</p>
            </div>
            <div className="border-t border-[var(--color-hairline)] pt-3">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Client responsibilities
              </div>
              <p className="mt-1 text-[var(--color-ink)]">
                {project.clientResponsibilities || 'To be confirmed'}
              </p>
            </div>
          </div>
        </section>

        {/* Scope Changes & Proposals Requiring Review */}
        {project.changeRequests.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Scope changes &amp; proposals ({project.changeRequests.length})
            </h2>
            <div className="space-y-4">
              {project.changeRequests.map((chg) => {
                const showEstimate = chg.impact.estimateApprovedByDeveloper;
                const hasApprovedNumbers =
                  showEstimate &&
                  Boolean(
                    chg.impact.developmentEffort ||
                      chg.impact.estimatedHours ||
                      chg.impact.estimatedCost ||
                      chg.impact.timelineAdjustment
                  );
                const needsClientApprovalDecision =
                  (chg.proposalStatus === 'awaiting_client_approval' ||
                    chg.decision === 'accepted' ||
                    chg.decision === 'alternative_proposed') &&
                  chg.clientApprovalStatus !== 'approved' &&
                  chg.clientApprovalStatus !== 'rejected';
                const showClarificationBox =
                  chg.decision === 'clarification_requested' ||
                  Boolean(chg.clarificationQuestion) ||
                  chg.clarificationHistory.length > 0;

                return (
                  <article
                    key={chg.id}
                    className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 text-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-2.5">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                          {chg.requestedFeature}
                        </h3>
                        <p className="mt-0.5 text-[11px] text-[var(--color-ink-muted)]">
                          {chg.reason}
                        </p>
                      </div>
                      <span className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-accent)]">
                        {chg.classification.replace(/_/g, ' ')} · {chg.proposalStatus.replace(/_/g, ' ')}
                      </span>
                    </div>

                    {/* Original Scope vs Proposed Scope */}
                    <div className="grid gap-2.5 sm:grid-cols-2 rounded-lg border border-[var(--color-hairline)] bg-white p-3">
                      <div>
                        <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-confirmed)]">
                          Original approved scope ({chg.baselineVersionId ?? 'Baseline'})
                        </div>
                        <p className="mt-0.5 text-[var(--color-ink-muted)]">
                          {chg.relatedApprovedQuote
                            ? `${chg.relatedApprovedCategory ?? 'Baseline'}: "${chg.relatedApprovedQuote}"`
                            : 'Not included in the original approved baseline.'}
                        </p>
                      </div>
                      <div>
                        <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-accent)]">
                          Proposed scope {chg.proposedVersionNumber ? `(v${chg.proposedVersionNumber})` : ''}
                        </div>
                        <p className="mt-0.5 italic text-[var(--color-ink)]">&ldquo;{chg.sourceQuote}&rdquo;</p>
                        {chg.alternativeProposal && (
                          <p className="mt-1 text-[11px] text-[var(--color-ink)]">
                            <span className="font-semibold">Developer alternative:</span> {chg.alternativeProposal}
                          </p>
                        )}
                      </div>
                    </div>

                    {chg.differenceSummary && (
                      <p className="text-[11px] text-[var(--color-ink-muted)]">
                        <span className="font-semibold text-[var(--color-ink)]">Scope difference:</span>{' '}
                        {chg.differenceSummary}
                      </p>
                    )}

                    {/* Affected & New Deliverables */}
                    {(chg.impact.affectedDeliverables.length > 0 || chg.impact.newDeliverables.length > 0) && (
                      <div className="grid gap-2 sm:grid-cols-2 text-[11px]">
                        <div>
                          <span className="font-semibold text-[var(--color-ink)]">Affected deliverables:</span>{' '}
                          <span className="text-[var(--color-ink-muted)]">
                            {chg.impact.affectedDeliverables.length
                              ? chg.impact.affectedDeliverables.join(', ')
                              : 'None'}
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-[var(--color-ink)]">New deliverables:</span>{' '}
                          <span className="text-[var(--color-ink-muted)]">
                            {chg.impact.newDeliverables.length
                              ? chg.impact.newDeliverables.join(', ')
                              : 'None'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Estimated Time & Cost — Shown ONLY when explicitly approved by developer */}
                    <div className="rounded-lg border border-[var(--color-hairline)] bg-white px-3 py-2 text-[11px]">
                      <span className="font-semibold text-[var(--color-ink)]">Developer-approved estimate:</span>{' '}
                      {hasApprovedNumbers ? (
                        <span className="font-medium text-[var(--color-accent)] tabular-nums">
                          {[
                            chg.impact.developmentEffort && `Effort: ${chg.impact.developmentEffort}`,
                            chg.impact.estimatedHours && `Hours: ${chg.impact.estimatedHours}`,
                            chg.impact.estimatedCost && `Additional cost: ${chg.impact.estimatedCost}`,
                            chg.impact.timelineAdjustment && `Time impact: ${chg.impact.timelineAdjustment}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : (
                        <span className="text-[var(--color-ink-subtle)]">
                          Estimate pending developer confirmation.
                        </span>
                      )}
                    </div>

                    {/* Client Verified Decision Record or Approve / Reject Controls */}
                    {chg.clientVerifiedByToken && chg.clientDecisionBy ? (
                      <div
                        className={`rounded-lg border px-3 py-2.5 text-xs ${
                          chg.clientApprovalStatus === 'approved'
                            ? 'border-emerald-300 bg-[var(--color-confirmed-tint)] text-emerald-950'
                            : 'border-rose-300 bg-[var(--color-missing-tint)] text-rose-950'
                        }`}
                      >
                        <strong>{chg.clientDecisionBy}</strong>{' '}
                        {chg.clientApprovalStatus === 'approved' ? 'approved' : 'rejected'} this scope change on{' '}
                        {chg.clientDecisionAt ? new Date(chg.clientDecisionAt).toLocaleString() : 'record'}
                        {chg.acceptedVersionNumber ? ` · Baseline updated to v${chg.acceptedVersionNumber}` : ' · Original baseline preserved'}
                        {chg.clientDecisionNote ? ` — "${chg.clientDecisionNote}"` : ''}
                      </div>
                    ) : needsClientApprovalDecision ? (
                      <div className="space-y-2 rounded-lg border border-[var(--color-accent)]/40 bg-white p-3.5">
                        <div className="font-semibold text-[var(--color-ink)]">
                          Client decision required before modifying the approved baseline
                        </div>
                        <input
                          type="text"
                          value={changeDecisionNotes[chg.id] ?? ''}
                          onChange={(e) =>
                            setChangeDecisionNotes((p) => ({ ...p, [chg.id]: e.target.value }))
                          }
                          placeholder="Optional note or reason for your decision..."
                          className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyChangeId === chg.id}
                            onClick={() => handleScopeChangeDecision(chg.id, chg.requestedFeature, 'approved')}
                            className="inline-flex items-center gap-1 rounded-md bg-[var(--color-confirmed)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve scope change
                          </button>
                          <button
                            type="button"
                            disabled={busyChangeId === chg.id}
                            onClick={() => handleScopeChangeDecision(chg.id, chg.requestedFeature, 'rejected')}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[var(--color-missing)] hover:bg-[var(--color-missing-tint)] disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject &amp; keep original scope
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {/* Clarification Loop */}
                    {showClarificationBox && (
                      <div className="space-y-2 rounded-lg border border-amber-300 bg-[var(--color-unclear-tint)] p-3.5">
                        {chg.clarificationQuestion && (
                          <div>
                            <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-unclear)]">
                              Developer Clarification Question
                            </div>
                            <p className="mt-0.5 font-medium text-[var(--color-ink)]">
                              {chg.clarificationQuestion}
                            </p>
                          </div>
                        )}
                        {chg.clarificationHistory.length > 0 && (
                          <div className="space-y-1 border-t border-amber-200 pt-2">
                            {chg.clarificationHistory.map((h) => (
                              <div key={h.id} className="text-[11px] text-[var(--color-ink-muted)]">
                                <span className="font-semibold text-[var(--color-ink)]">
                                  {h.authorName} ({h.authorRole}):
                                </span>{' '}
                                {h.text}
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            value={clarifyReplies[chg.id] ?? ''}
                            onChange={(e) =>
                              setClarifyReplies((p) => ({ ...p, [chg.id]: e.target.value }))
                            }
                            placeholder="Write your clarification reply for the developer..."
                            className="flex-1 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyChangeId === chg.id || (clarifyReplies[chg.id] ?? '').trim().length < 3}
                            onClick={() => handleClarificationReply(chg.id, chg.requestedFeature)}
                            className="inline-flex items-center justify-center gap-1 rounded-md bg-[var(--color-ink)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50 whitespace-nowrap"
                          >
                            <Send className="h-3 w-3" />
                            Send reply
                          </button>
                        </div>
                      </div>
                    )}

                    {renderFeedbackControls(chg.id, chg.requestedFeature, 'change')}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Submit a New Change Request */}
        <section className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 space-y-3">
          <h2 className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
            Need to request a change?
          </h2>
          <p className="text-xs text-[var(--color-ink-muted)]">
            Describe any addition or revision below. Your message will be compared against the agreed brief and sent to the developer.
          </p>
          <form onSubmit={handleSubmitChangeRequest} className="space-y-3">
            <textarea
              rows={3}
              value={changeText}
              onChange={(e) => setChangeText(e.target.value)}
              placeholder="Example: Can we also add a booking form and Instagram feed?"
              className="w-full resize-y rounded-lg border border-[var(--color-hairline-strong)] bg-white px-3.5 py-2.5 text-sm focus:border-[var(--color-accent)] focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingChange || changeText.trim().length < 5}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-ink)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50"
              >
                {submittingChange ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Submit change request
              </button>
            </div>
          </form>
        </section>

        {/* Explicit Token-Verified Final Approval */}
        <section className="rounded-2xl border-2 border-[var(--color-confirmed)] bg-[var(--color-ivory-bright)] p-6 sm:p-8 space-y-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-6 w-6 text-[var(--color-confirmed)] shrink-0" />
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Final Project Brief Approval
              </h2>
              <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                Submitting records a verified, timestamped approval linked to your private review token for Version {project.versionNumber}. Unresolved items are never silently approved.
              </p>
            </div>
          </div>

          {project.verifiedApprovals.length > 0 && (
            <div className="space-y-2 rounded-lg border border-emerald-200 bg-[var(--color-confirmed-tint)] p-4 text-xs">
              <div className="font-semibold text-[var(--color-confirmed)]">
                Recorded verified approvals ({project.verifiedApprovals.length})
              </div>
              {project.verifiedApprovals.map((apr, idx) => (
                <div key={`${apr.approvedAt}-${idx}`} className="text-emerald-950">
                  <strong>{apr.clientName}</strong>
                  {apr.clientEmail ? ` (${apr.clientEmail})` : ''} approved Version {apr.versionNumber} on{' '}
                  {new Date(apr.approvedAt).toLocaleString()}
                  {apr.unresolvedCountAtApproval ? ` · ${apr.unresolvedCountAtApproval} unresolved noted` : ''}
                  {apr.note ? ` — "${apr.note}"` : ''}
                </div>
              ))}
            </div>
          )}

          {currentVersionApproved ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-3 text-xs font-medium text-[var(--color-confirmed)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Version {project.versionNumber} has already been approved. If the developer publishes a new version, you can approve that version using a review link.
            </div>
          ) : (
            <form onSubmit={handleOpenApprovalConfirm} className="space-y-3">
              {attentionItems.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-[var(--color-unclear-tint)] px-3.5 py-2.5 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-unclear)]" />
                  <span>
                    <strong>{attentionItems.length}</strong> unresolved{' '}
                    {attentionItems.length === 1 ? 'requirement remains' : 'requirements remain'}{' '}
                    unclear, missing, or conflicting. Approving Version {project.versionNumber} will{' '}
                    <strong>not</strong> silently convert them into Confirmed scope.
                  </span>
                </div>
              )}
              <input
                type="text"
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder="Optional approval note (e.g., Looks good, ready to start Phase 1)"
                className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3.5 py-2 text-xs focus:border-[var(--color-confirmed)] focus:outline-none"
              />
              <label className="flex items-start gap-2.5 text-xs text-[var(--color-ink)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={approvalChecked}
                  onChange={(e) => setApprovalChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[var(--color-confirmed)]"
                />
                <span>
                  I have reviewed Version {project.versionNumber} of <strong>{project.title}</strong> and explicitly confirm this scope as our agreed baseline.
                </span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[var(--color-ink-subtle)]">
                  {reviewerName.trim().length < 2
                    ? 'Enter your name in the overview section above to approve.'
                    : `Approving as ${reviewerName.trim()}`}
                </span>
                <button
                  type="submit"
                  disabled={submittingApproval || !approvalChecked || reviewerName.trim().length < 2}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-confirmed)] px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Approve Version {project.versionNumber}
                </button>
              </div>
            </form>
          )}
        </section>
      </main>

      {/* Sticky Batch Feedback Submit Bar */}
      {pendingDraftEntries.length > 0 && (
        <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2">
          <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-[var(--color-navy)] px-4 py-2.5 text-xs text-white shadow-xl whitespace-nowrap">
            <span>
              {pendingDraftEntries.length} drafted{' '}
              {pendingDraftEntries.length === 1 ? 'note' : 'notes'} ready
            </span>
            <button
              type="button"
              disabled={submittingBatch}
              onClick={handleSubmitBatchFeedback}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
            >
              {submittingBatch ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Submit all drafted feedback
            </button>
          </div>
        </div>
      )}

      {/* Explicit Final Approval Confirmation Modal */}
      {approvalConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-approval-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-confirmed)]">
                  Final Confirmation
                </div>
                <h2
                  id="confirm-approval-title"
                  className="mt-1 text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]"
                >
                  Confirm brief approval?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setApprovalConfirmOpen(false)}
                aria-label="Close confirmation dialog"
                className="rounded-md p-1 text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[var(--color-hairline)] bg-white p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Project</span>
                <span className="font-semibold text-[var(--color-ink)] text-right">{project.title}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Version</span>
                <span className="font-[var(--font-mono)] font-semibold text-[var(--color-ink)]">
                  v{project.versionNumber}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Approving as</span>
                <span className="font-semibold text-[var(--color-ink)]">{reviewerName.trim()}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Unresolved requirements</span>
                <span
                  className={`font-[var(--font-mono)] font-semibold ${
                    attentionItems.length > 0 ? 'text-[var(--color-unclear)]' : 'text-[var(--color-confirmed)]'
                  }`}
                >
                  {attentionItems.length}
                </span>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
              {attentionItems.length > 0
                ? `The ${attentionItems.length} unresolved item(s) will remain marked Unclear/Missing and will NOT be silently approved.`
                : 'All listed requirements have verified quotes. Your approval will be recorded as a locked baseline snapshot.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setApprovalConfirmOpen(false)}
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingApproval}
                onClick={handleConfirmFinalApproval}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-confirmed)] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {submittingApproval ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                Confirm &amp; Approve v{project.versionNumber}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
