import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  FileText,
  GitCompareArrows,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquarePlus,
  Printer,
  Quote,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BriefRecord,
  ChangeDecision,
  ClientApprovalStatus,
  ScopeChangeRequest,
  ScopeClassification,
} from '../../shared/types.js';
import { detectSensitiveData, formatRelativeTime } from '../utils/safety.js';

const DEMO_BAKERY_CHANGE_MESSAGE =
  'Can we also add online ordering, payment integration, customer accounts, and delivery tracking?';

const DEMO_CONFLICT_MESSAGE =
  'Actually, let us make it a single-page website instead, and keep the menu page and contact page updated.';

interface ScopeGuardViewProps {
  brief: BriefRecord;
  isAnalyzing: boolean;
  error: string | null;
  onAnalyzeChange: (text: string, mode: 'gemini' | 'rule-based') => Promise<boolean>;
  onUpdateChange: (changeId: string, patch: Record<string, unknown>) => Promise<void>;
  onClearError: () => void;
  onOpenClientView: () => void;
  onOpenTimeline: () => void;
  onNotify: (msg: string) => void;
}

type ScopeFilter =
  | 'all'
  | ScopeClassification
  | 'awaiting_client'
  | 'rejected';

const CLASS_META: Record<
  ScopeClassification,
  {
    label: string;
    shortLabel: string;
    textClass: string;
    borderClass: string;
    bgClass: string;
  }
> = {
  in_scope: {
    label: 'In Scope',
    shortLabel: 'Inside boundary',
    textClass: 'text-[var(--color-confirmed)]',
    borderClass: 'border-emerald-300',
    bgClass: 'bg-[var(--color-confirmed-tint)]',
  },
  out_of_scope: {
    label: 'Out of Scope',
    shortLabel: 'Beyond boundary',
    textClass: 'text-[var(--color-missing)]',
    borderClass: 'border-rose-300',
    bgClass: 'bg-[var(--color-missing-tint)]',
  },
  needs_clarification: {
    label: 'Unclear',
    shortLabel: 'Boundary unclear',
    textClass: 'text-[var(--color-unclear)]',
    borderClass: 'border-dashed border-amber-400',
    bgClass: 'bg-[var(--color-unclear-tint)]',
  },
  possible_conflict: {
    label: 'Conflict',
    shortLabel: 'Contradicts baseline',
    textClass: 'text-[var(--color-missing)]',
    borderClass: 'border-rose-400',
    bgClass: 'bg-[var(--color-missing-tint)]',
  },
};

const DECISION_LABEL: Record<ChangeDecision, string> = {
  pending: 'Pending review',
  accepted: 'Accepted by developer',
  rejected: 'Rejected',
  clarification_requested: 'Clarification requested',
  alternative_proposed: 'Alternative proposed',
};

const PROPOSAL_LABEL: Record<NonNullable<ScopeChangeRequest['proposalStatus']>, string> = {
  draft: 'Draft review',
  awaiting_client_approval: 'Awaiting client approval',
  approved_into_baseline: 'Committed to approved baseline',
  rejected: 'Rejected · baseline unchanged',
  clarification_pending: 'Awaiting client clarification',
};

function isImpactEstimated(change: ScopeChangeRequest): boolean {
  return Boolean(
    change.impact.developmentEffort ||
      change.impact.estimatedHours ||
      change.impact.estimatedCost ||
      change.impact.timelineAdjustment
  );
}

function buildChangeDocumentMarkdown(brief: BriefRecord, change: ScopeChangeRequest): string {
  const baselineVersion =
    change.baselineVersionId ??
    (brief.approvedVersionNumber ? `v${brief.approvedVersionNumber}` : `v${brief.versions.length}`);

  const listOrNone = (arr?: string[], fallback = 'To be confirmed') =>
    arr && arr.length ? arr.map((d) => `- ${d}`) : [`- ${fallback}`];

  return [
    `# Change Request: ${change.requestedFeature}`,
    `Project: ${brief.title}`,
    `Approved Baseline: ${baselineVersion}`,
    `Classification: ${CLASS_META[change.classification].label}`,
    `Developer Decision: ${DECISION_LABEL[change.decision]}`,
    `Client Approval: ${change.clientApprovalStatus.replace('_', ' ')}`,
    ...(change.proposedVersionNumber ? [`Proposed Scope Version: v${change.proposedVersionNumber}`] : []),
    ...(change.acceptedVersionNumber ? [`Committed Baseline Version: v${change.acceptedVersionNumber}`] : []),
    '',
    '## Original Approved Requirement vs. Requested Change',
    ...(change.relatedApprovedQuote
      ? [`- Original (${change.relatedApprovedCategory ?? 'Baseline'}): "${change.relatedApprovedQuote}"`]
      : ['- Original: Not covered in approved baseline']),
    `- New client quote: "${change.sourceQuote}"`,
    ...(change.differenceSummary ? [`- Difference: ${change.differenceSummary}`] : []),
    '',
    '## Classification Explanation',
    change.reason,
    '',
    '## 9-Point Scope Impact Analysis',
    `- Development effort: ${change.impact.developmentEffort || 'Estimate required'}`,
    `- Estimated time impact: ${change.impact.timelineAdjustment || change.impact.estimatedHours || 'Estimate required'}`,
    `- Estimated cost impact: ${change.impact.estimatedCost || 'Estimate required'}`,
    `- New functionality: ${change.impact.newFunctionality || change.requestedFeature}`,
    '',
    '### Existing Deliverables Affected',
    ...listOrNone(change.impact.affectedDeliverables, 'None identified yet'),
    '',
    '### New Deliverables Required',
    ...listOrNone(change.impact.newDeliverables, 'None specified'),
    '',
    '### Technical Dependencies',
    ...listOrNone(change.impact.technicalDependencies),
    '',
    '### Potential Risks',
    ...listOrNone(change.impact.potentialRisks),
    '',
    '### Testing Impact',
    ...listOrNone(change.impact.testingImplications),
    '',
    '### UI/UX Impact',
    ...listOrNone(change.impact.designImplications),
    '',
    '### Backend Impact',
    ...listOrNone(change.impact.backendImpact),
    '',
    '### Database Impact',
    ...listOrNone(change.impact.databaseImpact),
    '',
    '### Client Responsibilities',
    ...listOrNone(change.impact.clientResponsibilities),
    ...(change.impact.notes ? ['', '## Developer Notes', change.impact.notes] : []),
    '',
    '## Required Approvals',
    change.impact.requiredApprovals || 'Explicit client confirmation before baseline update.',
    ...(change.decisionNote ? ['', '## Decision Rationale', change.decisionNote] : []),
    ...(change.alternativeProposal ? ['', '## Proposed Alternative', change.alternativeProposal] : []),
  ].join('\n');
}

export function ScopeGuardView({
  brief,
  isAnalyzing,
  error,
  onAnalyzeChange,
  onUpdateChange,
  onClearError,
  onOpenClientView,
  onOpenTimeline,
  onNotify,
}: ScopeGuardViewProps) {
  const [requestText, setRequestText] = useState('');
  const [filter, setFilter] = useState<ScopeFilter>('all');
  const [selectedChangeId, setSelectedChangeId] = useState<string | null>(
    brief.changeRequests?.[0]?.id ?? null
  );
  const [docModalChange, setDocModalChange] = useState<ScopeChangeRequest | null>(null);
  const [copiedDoc, setCopiedDoc] = useState(false);

  // Editable developer impact & workflow drafts
  const [effortDraft, setEffortDraft] = useState('');
  const [hoursDraft, setHoursDraft] = useState('');
  const [costDraft, setCostDraft] = useState('');
  const [timelineDraft, setTimelineDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [approvalsDraft, setApprovalsDraft] = useState('');
  const [estimateApprovedDraft, setEstimateApprovedDraft] = useState(false);
  const [altDraft, setAltDraft] = useState('');
  const [decisionNoteDraft, setDecisionNoteDraft] = useState('');
  const [clarificationDraft, setClarificationDraft] = useState('');
  const [rejectionError, setRejectionError] = useState<string | null>(null);
  const [showAltBox, setShowAltBox] = useState(false);
  const [showClarifyBox, setShowClarifyBox] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmAcceptId, setConfirmAcceptId] = useState<string | null>(null);

  const activeSnapshot = useMemo(() => {
    const history = brief.approvedHistory ?? [];
    if (history.length === 0) return null;
    if (brief.approvedVersionNumber) {
      return history.find((s) => s.versionNumber === brief.approvedVersionNumber) ?? history[history.length - 1];
    }
    return history[history.length - 1];
  }, [brief.approvedHistory, brief.approvedVersionNumber]);

  const approvedItems = useMemo(() => {
    const source = activeSnapshot ? activeSnapshot.items : brief.items;
    return source.filter((i) => i.label === 'confirmed');
  }, [activeSnapshot, brief.items]);

  const approvedDeliverables = useMemo(() => {
    const source = activeSnapshot ? activeSnapshot.deliverables : brief.deliverables ?? [];
    return source.filter((d) => !d.isUnresolved);
  }, [activeSnapshot, brief.deliverables]);

  const changeRequests = brief.changeRequests ?? [];
  const inScope = changeRequests.filter((c) => c.classification === 'in_scope');
  const outOfScope = changeRequests.filter((c) => c.classification === 'out_of_scope');
  const unclearChanges = changeRequests.filter((c) => c.classification === 'needs_clarification');
  const conflictChanges = changeRequests.filter((c) => c.classification === 'possible_conflict');
  const awaitingClientCount = changeRequests.filter(
    (c) =>
      c.proposalStatus === 'awaiting_client_approval' ||
      (c.decision === 'accepted' && c.clientApprovalStatus === 'pending')
  ).length;
  const rejectedCount = changeRequests.filter(
    (c) => c.decision === 'rejected' || c.clientApprovalStatus === 'rejected'
  ).length;

  const filteredRequests = useMemo(() => {
    if (filter === 'all') return changeRequests;
    if (filter === 'awaiting_client') {
      return changeRequests.filter(
        (c) =>
          c.proposalStatus === 'awaiting_client_approval' ||
          (c.decision === 'accepted' && c.clientApprovalStatus === 'pending')
      );
    }
    if (filter === 'rejected') {
      return changeRequests.filter(
        (c) => c.decision === 'rejected' || c.clientApprovalStatus === 'rejected'
      );
    }
    return changeRequests.filter((c) => c.classification === filter);
  }, [changeRequests, filter]);

  const filteredInScope = filteredRequests.filter((c) => c.classification === 'in_scope');
  const filteredConflicts = filteredRequests.filter((c) => c.classification === 'possible_conflict');
  const filteredOutOfScope = filteredRequests.filter((c) => c.classification === 'out_of_scope');
  const filteredUnclear = filteredRequests.filter((c) => c.classification === 'needs_clarification');

  const selectedChange =
    filteredRequests.find((c) => c.id === selectedChangeId) ??
    changeRequests.find((c) => c.id === selectedChangeId) ??
    filteredRequests[0] ??
    changeRequests[0] ??
    null;

  const sensitiveHits = useMemo(() => detectSensitiveData(requestText), [requestText]);

  const syncDraftsForChange = (change: ScopeChangeRequest) => {
    setEffortDraft(change.impact.developmentEffort ?? '');
    setHoursDraft(change.impact.estimatedHours ?? '');
    setCostDraft(change.impact.estimatedCost ?? '');
    setTimelineDraft(change.impact.timelineAdjustment ?? '');
    setNotesDraft(change.impact.notes ?? '');
    setApprovalsDraft(change.impact.requiredApprovals ?? '');
    setEstimateApprovedDraft(Boolean(change.impact.estimateApprovedByDeveloper));
    setAltDraft(change.alternativeProposal ?? '');
    setDecisionNoteDraft(change.decisionNote ?? '');
    setClarificationDraft(
      change.clarificationQuestion ??
        `Can you clarify the exact scope for "${change.requestedFeature}" so we can finalize the estimate?`
    );
    setRejectionError(null);
  };

  const selectChange = (change: ScopeChangeRequest) => {
    setSelectedChangeId(change.id);
    syncDraftsForChange(change);
    setShowAltBox(false);
    setShowClarifyBox(false);
    setConfirmAcceptId(null);
  };

  const activeChange = selectedChange;

  useEffect(() => {
    if (!activeChange) return;
    syncDraftsForChange(activeChange);
  }, [
    activeChange?.id,
    activeChange?.decidedAt,
    activeChange?.clarificationRespondedAt,
    activeChange?.clarificationQuestion,
    activeChange?.impact.reviewedAt,
  ]);

  const handleAnalyze = async (mode: 'gemini' | 'rule-based') => {
    if (!requestText.trim()) return;
    const ok = await onAnalyzeChange(requestText.trim(), mode);
    if (ok) {
      setRequestText('');
    }
  };

  const handleSaveEstimate = async (change: ScopeChangeRequest) => {
    setSavingId(change.id);
    try {
      await onUpdateChange(change.id, {
        impact: {
          developmentEffort: effortDraft,
          estimatedHours: hoursDraft,
          estimatedCost: costDraft,
          timelineAdjustment: timelineDraft,
          notes: notesDraft,
          requiredApprovals: approvalsDraft,
          reviewedByUser: true,
          estimateApprovedByDeveloper: estimateApprovedDraft,
        },
      });
      onNotify(
        estimateApprovedDraft
          ? 'Impact estimate saved and approved to share with client.'
          : 'Draft impact estimate saved (kept private from client until approved).'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleDecision = async (
    change: ScopeChangeRequest,
    decision: ChangeDecision,
    extra: Record<string, unknown> = {}
  ) => {
    if (decision === 'rejected' && !decisionNoteDraft.trim()) {
      setRejectionError('Enter a brief rejection reason so the preserved baseline documents why this change was declined.');
      return;
    }
    setRejectionError(null);
    setSavingId(change.id);
    try {
      await onUpdateChange(change.id, {
        decision,
        decisionNote: decisionNoteDraft.trim() || undefined,
        ...extra,
      });
      if (decision === 'accepted') {
        if (change.clientApprovalStatus === 'approved') {
          onNotify(`Committed "${change.requestedFeature}" into a new approved baseline snapshot.`);
        } else {
          onNotify(`Proposed "${change.requestedFeature}" as a draft version awaiting client approval.`);
        }
      } else if (decision === 'rejected') {
        onNotify(`Rejected "${change.requestedFeature}" — original approved baseline remains untouched.`);
      } else if (decision === 'clarification_requested') {
        onNotify('Clarification question saved and queued for Client Portal.');
        setShowClarifyBox(false);
      } else if (decision === 'alternative_proposed') {
        onNotify('Alternative proposal saved for client review.');
        setShowAltBox(false);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handlePromoteBaseline = async (change: ScopeChangeRequest) => {
    setSavingId(change.id);
    try {
      await onUpdateChange(change.id, { promoteBaseline: true });
      onNotify(`Baseline updated with "${change.requestedFeature}". Prior snapshot preserved.`);
    } finally {
      setSavingId(null);
    }
  };

  const handleClientApprovalChange = async (
    change: ScopeChangeRequest,
    status: ClientApprovalStatus
  ) => {
    setSavingId(change.id);
    try {
      await onUpdateChange(change.id, { clientApprovalStatus: status });
      onNotify(`Client approval updated to ${status.replace('_', ' ')}.`);
    } finally {
      setSavingId(null);
    }
  };

  const handleCopyDocument = async (change: ScopeChangeRequest) => {
    try {
      await navigator.clipboard.writeText(buildChangeDocumentMarkdown(brief, change));
      setCopiedDoc(true);
      onNotify('Change Request document copied as Markdown.');
      setTimeout(() => setCopiedDoc(false), 1800);
    } catch {
      onNotify('Could not copy automatically. Select the document text manually.');
    }
  };

  const baselineLabel = activeSnapshot
    ? `Baseline ${activeSnapshot.versionId ?? `v${activeSnapshot.versionNumber}`}`
    : brief.approvedVersionNumber
      ? `Approved v${brief.approvedVersionNumber}`
      : brief.approvalStatus === 'approved'
        ? `Approved v${brief.versions.length}`
        : `Draft v${brief.versions.length} (not yet locked)`;

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-[var(--color-ivory)] xl:grid xl:grid-cols-[1fr_minmax(380px,36%)]">
      {/* LEFT / MAIN: Scope Guard Dashboard + Boundary Canvas + Composer */}
      <div className="canvas-grid-surface flex-1 overflow-y-auto p-4 pb-28 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-[960px] space-y-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--color-hairline-strong)] pb-4">
            <div>
              <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                Scope Guard · Scope Change Intelligence
              </div>
              <h2 className="mt-1 text-2xl font-semibold text-[var(--color-ink)] sm:text-3xl">
                Protect approved baseline
              </h2>
              <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                Compare new client messages against the immutable approved baseline, quantify multi-layer impact, and route changes for client sign-off.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenTimeline}
                className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] hover:bg-white whitespace-nowrap shrink-0"
              >
                Scope Timeline
              </button>
              <button
                type="button"
                onClick={onOpenClientView}
                className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-semibold text-[var(--color-accent)] hover:bg-white whitespace-nowrap shrink-0"
              >
                Client Portal &amp; Links
              </button>
            </div>
          </div>

          {/* Scope Guard Dashboard Summary Strip */}
          <section
            aria-label="Scope Guard metrics"
            className="grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-y-0 sm:divide-x divide-[var(--color-hairline)] rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)]"
          >
            <div className="px-4 py-3">
              <div className="text-[11px] text-[var(--color-ink-subtle)]">Approved baseline</div>
              <div className="mt-0.5 text-sm font-semibold text-[var(--color-ink)] font-[var(--font-mono)] tabular-nums">
                {activeSnapshot ? `${activeSnapshot.versionId ?? `v${activeSnapshot.versionNumber}`}` : baselineLabel}
              </div>
              <div className="text-[11px] text-[var(--color-ink-muted)] truncate">
                {activeSnapshot?.approvedBy ? `Locked by ${activeSnapshot.approvedBy}` : `${approvedItems.length} confirmed reqs`}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-[var(--color-ink-subtle)]">Requests analyzed</div>
              <div className="mt-0.5 text-sm font-semibold text-[var(--color-ink)] font-[var(--font-mono)] tabular-nums">
                {changeRequests.length} total
              </div>
              <div className="text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                {inScope.length} in scope · {outOfScope.length} out of scope
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-[var(--color-ink-subtle)]">Unclear &amp; conflicts</div>
              <div className="mt-0.5 text-sm font-semibold text-[var(--color-missing)] font-[var(--font-mono)] tabular-nums">
                {unclearChanges.length + conflictChanges.length} flagged
              </div>
              <div className="text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                {unclearChanges.length} unclear · {conflictChanges.length} conflict
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-[var(--color-ink-subtle)]">Decision status</div>
              <div className="mt-0.5 text-sm font-semibold text-[var(--color-accent)] font-[var(--font-mono)] tabular-nums">
                {awaitingClientCount} awaiting client
              </div>
              <div className="text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                {rejectedCount} rejected
              </div>
            </div>
          </section>

          {/* Incoming Client Change Request Composer */}
          <section className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="scope-change-input"
                className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)]"
              >
                <MessageSquarePlus className="h-4 w-4 text-[var(--color-accent)]" />
                Paste a new client request or proposed change
              </label>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setRequestText(DEMO_BAKERY_CHANGE_MESSAGE);
                    onClearError();
                  }}
                  className="font-semibold text-[var(--color-accent)] hover:underline whitespace-nowrap"
                >
                  Load bakery change request
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRequestText(DEMO_CONFLICT_MESSAGE);
                    onClearError();
                  }}
                  className="font-medium text-[var(--color-missing)] hover:underline whitespace-nowrap"
                >
                  Load conflict example
                </button>
              </div>
            </div>

            <textarea
              id="scope-change-input"
              rows={3}
              value={requestText}
              onChange={(e) => {
                setRequestText(e.target.value);
                if (error) onClearError();
              }}
              placeholder='Example: "Can we also add online ordering, payment integration, customer accounts, and delivery tracking?"'
              className="w-full resize-y rounded-lg border border-[var(--color-hairline)] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:outline-none"
            />

            {sensitiveHits.length > 0 && (
              <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-[var(--color-unclear-tint)] px-3 py-2 text-xs text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-unclear)]" />
                <span>Possible sensitive details ({sensitiveHits.map((h) => h.label).join(', ')}). Remove secrets before submitting.</span>
              </div>
            )}

            {error && (
              <div className="flex flex-col gap-2 rounded-md border border-rose-300 bg-[var(--color-missing-tint)] px-3 py-2.5 text-xs text-rose-950 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-missing)]" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleAnalyze('rule-based')}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)] px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                >
                  <Cpu className="h-3 w-3" /> Use rule-based check
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[var(--color-ink-subtle)]">
                Prices, effort, and dates are never invented — enter them only after reviewing impact.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isAnalyzing || !requestText.trim()}
                  onClick={() => handleAnalyze('rule-based')}
                  className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory)] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Rule-based check
                </button>
                <button
                  type="button"
                  disabled={isAnalyzing || !requestText.trim()}
                  onClick={() => handleAnalyze('gemini')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Checking boundary…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Analyze Against Baseline
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Filter Bar for Classified Change Requests */}
          {changeRequests.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-1.5">
              {(
                [
                  { id: 'all', label: `All (${changeRequests.length})` },
                  { id: 'out_of_scope', label: `Out of Scope (${outOfScope.length})` },
                  { id: 'possible_conflict', label: `Conflicts (${conflictChanges.length})` },
                  { id: 'needs_clarification', label: `Unclear (${unclearChanges.length})` },
                  { id: 'in_scope', label: `In Scope (${inScope.length})` },
                  { id: 'awaiting_client', label: `Awaiting Client (${awaitingClientCount})` },
                  { id: 'rejected', label: `Rejected (${rejectedCount})` },
                ] as Array<{ id: ScopeFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {/* TWO-COLUMN: Immutable Approved Baseline Snapshot + Incoming Changes */}
          <section className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-[1.02fr_1fr]">
              {/* CENTRAL IMMUTABLE APPROVED BASELINE */}
              <div className="rounded-xl border-2 border-[var(--color-ink)] bg-[var(--color-ivory-bright)] p-5 shadow-[0_8px_28px_rgba(20,21,23,0.06)] space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-[var(--color-hairline)] pb-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-confirmed)]">
                      <Lock className="h-3.5 w-3.5" />
                      Immutable Approved Baseline
                    </div>
                    <h3 className="mt-0.5 text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                      {baselineLabel}
                    </h3>
                    {activeSnapshot && (
                      <div className="mt-0.5 text-[11px] text-[var(--color-ink-muted)]">
                        Approved by {activeSnapshot.approvedBy ?? 'Project Sign-off'} ·{' '}
                        {formatRelativeTime(activeSnapshot.approvedAt)}
                      </div>
                    )}
                  </div>
                  <span className="font-[var(--font-mono)] text-[11px] font-semibold text-[var(--color-ink-muted)] tabular-nums">
                    {approvedItems.length} locked
                  </span>
                </div>

                {/* Confirmed Timeline & Budget (only when explicitly confirmed) */}
                {activeSnapshot && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--color-hairline)] bg-white p-2.5 text-[11px]">
                    <div>
                      <div className="text-[var(--color-ink-subtle)]">Approved timeline</div>
                      <div className="font-medium text-[var(--color-ink)]">
                        {activeSnapshot.timeline || 'Not specified'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--color-ink-subtle)]">Approved budget</div>
                      <div className="font-medium text-[var(--color-ink)]">
                        {activeSnapshot.budget || 'Not specified'}
                      </div>
                    </div>
                  </div>
                )}

                {approvedItems.length === 0 ? (
                  <p className="rounded-md border border-dashed border-amber-300 bg-[var(--color-unclear-tint)] p-3 text-xs text-amber-950">
                    No confirmed baseline requirements yet. Verify client quotes or record client approval before enforcing scope boundaries.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {approvedItems.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-lg border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--color-ink)]">{item.category}</span>
                          <span className="font-[var(--font-mono)] text-[10px] text-[var(--color-confirmed)]">
                            Approved
                          </span>
                        </div>
                        <p className="mt-0.5 text-[var(--color-ink-muted)]">{item.value}</p>
                        {item.sourceQuote && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-emerald-900">
                            <Quote className="h-2.5 w-2.5 shrink-0" />
                            <span>&ldquo;{item.sourceQuote}&rdquo;</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {approvedDeliverables.length > 0 && (
                  <div className="border-t border-[var(--color-hairline)] pt-3 space-y-1.5 text-xs">
                    <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
                      Baseline deliverables ({approvedDeliverables.length})
                    </div>
                    <ul className="space-y-1 text-[11px] text-[var(--color-ink-muted)]">
                      {approvedDeliverables.map((del) => (
                        <li key={del.id} className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--color-confirmed)]" />
                          <span>{del.name}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* IN-SCOPE REQUESTS CONNECTED INSIDE BOUNDARY */}
                {filteredInScope.length > 0 && (
                  <div className="border-t border-emerald-200 pt-3 space-y-2">
                    <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-confirmed)]">
                      Linked inside boundary ({filteredInScope.length})
                    </div>
                    {filteredInScope.map((change) => (
                      <button
                        key={change.id}
                        type="button"
                        onClick={() => selectChange(change)}
                        className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          activeChange?.id === change.id
                            ? 'border-[var(--color-accent)] bg-white ring-1 ring-[var(--color-accent)]'
                            : 'border-emerald-300 bg-white hover:border-emerald-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--color-ink)]">
                            {change.requestedFeature}
                          </span>
                          <span className="font-[var(--font-mono)] text-[10px] font-semibold text-[var(--color-confirmed)]">
                            IN SCOPE
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--color-ink-muted)] truncate">
                          &ldquo;{change.sourceQuote}&rdquo;
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* BEYOND / SUSPENDED / CONFLICTING REQUESTS */}
              <div className="space-y-4">
                {changeRequests.length === 0 ? (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)]/70 p-6 text-center">
                    <ShieldCheck className="h-7 w-7 text-[var(--color-ink-subtle)]" aria-hidden="true" />
                    <p className="mt-3 text-sm font-semibold text-[var(--color-ink)]">
                      Approved baseline is protected
                    </p>
                    <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--color-ink-muted)]">
                      Paste a new client message above — or load the bakery change example — to classify requests, assess 9-point technical impact, and require explicit client approval before changing scope.
                    </p>
                  </div>
                ) : filteredRequests.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 text-center text-xs text-[var(--color-ink-muted)]">
                    No change requests match the selected filter.
                  </div>
                ) : (
                  <>
                    {/* POSSIBLE CONFLICTS */}
                    {filteredConflicts.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-missing)]">
                          <GitCompareArrows className="h-3.5 w-3.5" />
                          Conflict with Baseline ({filteredConflicts.length})
                        </div>
                        {filteredConflicts.map((change) => (
                          <button
                            key={change.id}
                            type="button"
                            onClick={() => selectChange(change)}
                            className={`w-full rounded-xl border bg-[var(--color-ivory-bright)] p-3.5 text-left transition-all ${
                              activeChange?.id === change.id
                                ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)] shadow-sm'
                                : 'border-rose-400 hover:border-rose-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[var(--color-ink)]">
                                {change.requestedFeature}
                              </span>
                              <span className="font-[var(--font-mono)] text-[10px] font-semibold text-[var(--color-missing)]">
                                CONFLICT
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[var(--color-ink-muted)] line-clamp-2">
                              {change.reason}
                            </p>
                            <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--color-ink-subtle)]">
                              <span>{change.proposalStatus ? PROPOSAL_LABEL[change.proposalStatus] : DECISION_LABEL[change.decision]}</span>
                              <span>
                                {isImpactEstimated(change)
                                  ? [change.impact.developmentEffort, change.impact.estimatedHours, change.impact.estimatedCost]
                                      .filter(Boolean)
                                      .join(' · ')
                                  : 'Estimate required'}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* OUT OF SCOPE */}
                    {filteredOutOfScope.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-missing)]">
                          <XCircle className="h-3.5 w-3.5" />
                          Out of Scope ({filteredOutOfScope.length})
                        </div>
                        {filteredOutOfScope.map((change) => (
                          <button
                            key={change.id}
                            type="button"
                            onClick={() => selectChange(change)}
                            className={`w-full rounded-xl border bg-[var(--color-ivory-bright)] p-3.5 text-left transition-all ${
                              activeChange?.id === change.id
                                ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)] shadow-sm'
                                : 'border-rose-300 hover:border-rose-500'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[var(--color-ink)]">
                                {change.requestedFeature}
                              </span>
                              <span className="font-[var(--font-mono)] text-[10px] font-semibold text-[var(--color-missing)]">
                                OUT OF SCOPE
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                              &ldquo;{change.sourceQuote}&rdquo;
                            </p>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-hairline)] pt-2 text-[11px]">
                              <span className="font-medium text-[var(--color-ink-subtle)]">
                                {change.proposalStatus ? PROPOSAL_LABEL[change.proposalStatus] : DECISION_LABEL[change.decision]}
                              </span>
                              <span
                                className={`font-medium tabular-nums ${
                                  isImpactEstimated(change)
                                    ? 'text-[var(--color-accent)]'
                                    : 'text-[var(--color-unclear)]'
                                }`}
                              >
                                {isImpactEstimated(change)
                                  ? [
                                      change.impact.developmentEffort,
                                      change.impact.estimatedHours,
                                      change.impact.estimatedCost,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ') || change.impact.timelineAdjustment
                                  : 'Estimate required'}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* UNCLEAR */}
                    {filteredUnclear.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-unclear)]">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Unclear — Clarification Needed ({filteredUnclear.length})
                        </div>
                        {filteredUnclear.map((change) => (
                          <button
                            key={change.id}
                            type="button"
                            onClick={() => selectChange(change)}
                            className={`w-full rounded-xl border border-dashed bg-[var(--color-unclear-tint)] p-3.5 text-left transition-all ${
                              activeChange?.id === change.id
                                ? 'border-[var(--color-accent)] border-solid ring-1 ring-[var(--color-accent)]'
                                : 'border-amber-400 hover:border-amber-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[var(--color-ink)]">
                                {change.requestedFeature}
                              </span>
                              <span className="font-[var(--font-mono)] text-[10px] font-semibold text-[var(--color-unclear)]">
                                UNCLEAR
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[var(--color-ink-muted)] line-clamp-2">
                              {change.reason}
                            </p>
                            {change.clarificationResponse && (
                              <div className="mt-1.5 text-[11px] font-medium text-[var(--color-confirmed)]">
                                Client replied to clarification
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* RIGHT PANEL: 9-Point Scope Impact Analysis & Decision Inspector */}
      <aside className="border-t xl:border-t-0 xl:border-l border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] overflow-y-auto p-5 pb-28 sm:p-6">
        {!activeChange ? (
          <div className="space-y-3 py-8 text-center">
            <ClipboardCheck className="mx-auto h-6 w-6 text-[var(--color-ink-subtle)]" />
            <p className="text-sm font-semibold text-[var(--color-ink)]">
              Scope Change Inspector
            </p>
            <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
              Select any incoming change request to compare original vs. proposed scope, review 9-point technical impact, enter developer estimates, or approve/reject/clarify.
            </p>
          </div>
        ) : (
          <div key={activeChange.id} className="space-y-5">
            {/* Selected Change Header + Comparison */}
            <div className="space-y-2.5 border-b border-[var(--color-hairline)] pb-4">
              <div className="flex items-start justify-between gap-2">
                <span
                  className={`font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider ${
                    CLASS_META[activeChange.classification].textClass
                  }`}
                >
                  {CLASS_META[activeChange.classification].label} · {activeChange.confidence} confidence
                </span>
                <span className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                  {formatRelativeTime(activeChange.createdAt)}
                </span>
              </div>
              <h3 className="text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                {activeChange.requestedFeature}
              </h3>

              {/* Side-by-Side Original Baseline vs New Request */}
              <div className="space-y-2 rounded-lg border border-[var(--color-hairline)] bg-white p-3 text-xs">
                <div className="border-b border-[var(--color-hairline)] pb-2">
                  <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-confirmed)]">
                    Original Approved Requirement ({activeChange.baselineVersionId ?? baselineLabel})
                  </div>
                  {activeChange.relatedApprovedQuote ? (
                    <p className="mt-0.5 text-[var(--color-ink)]">
                      <span className="font-semibold">{activeChange.relatedApprovedCategory ?? 'Baseline'}:</span>{' '}
                      &ldquo;{activeChange.relatedApprovedQuote}&rdquo;
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[var(--color-ink-subtle)]">
                      Not covered in the approved baseline.
                    </p>
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between text-[10px] font-[var(--font-mono)] text-[var(--color-ink-subtle)]">
                    <span>NEW CLIENT REQUEST</span>
                    <span className={activeChange.quoteVerified ? 'text-[var(--color-confirmed)]' : 'text-[var(--color-unclear)]'}>
                      {activeChange.quoteVerified ? 'Verbatim match' : 'Unverified quote'}
                    </span>
                  </div>
                  <p className="mt-0.5 italic text-[var(--color-ink)]">&ldquo;{activeChange.sourceQuote}&rdquo;</p>
                </div>
                {activeChange.differenceSummary && (
                  <div className="border-t border-[var(--color-hairline)] pt-2 text-[11px] text-[var(--color-ink-muted)]">
                    <span className="font-semibold text-[var(--color-ink)]">Difference:</span>{' '}
                    {activeChange.differenceSummary}
                  </div>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
                {activeChange.reason}
              </p>

              {activeChange.uncertaintyNote && (
                <p className="rounded-md border border-amber-200 bg-[var(--color-unclear-tint)] px-3 py-2 text-[11px] text-amber-950">
                  {activeChange.uncertaintyNote}
                </p>
              )}

              <div className="text-[11px] text-[var(--color-ink-muted)]">
                <span className="font-semibold text-[var(--color-ink)]">Suggested action:</span>{' '}
                {activeChange.suggestedAction}
              </div>
            </div>

            {/* 9-DIMENSION SCOPE IMPACT ANALYSIS */}
            <div className="space-y-3 border-b border-[var(--color-hairline)] pb-5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink)] font-[var(--font-mono)]">
                  Scope Impact Analysis
                </h4>
                <button
                  type="button"
                  onClick={() => setDocModalChange(activeChange)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-accent)] hover:underline whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Change Request doc
                </button>
              </div>

              {/* Explicit Estimate Status Banner */}
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-[var(--color-hairline)] bg-white p-2.5 text-[11px]">
                <div>
                  <div className="text-[var(--color-ink-subtle)]">Dev effort</div>
                  <div className={`font-semibold ${activeChange.impact.developmentEffort ? 'text-[var(--color-ink)]' : 'text-[var(--color-unclear)]'}`}>
                    {activeChange.impact.developmentEffort || 'Estimate required'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--color-ink-subtle)]">Time impact</div>
                  <div className={`font-semibold tabular-nums ${activeChange.impact.timelineAdjustment || activeChange.impact.estimatedHours ? 'text-[var(--color-ink)]' : 'text-[var(--color-unclear)]'}`}>
                    {activeChange.impact.timelineAdjustment || activeChange.impact.estimatedHours || 'Estimate required'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--color-ink-subtle)]">Cost impact</div>
                  <div className={`font-semibold tabular-nums ${activeChange.impact.estimatedCost ? 'text-[var(--color-ink)]' : 'text-[var(--color-unclear)]'}`}>
                    {activeChange.impact.estimatedCost || 'Estimate required'}
                  </div>
                </div>
              </div>

              <dl className="space-y-2 text-xs">
                <div>
                  <dt className="font-semibold text-[var(--color-ink)]">New functionality</dt>
                  <dd className="text-[var(--color-ink-muted)]">{activeChange.impact.newFunctionality}</dd>
                </div>
                {activeChange.impact.affectedDeliverables.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Affected deliverables</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.affectedDeliverables.join(', ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.newDeliverables.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">New deliverables required</dt>
                    <dd>
                      <ul className="mt-0.5 list-disc pl-4 text-[var(--color-ink-muted)] space-y-0.5">
                        {activeChange.impact.newDeliverables.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                )}
                {activeChange.impact.technicalDependencies.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Technical dependencies</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.technicalDependencies.join('; ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.potentialRisks && activeChange.impact.potentialRisks.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Potential risks</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.potentialRisks.join('; ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.testingImplications.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Testing impact</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.testingImplications.join('; ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.designImplications.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">UI/UX impact</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.designImplications.join('; ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.backendImpact && activeChange.impact.backendImpact.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Backend impact</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.backendImpact.join('; ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.databaseImpact && activeChange.impact.databaseImpact.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Database impact</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.databaseImpact.join('; ')}
                    </dd>
                  </div>
                )}
                {activeChange.impact.clientResponsibilities.length > 0 && (
                  <div>
                    <dt className="font-semibold text-[var(--color-ink)]">Client responsibilities</dt>
                    <dd className="text-[var(--color-ink-muted)]">
                      {activeChange.impact.clientResponsibilities.join('; ')}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Editable Developer Estimate Form */}
              <div className="rounded-lg border border-[var(--color-hairline)] bg-white p-3.5 space-y-2.5">
                <div className="text-[11px] font-semibold text-[var(--color-ink)]">
                  Developer impact estimate (never invented)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-[var(--color-ink-subtle)]">Development effort</label>
                    <input
                      type="text"
                      value={effortDraft}
                      onChange={(e) => setEffortDraft(e.target.value)}
                      placeholder="e.g. Medium-High (3 tasks)"
                      className="mt-0.5 w-full rounded border border-[var(--color-hairline)] px-2 py-1 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--color-ink-subtle)]">Hours estimate</label>
                    <input
                      type="text"
                      value={hoursDraft}
                      onChange={(e) => setHoursDraft(e.target.value)}
                      placeholder="e.g. 24 hrs"
                      className="mt-0.5 w-full rounded border border-[var(--color-hairline)] px-2 py-1 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--color-ink-subtle)]">Additional cost</label>
                    <input
                      type="text"
                      value={costDraft}
                      onChange={(e) => setCostDraft(e.target.value)}
                      placeholder="e.g. +$1,200"
                      className="mt-0.5 w-full rounded border border-[var(--color-hairline)] px-2 py-1 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--color-ink-subtle)]">Time impact</label>
                    <input
                      type="text"
                      value={timelineDraft}
                      onChange={(e) => setTimelineDraft(e.target.value)}
                      placeholder="e.g. +2 weeks"
                      className="mt-0.5 w-full rounded border border-[var(--color-hairline)] px-2 py-1 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--color-ink-subtle)]">Assumptions &amp; notes</label>
                  <textarea
                    rows={2}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Assumptions, exclusions, or phased delivery notes..."
                    className="mt-0.5 w-full resize-none rounded border border-[var(--color-hairline)] px-2 py-1 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--color-ink-subtle)]">Required approvals</label>
                  <input
                    type="text"
                    value={approvalsDraft}
                    onChange={(e) => setApprovalsDraft(e.target.value)}
                    placeholder="e.g. Explicit Client Portal approval required"
                    className="mt-0.5 w-full rounded border border-[var(--color-hairline)] px-2 py-1 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                </div>
                <label className="flex items-start gap-2 pt-0.5 text-[11px] text-[var(--color-ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={estimateApprovedDraft}
                    onChange={(e) => setEstimateApprovedDraft(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-[var(--color-confirmed)]"
                  />
                  <span>
                    Approve estimate to share with client (cost and time stay hidden in Client Portal until checked)
                  </span>
                </label>
                <button
                  type="button"
                  disabled={savingId === activeChange.id}
                  onClick={() => handleSaveEstimate(activeChange)}
                  className="w-full rounded-md bg-[var(--color-ink)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50"
                >
                  {savingId === activeChange.id ? 'Saving…' : 'Save Impact Estimate'}
                </button>
              </div>
            </div>

            {/* SCOPE CHANGE DECISION PANEL */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink)] font-[var(--font-mono)]">
                  Scope Change Decision
                </h4>
                <span className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                  {activeChange.proposalStatus
                    ? PROPOSAL_LABEL[activeChange.proposalStatus]
                    : DECISION_LABEL[activeChange.decision]}
                </span>
              </div>

              {activeChange.proposedVersionNumber && (
                <div className="rounded-md border border-[var(--color-hairline)] bg-white px-3 py-2 text-[11px] text-[var(--color-ink-muted)]">
                  {activeChange.proposalStatus === 'approved_into_baseline'
                    ? `Committed to Approved Baseline v${activeChange.acceptedVersionNumber}. Prior snapshot preserved.`
                    : `Proposed Scope Version v${activeChange.proposedVersionNumber} created. Approved baseline remains v${brief.approvedVersionNumber ?? activeSnapshot?.versionNumber ?? 1} until client approves.`}
                </div>
              )}

              {/* Decision / Rejection Reason Field */}
              <div>
                <label
                  htmlFor="scope-decision-note"
                  className="block text-[11px] font-semibold text-[var(--color-ink)]"
                >
                  Decision note / rejection reason <span className="font-normal text-[var(--color-ink-subtle)]">(required to reject)</span>
                </label>
                <textarea
                  id="scope-decision-note"
                  rows={2}
                  value={decisionNoteDraft}
                  onChange={(e) => {
                    setDecisionNoteDraft(e.target.value);
                    if (rejectionError) setRejectionError(null);
                  }}
                  placeholder="Explain why you accepted, rejected, or deferred this change..."
                  className="mt-1 w-full resize-none rounded-md border border-[var(--color-hairline)] bg-white px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                />
                {rejectionError && (
                  <p className="mt-1 text-[11px] font-medium text-[var(--color-missing)]">
                    {rejectionError}
                  </p>
                )}
              </div>

              {confirmAcceptId === activeChange.id && (
                <div className="rounded-lg border border-emerald-300 bg-[var(--color-confirmed-tint)] p-3 text-xs space-y-2">
                  <p className="font-medium text-emerald-950">
                    {activeChange.clientApprovalStatus === 'approved'
                      ? `Commit "${activeChange.requestedFeature}" into a new immutable approved baseline version? Prior baseline snapshots remain preserved.`
                      : `Create a proposed scope version for "${activeChange.requestedFeature}" and send it for client approval? The current approved baseline stays locked until the client approves.`}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmAcceptId(null)}
                      className="rounded px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:bg-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmAcceptId(null);
                        handleDecision(activeChange, 'accepted');
                      }}
                      className="rounded bg-[var(--color-confirmed)] px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      {activeChange.clientApprovalStatus === 'approved'
                        ? 'Confirm & commit baseline'
                        : 'Create proposed version'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={savingId === activeChange.id || activeChange.decision === 'accepted'}
                  onClick={() => setConfirmAcceptId(activeChange.id)}
                  className="inline-flex items-center justify-center gap-1 rounded-md bg-[var(--color-confirmed)] px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  Accept Change
                </button>
                <button
                  type="button"
                  disabled={savingId === activeChange.id || activeChange.decision === 'rejected'}
                  onClick={() => handleDecision(activeChange, 'rejected')}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-[var(--color-missing)] hover:bg-[var(--color-missing-tint)] disabled:opacity-50 whitespace-nowrap"
                >
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                  Reject Change
                </button>
                <button
                  type="button"
                  disabled={savingId === activeChange.id}
                  onClick={() => {
                    setShowClarifyBox((v) => !v);
                    setShowAltBox(false);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-amber-300 bg-[var(--color-unclear-tint)] px-2.5 py-2 text-[11px] font-semibold text-[var(--color-unclear)] hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                  Request Clarification
                </button>
                <button
                  type="button"
                  disabled={savingId === activeChange.id}
                  onClick={() => {
                    setShowAltBox((v) => !v);
                    setShowClarifyBox(false);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-2 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory)] disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  Propose Alternative
                </button>
              </div>

              {activeChange.decision === 'accepted' &&
                activeChange.proposalStatus === 'awaiting_client_approval' &&
                activeChange.clientApprovalStatus === 'approved' && (
                  <button
                    type="button"
                    disabled={savingId === activeChange.id}
                    onClick={() => handlePromoteBaseline(activeChange)}
                    className="w-full rounded-md bg-[var(--color-confirmed)] px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Commit Client-Approved Change to Baseline
                  </button>
                )}

              {/* Clarification Composer & History */}
              {showClarifyBox && (
                <div className="space-y-2 rounded-md border border-amber-300 bg-white p-3">
                  <label className="block text-[11px] font-semibold text-[var(--color-ink)]">
                    Clarification question for client
                  </label>
                  <textarea
                    rows={2}
                    value={clarificationDraft}
                    onChange={(e) => setClarificationDraft(e.target.value)}
                    placeholder="Ask a specific question so the client can clarify scope..."
                    className="w-full resize-none rounded border border-[var(--color-hairline)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowClarifyBox(false)}
                      className="rounded px-2.5 py-1 text-[11px] text-[var(--color-ink-muted)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!clarificationDraft.trim() || savingId === activeChange.id}
                      onClick={() =>
                        handleDecision(activeChange, 'clarification_requested', {
                          clarificationQuestion: clarificationDraft.trim(),
                        })
                      }
                      className="rounded-md bg-[var(--color-unclear)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Send clarification question
                    </button>
                  </div>
                </div>
              )}

              {(activeChange.clarificationHistory?.length || activeChange.clarificationResponse) && (
                <div className="space-y-1.5 rounded-md border border-[var(--color-hairline)] bg-white p-3 text-xs">
                  <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
                    Clarification History
                  </div>
                  {(activeChange.clarificationHistory ?? []).map((entry) => (
                    <div key={entry.id} className="border-t border-[var(--color-hairline)] pt-1.5 first:border-t-0 first:pt-0">
                      <span className="font-semibold text-[var(--color-ink)]">
                        {entry.authorName} ({entry.authorRole}):
                      </span>{' '}
                      <span className="text-[var(--color-ink-muted)]">{entry.text}</span>
                    </div>
                  ))}
                  {!activeChange.clarificationHistory?.length && activeChange.clarificationResponse && (
                    <div className="text-[var(--color-confirmed)]">
                      Client response: {activeChange.clarificationResponse}
                    </div>
                  )}
                </div>
              )}

              {showAltBox && (
                <div className="space-y-2 rounded-md border border-[var(--color-hairline)] bg-white p-3">
                  <textarea
                    rows={2}
                    value={altDraft}
                    onChange={(e) => setAltDraft(e.target.value)}
                    placeholder="Propose a lighter Phase 1 alternative (e.g. WhatsApp order button now, full cart in Phase 2)..."
                    className="w-full resize-none rounded border border-[var(--color-hairline)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleDecision(activeChange, 'alternative_proposed', {
                        alternativeProposal: altDraft,
                      })
                    }
                    className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Save alternative
                  </button>
                </div>
              )}

              {activeChange.alternativeProposal && !showAltBox && (
                <div className="rounded-md border border-[var(--color-hairline)] bg-white p-2.5 text-xs">
                  <span className="font-semibold text-[var(--color-ink)]">Proposed alternative:</span>{' '}
                  <span className="text-[var(--color-ink-muted)]">{activeChange.alternativeProposal}</span>
                </div>
              )}

              {/* Explicit Client Decision Status & Token Audit */}
              <div className="pt-2 border-t border-[var(--color-hairline)] space-y-1.5">
                {activeChange.clientVerifiedByToken && activeChange.clientDecisionBy && (
                  <div className="rounded-md border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3 py-2 text-[11px] text-emerald-950">
                    <span className="font-semibold">{activeChange.clientDecisionBy}</span> ({activeChange.clientApprovalStatus})
                    {activeChange.clientDecisionAt && ` · ${formatRelativeTime(activeChange.clientDecisionAt)}`}
                    {activeChange.clientDecisionNote && ` — "${activeChange.clientDecisionNote}"`}
                  </div>
                )}
                <label
                  htmlFor="client-approval-select"
                  className="block text-[11px] font-semibold text-[var(--color-ink)]"
                >
                  Client approval status
                </label>
                <select
                  id="client-approval-select"
                  value={activeChange.clientApprovalStatus}
                  onChange={(e) =>
                    handleClientApprovalChange(activeChange, e.target.value as ClientApprovalStatus)
                  }
                  className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:outline-none"
                >
                  <option value="pending">Pending client review</option>
                  <option value="approved">Approved by client (commits baseline if accepted)</option>
                  <option value="needs_discussion">Needs discussion</option>
                  <option value="rejected">Rejected by client</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Printable / Copyable Change Request Document Modal */}
      {docModalChange && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4"
          onClick={() => setDocModalChange(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86vh] w-full max-w-[680px] flex-col rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-6 py-4 no-print">
              <div>
                <h2 className="text-lg font-semibold text-[var(--color-ink)]">
                  Change Request Document
                </h2>
                <p className="text-xs text-[var(--color-ink-subtle)]">
                  Ready to copy or print for explicit client sign-off.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyDocument(docModalChange)}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {copiedDoc ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedDoc ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setDocModalChange(null)}
                  aria-label="Close document"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto bg-white p-6 print-only-full">
              <pre className="whitespace-pre-wrap font-[var(--font-sans)] text-[13px] leading-relaxed text-[var(--color-ink)]">
                {buildChangeDocumentMarkdown(brief, docModalChange)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
