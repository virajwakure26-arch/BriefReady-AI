import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  LayoutGrid,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  Printer,
  Quote,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ApprovalStatus,
  BriefRecord,
  ClientReviewStatus,
  DeliverableItem,
  EditableBriefSections,
  FeedbackResolution,
  UpdateItemRequest,
} from '../../shared/types.js';
import {
  computeClarityScore,
  deriveDeliverablesFromBrief,
  getSuggestedClientWording,
  whyQuestionMatters,
} from '../utils/clarity.js';
import {
  detectSensitiveData,
  formatClientQuestionsMessage,
} from '../utils/safety.js';
import { ClarityCanvasView } from './ClarityCanvasView.js';
import { ClientAlignmentView } from './ClientAlignmentView.js';
import { EvidenceLensView } from './EvidenceLensView.js';
import { GuidedDemoBar } from './GuidedDemoBar.js';
import { PrintableBriefModal } from './PrintableBriefModal.js';
import { ProofInspectorPane } from './ProofInspectorPane.js';
import { ScopeChangeTimeline } from './ScopeChangeTimeline.js';
import { ScopeGuardView } from './ScopeGuardView.js';
import { SourceMessagePane } from './SourceMessagePane.js';
import type { HistoryHubTab } from './VersionHistoryHub.js';

const ExportCenterView = lazy(() =>
  import('./ExportCenterView.js').then((m) => ({ default: m.ExportCenterView }))
);
const VersionHistoryHub = lazy(() =>
  import('./VersionHistoryHub.js').then((m) => ({ default: m.VersionHistoryHub }))
);

type CanvasMode =
  | 'canvas'
  | 'lens'
  | 'scope-guard'
  | 'client-view'
  | 'questions'
  | 'brief'
  | 'export'
  | 'history';

const SPEC_BAKERY_REPLY =
  "The website should go live by January 10. I'll send the menu and photos by January 3. I like the design of example.com. A homepage contact form is required.";

const CONTRADICTION_REPLY = 'Actually, I only need one single-page website.';

const BRIEF_SECTION_DEFS: Array<{
  key: keyof EditableBriefSections;
  label: string;
  rows: number;
  categoryKeys?: string[];
}> = [
  { key: 'projectOverview', label: 'Project Overview', rows: 2, categoryKeys: ['project_scope'] },
  { key: 'confirmedScope', label: 'Confirmed Scope', rows: 3, categoryKeys: ['pages_features', 'project_scope'] },
  { key: 'pagesAndFeatures', label: 'Pages and Features', rows: 2, categoryKeys: ['pages_features'] },
  { key: 'designRequirements', label: 'Design Requirements', rows: 2, categoryKeys: ['visual_style'] },
  { key: 'timeline', label: 'Timeline', rows: 2, categoryKeys: ['deadline'] },
  { key: 'contentAndAssets', label: 'Content and Assets', rows: 2, categoryKeys: ['content_assets'] },
  { key: 'clientResponsibilities', label: 'Client Responsibilities', rows: 2, categoryKeys: ['client_responsibilities', 'content_assets'] },
  { key: 'deliverables', label: 'Deliverables', rows: 3, categoryKeys: ['pages_features'] },
  { key: 'definitionOfDone', label: 'Definition of Done', rows: 2, categoryKeys: ['definition_of_done'] },
  { key: 'openQuestions', label: 'Open Questions', rows: 3 },
  { key: 'toBeConfirmed', label: 'Unresolved Requirements', rows: 3 },
];

interface BriefWorkspaceProps {
  brief: BriefRecord;
  authToken?: string | null;
  initialMode?: CanvasMode;
  isMergingReply: boolean;
  isAnalyzingScope: boolean;
  replyError: string | null;
  scopeError: string | null;
  demoMode: boolean;
  onExitDemo: () => void;
  onSaveItemEdit: (itemId: string, patch: UpdateItemRequest) => Promise<void>;
  onAddItem?: (payload: {
    category: string;
    value: string;
    sourceQuote?: string;
    categoryKey?: string;
  }) => Promise<boolean>;
  onRemoveItem?: (itemId: string) => Promise<void>;
  onSaveDeliverables: (deliverables: DeliverableItem[]) => Promise<void>;
  onSaveBriefSections: (sections: Partial<EditableBriefSections>) => Promise<void>;
  onSaveVersion: (summary?: string) => Promise<void>;
  onRestoreVersion?: (versionNumber: number) => Promise<{
    requiresClientReapproval?: boolean;
    revertedSummary?: string;
  } | null>;
  onRecordExport?: (format: 'markdown' | 'pdf') => Promise<void>;
  onBriefUpdated?: (brief: BriefRecord) => void;
  onUpdateQuestion: (questionId: string, patch: { answered?: boolean; text?: string }) => Promise<void>;
  onMergeReply: (text: string, mode?: 'gemini' | 'rule-based') => Promise<boolean>;
  onAnalyzeScopeChange: (text: string, mode: 'gemini' | 'rule-based') => Promise<boolean>;
  onUpdateScopeChange: (changeId: string, patch: Record<string, unknown>) => Promise<void>;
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
  onClearReplyError: () => void;
  onClearScopeError: () => void;
  onNotify: (msg: string) => void;
}

export function BriefWorkspace({
  brief,
  authToken,
  initialMode,
  isMergingReply,
  isAnalyzingScope,
  replyError,
  scopeError,
  demoMode,
  onExitDemo,
  onSaveItemEdit,
  onAddItem,
  onRemoveItem,
  onSaveDeliverables,
  onSaveBriefSections,
  onSaveVersion,
  onRestoreVersion,
  onRecordExport,
  onBriefUpdated,
  onUpdateQuestion,
  onMergeReply,
  onAnalyzeScopeChange,
  onUpdateScopeChange,
  onUpdateApproval,
  onSubmitClientReview,
  onCreateReviewLink,
  onRevokeReviewLink,
  onRegenerateReviewLink,
  onRespondToClientFeedback,
  onClearReplyError,
  onClearScopeError,
  onNotify,
}: BriefWorkspaceProps) {
  const [mode, setMode] = useState<CanvasMode>(initialMode ?? 'canvas');
  const [briefSubView, setBriefSubView] = useState<'document' | 'deliverables'>('document');
  const [historySubView, setHistorySubView] = useState<HistoryHubTab>('versions');
  const [showAllQuestions, setShowAllQuestions] = useState(false);

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode, brief.id]);

  const [activeItemId, setActiveItemId] = useState<string | null>(
    brief.items.find((i) => i.contradiction && !i.contradiction.resolved)?.id ??
      brief.items.find((i) => i.label === 'confirmed')?.id ??
      brief.items[0]?.id ??
      null
  );
  const [mobileSourceOpen, setMobileSourceOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, string>>({});
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [newDelName, setNewDelName] = useState('');
  const [newDelDep, setNewDelDep] = useState('');
  const [demoStep, setDemoStep] = useState(1);
  const [savingSections, setSavingSections] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const [sectionDrafts, setSectionDrafts] = useState<EditableBriefSections>(() => ({
    projectOverview: brief.briefSections?.projectOverview ?? '',
    confirmedScope: brief.briefSections?.confirmedScope ?? '',
    pagesAndFeatures: brief.briefSections?.pagesAndFeatures ?? '',
    designRequirements: brief.briefSections?.designRequirements ?? '',
    contentAndAssets: brief.briefSections?.contentAndAssets ?? '',
    timeline: brief.briefSections?.timeline ?? '',
    clientResponsibilities: brief.briefSections?.clientResponsibilities ?? '',
    deliverables: brief.briefSections?.deliverables ?? '',
    definitionOfDone: brief.briefSections?.definitionOfDone ?? '',
    openQuestions: brief.briefSections?.openQuestions ?? '',
    toBeConfirmed: brief.briefSections?.toBeConfirmed ?? '',
  }));

  const clarity = useMemo(() => computeClarityScore(brief), [brief]);
  const deliverables = useMemo(() => deriveDeliverablesFromBrief(brief), [brief]);

  useEffect(() => {
    setSectionDrafts({
      projectOverview: brief.briefSections?.projectOverview ?? '',
      confirmedScope: brief.briefSections?.confirmedScope ?? '',
      pagesAndFeatures: brief.briefSections?.pagesAndFeatures ?? '',
      designRequirements: brief.briefSections?.designRequirements ?? '',
      contentAndAssets: brief.briefSections?.contentAndAssets ?? '',
      timeline: brief.briefSections?.timeline ?? '',
      clientResponsibilities: brief.briefSections?.clientResponsibilities ?? '',
      deliverables: brief.briefSections?.deliverables ?? '',
      definitionOfDone: brief.briefSections?.definitionOfDone ?? '',
      openQuestions: brief.briefSections?.openQuestions ?? '',
      toBeConfirmed: brief.briefSections?.toBeConfirmed ?? '',
    });
  }, [brief]);

  const replySensitiveHits = useMemo(() => detectSensitiveData(replyText), [replyText]);
  const questionsMessage = useMemo(() => formatClientQuestionsMessage(brief), [brief]);
  const openQuestionsCount = brief.questions.filter((q) => !q.answered).length;
  const topQuestions = brief.questions.slice(0, 3);
  const moreQuestions = brief.questions.slice(3);
  const confirmedDeliverables = deliverables.filter((d) => !d.isUnresolved);
  const unresolvedDeliverables = deliverables.filter((d) => d.isUnresolved);

  const editableMarkdown = useMemo(() => {
    const lines = [
      `# ${brief.title}`,
      `Prepared with BriefReady Clarity Canvas · Clarity heuristic: ${clarity.overall}%`,
      '',
    ];
    for (const sec of BRIEF_SECTION_DEFS) {
      lines.push(`## ${sec.label}`, sectionDrafts[sec.key] || 'To be confirmed', '');
    }
    return lines.join('\n');
  }, [brief.title, clarity.overall, sectionDrafts]);

  const handleSelectItem = (itemId: string) => {
    setActiveItemId(itemId);
    if (window.innerWidth < 1280 && mode === 'canvas') {
      setMobileInspectorOpen(true);
    }
  };

  const handleSelectFromSource = (itemId: string) => {
    setActiveItemId(itemId);
    setMobileSourceOpen(false);
    if (mode !== 'canvas' && mode !== 'lens') {
      setMode('canvas');
    }
    requestAnimationFrame(() => {
      document.getElementById(`brief-item-${itemId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(`${label} copied to clipboard.`);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onNotify('Could not access clipboard. Select the text manually.');
    }
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([editableMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${brief.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brief'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onRecordExport?.('markdown');
    onNotify('Downloaded Project Brief as Markdown.');
  };

  const handleSubmitReply = async (replyMode: 'gemini' | 'rule-based') => {
    if (!replyText.trim()) return;
    const ok = await onMergeReply(replyText.trim(), replyMode);
    if (ok) {
      setReplyText('');
      setReplyOpen(false);
      setMode('history');
      setHistorySubView('versions');
      if (demoMode && demoStep === 6) setDemoStep(7);
    }
  };

  const handleDemoStep = (next: number) => {
    const clamped = Math.max(1, Math.min(10, next));
    setDemoStep(clamped);
    if (clamped === 1 || clamped === 2) {
      setMode('canvas');
    } else if (clamped === 3 || clamped === 4) {
      setMode('lens');
      const firstQuoted = brief.items.find((i) => i.quoteVerified);
      if (firstQuoted) setActiveItemId(firstQuoted.id);
    } else if (clamped === 5) {
      setMode('questions');
    } else if (clamped === 6) {
      setReplyText(SPEC_BAKERY_REPLY);
      setReplyOpen(true);
    } else if (clamped === 7) {
      setMode('history');
      setHistorySubView('versions');
    } else if (clamped === 8) {
      setMode('canvas');
    } else if (clamped === 9) {
      setMode('brief');
      setBriefSubView('document');
    } else if (clamped === 10) {
      setMode('brief');
      setBriefSubView('deliverables');
    }
  };

  const handleDemoAction = async (step: number) => {
    if (step === 6) {
      setReplyText(SPEC_BAKERY_REPLY);
      setReplyOpen(true);
    } else if (step === 8) {
      setReplyText(CONTRADICTION_REPLY);
      setReplyOpen(true);
    }
  };

  const handleAddDeliverable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDelName.trim()) return;
    const next: DeliverableItem[] = [
      ...deliverables,
      {
        id: `del_man_${Date.now().toString(36)}`,
        name: newDelName.trim(),
        description: 'Added manually by freelancer',
        sourceItemId: null,
        sourceCategory: 'Manual',
        completed: false,
        clientDependency: newDelDep.trim() || 'None',
        notes: '',
        isUnresolved: false,
        isManual: true,
      },
    ];
    await onSaveDeliverables(next);
    setNewDelName('');
    setNewDelDep('');
  };

  const toggleDeliverable = async (id: string) => {
    await onSaveDeliverables(
      deliverables.map((d) => (d.id === id ? { ...d, completed: !d.completed } : d))
    );
  };

  const removeDeliverable = async (id: string) => {
    await onSaveDeliverables(deliverables.filter((d) => d.id !== id));
  };

  const handleCopyDeliverables = () => {
    const text = deliverables
      .map((d) => `- [${d.completed ? 'x' : ' '}] ${d.name}: ${d.description}${d.isUnresolved ? ' (UNRESOLVED)' : ''}`)
      .join('\n');
    handleCopy(text, 'deliverables', 'Deliverables checklist');
  };

  const handleSaveAllSections = async () => {
    setSavingSections(true);
    try {
      await onSaveBriefSections(sectionDrafts);
    } finally {
      setSavingSections(false);
    }
  };

  return (
    <div className="relative flex flex-1 min-h-0 flex-col bg-[var(--color-ivory)]">
      {/* Guided Judge Demo Bar */}
      {demoMode && (
        <GuidedDemoBar
          currentStep={demoStep}
          onPrev={() => handleDemoStep(demoStep - 1)}
          onNext={() => handleDemoStep(demoStep + 1)}
          onAction={handleDemoAction}
          onClose={onExitDemo}
        />
      )}

      {/* MAIN INTELLIGENCE STAGE */}
      {mode === 'canvas' ? (
        <div className="grid flex-1 min-h-0 lg:grid-cols-[minmax(270px,26%)_1fr] xl:grid-cols-[minmax(270px,24%)_1fr_minmax(290px,25%)]">
          {/* Layer 1: Verbatim Source Document */}
          <div className="hidden lg:flex lg:flex-col min-h-0 no-print">
            <SourceMessagePane
              messages={brief.messages}
              items={brief.items}
              activeItemId={activeItemId}
              onSelectItem={handleSelectFromSource}
              onOpenReply={() => {
                onClearReplyError();
                setReplyOpen(true);
              }}
            />
          </div>

          {/* Layer 2: Interactive Clarity Canvas Requirement Map */}
          <div className="min-h-0 flex flex-col">
            <ClarityCanvasView
              brief={brief}
              activeItemId={activeItemId}
              onSelectItem={handleSelectItem}
              onOpenEvidenceLens={() => setMode('lens')}
              onAddRequirement={onAddItem}
            />
          </div>

          {/* Layer 3: Dynamic Contextual Inspector */}
          <div className="hidden xl:flex xl:flex-col min-h-0 no-print">
            <ProofInspectorPane
              brief={brief}
              activeItemId={activeItemId}
              proofMode
              onSelectItem={handleSelectFromSource}
              onSaveItemEdit={onSaveItemEdit}
              onRemoveItem={onRemoveItem}
              onJumpToQuestions={() => setMode('questions')}
              onOpenReply={() => {
                onClearReplyError();
                setReplyOpen(true);
              }}
            />
          </div>
        </div>
      ) : mode === 'lens' ? (
        <div className="flex-1 min-h-0">
          <EvidenceLensView
            brief={brief}
            activeItemId={activeItemId}
            onSelectItem={setActiveItemId}
            onSaveItemEdit={onSaveItemEdit}
            onJumpToQuestions={() => setMode('questions')}
            onOpenReply={() => {
              onClearReplyError();
              setReplyOpen(true);
            }}
          />
        </div>
      ) : mode === 'scope-guard' ? (
        <div className="flex flex-1 min-h-0">
          <ScopeGuardView
            brief={brief}
            isAnalyzing={isAnalyzingScope}
            error={scopeError}
            onAnalyzeChange={onAnalyzeScopeChange}
            onUpdateChange={onUpdateScopeChange}
            onClearError={onClearScopeError}
            onOpenClientView={() => setMode('client-view')}
            onOpenTimeline={() => {
              setHistorySubView('lifecycle');
              setMode('history');
            }}
            onNotify={onNotify}
          />
        </div>
      ) : mode === 'client-view' ? (
        <div className="flex flex-1 min-h-0">
          <ClientAlignmentView
            brief={brief}
            onUpdateApproval={onUpdateApproval}
            onSubmitClientReview={onSubmitClientReview}
            onCreateReviewLink={onCreateReviewLink}
            onRevokeReviewLink={onRevokeReviewLink}
            onRegenerateReviewLink={onRegenerateReviewLink}
            onRespondToClientFeedback={onRespondToClientFeedback}
            onSaveVersion={onSaveVersion}
            onNotify={onNotify}
          />
        </div>
      ) : mode === 'questions' ? (
        <div className="flex-1 overflow-y-auto bg-[var(--color-ivory)] p-4 pb-28 sm:p-8">
          <div className="mx-auto max-w-[780px] space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--color-hairline)] pb-4">
              <div>
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                  Clarification Engine
                </div>
                <h2 className="mt-1 text-2xl font-semibold text-[var(--color-ink)]">
                  Ready to ask your client
                </h2>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(questionsMessage, 'all_q', 'Client questions')}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
              >
                {copiedKey === 'all_q' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === 'all_q' ? 'Copied' : 'Copy Message'}
              </button>
            </div>

            <div className="rounded-lg border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5">
              <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
                Copy-ready message
              </div>
              <pre className="mt-2 whitespace-pre-wrap font-[var(--font-sans)] text-[14px] leading-relaxed text-[var(--color-ink)]">
                {questionsMessage}
              </pre>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Top 3 highest-impact questions
              </h3>
              {topQuestions.map((q, idx) => {
                const related = brief.items.find((it) => it.id === q.relatedItemId);
                const isEditing = editingQuestionId === q.id;
                const draft = questionDrafts[q.id] ?? q.text;
                const wording = getSuggestedClientWording(q.text, q.category);
                return (
                  <div
                    key={q.id}
                    className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onUpdateQuestion(q.id, { answered: !q.answered })}
                          className="mt-0.5 text-[var(--color-ink-subtle)] hover:text-[var(--color-ink)] shrink-0"
                        >
                          {q.answered ? (
                            <CheckSquare className="h-4 w-4 text-[var(--color-confirmed)]" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-ink-subtle)]">
                            <span className="font-[var(--font-mono)] font-semibold text-[var(--color-accent)]">
                              0{idx + 1}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[var(--color-ink)]">{q.category}</span>
                          </div>
                          {isEditing ? (
                            <div className="mt-2 flex gap-2">
                              <input
                                type="text"
                                value={draft}
                                onChange={(e) =>
                                  setQuestionDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                                }
                                className="flex-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  await onUpdateQuestion(q.id, { text: draft });
                                  setEditingQuestionId(null);
                                }}
                                className="rounded-md bg-[var(--color-ink)] px-3 py-1 text-xs font-semibold text-white"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <p
                              className={`mt-1 text-sm font-medium ${
                                q.answered ? 'line-through text-[var(--color-ink-subtle)]' : 'text-[var(--color-ink)]'
                              }`}
                            >
                              {q.text}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(wording, q.id, 'Question wording')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
                        >
                          {copiedKey === q.id ? <Check className="h-3.5 w-3.5 text-[var(--color-confirmed)]" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQuestionDrafts((prev) => ({ ...prev, [q.id]: q.text }));
                            setEditingQuestionId(q.id);
                          }}
                          className="text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                        >
                          Edit
                        </button>
                      </div>
                    </div>

                    <p className="pl-6.5 text-[11px] text-[var(--color-ink-muted)]">
                      Why it matters: {whyQuestionMatters(related?.categoryKey ?? '')}
                    </p>
                  </div>
                );
              })}
            </div>

            {moreQuestions.length > 0 && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowAllQuestions((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-accent)] hover:underline"
                >
                  {showAllQuestions ? (
                    <><ChevronUp className="h-3.5 w-3.5" /> Hide extra follow-ups</>
                  ) : (
                    <><ChevronDown className="h-3.5 w-3.5" /> Show {moreQuestions.length} more questions</>
                  )}
                </button>
                {showAllQuestions && (
                  <ul className="divide-y divide-[var(--color-hairline)] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
                    {moreQuestions.map((q) => (
                      <li key={q.id} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => onUpdateQuestion(q.id, { answered: !q.answered })}
                            className="mt-0.5 text-[var(--color-ink-subtle)]"
                          >
                            {q.answered ? <CheckSquare className="h-4 w-4 text-[var(--color-confirmed)]" /> : <Square className="h-4 w-4" />}
                          </button>
                          <div>
                            <span className="font-semibold text-[var(--color-ink)]">{q.category}</span>
                            <p className={`mt-0.5 ${q.answered ? 'line-through text-[var(--color-ink-subtle)]' : 'text-[var(--color-ink-muted)]'}`}>
                              {q.text}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(q.text, q.id, 'Question')}
                          className="text-[var(--color-ink-subtle)] hover:text-[var(--color-ink)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      ) : mode === 'brief' ? (
        <div className="flex-1 overflow-y-auto bg-[var(--color-ivory)] p-4 pb-28 sm:p-8 print-only-full">
          <div className="mx-auto max-w-[820px] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-0.5">
                <button
                  type="button"
                  onClick={() => setBriefSubView('document')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium ${
                    briefSubView === 'document' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Brief document
                </button>
                <button
                  type="button"
                  onClick={() => setBriefSubView('deliverables')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium ${
                    briefSubView === 'deliverables' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Deliverables ({confirmedDeliverables.length})
                </button>
              </div>

              {briefSubView === 'document' ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingSections}
                    onClick={handleSaveAllSections}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingSections ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveVersion()}
                    className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
                  >
                    Snapshot
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(editableMarkdown, 'brief', 'Project brief')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
                  >
                    <Download className="h-3.5 w-3.5" /> .md
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
                  >
                    <Printer className="h-3.5 w-3.5" /> Quick PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('export')}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent)]"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> Export Center
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleCopyDeliverables}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy checklist
                </button>
              )}
            </div>

            {briefSubView === 'document' ? (
              <article className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 sm:p-10 space-y-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--color-hairline)] pb-4">
                  <div>
                    <h2 className="text-2xl font-semibold text-[var(--color-ink)]">{brief.title}</h2>
                    <p className="mt-1 text-xs text-[var(--color-ink-subtle)]">
                      Confirmed lines cite verbatim source quotes. Unmentioned items remain marked &ldquo;To be confirmed&rdquo;.
                    </p>
                  </div>
                  <span className="font-[var(--font-mono)] text-xs text-[var(--color-ink-subtle)] tabular-nums">
                    v{brief.versions.length} · Clarity {clarity.overall}%
                  </span>
                </div>

                {BRIEF_SECTION_DEFS.map((sec) => {
                  const relatedQuotes = sec.categoryKeys
                    ? brief.items.filter(
                        (it) =>
                          sec.categoryKeys?.includes(it.categoryKey) &&
                          it.quoteVerified &&
                          it.sourceQuote
                      )
                    : [];
                  return (
                    <div key={sec.key} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor={`sec-${sec.key}`} className="text-xs font-semibold text-[var(--color-ink)]">
                          {sec.label}
                        </label>
                        {relatedQuotes.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveItemId(relatedQuotes[0].id);
                              setMode('lens');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-confirmed)] hover:underline no-print"
                          >
                            <Quote className="h-3 w-3" />
                            &ldquo;{relatedQuotes[0].sourceQuote?.slice(0, 34)}
                            {(relatedQuotes[0].sourceQuote?.length ?? 0) > 34 ? '…' : ''}&rdquo;
                          </button>
                        )}
                      </div>
                      <textarea
                        id={`sec-${sec.key}`}
                        rows={sec.rows}
                        value={sectionDrafts[sec.key]}
                        onChange={(e) =>
                          setSectionDrafts((prev) => ({ ...prev, [sec.key]: e.target.value }))
                        }
                        className="w-full resize-y rounded-md border border-[var(--color-hairline)] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:outline-none"
                      />
                    </div>
                  );
                })}
              </article>
            ) : (
              <div className="space-y-5">
                <form
                  onSubmit={handleAddDeliverable}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-3.5 sm:flex-row"
                >
                  <input
                    type="text"
                    value={newDelName}
                    onChange={(e) => setNewDelName(e.target.value)}
                    placeholder="Add manual deliverable (e.g., Responsive QA)"
                    className="flex-1 rounded-md border border-[var(--color-hairline)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newDelDep}
                    onChange={(e) => setNewDelDep(e.target.value)}
                    placeholder="Client dependency (optional)"
                    className="sm:w-48 rounded-md border border-[var(--color-hairline)] bg-white px-3 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!newDelName.trim()}
                    className="inline-flex items-center justify-center gap-1 rounded-md bg-[var(--color-ink)] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </form>

                <ul className="divide-y divide-[var(--color-hairline)] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
                  {confirmedDeliverables.map((d) => (
                    <li key={d.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                      <button
                        type="button"
                        onClick={() => toggleDeliverable(d.id)}
                        className="mt-0.5 text-[var(--color-ink-subtle)] hover:text-[var(--color-confirmed)]"
                      >
                        {d.completed ? <CheckSquare className="h-4 w-4 text-[var(--color-confirmed)]" /> : <Square className="h-4 w-4" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className={`font-semibold ${d.completed ? 'line-through text-[var(--color-ink-subtle)]' : 'text-[var(--color-ink)]'}`}>
                          {d.name}
                        </div>
                        <p className="mt-0.5 text-[var(--color-ink-muted)]">{d.description}</p>
                      </div>
                      {d.isManual ? (
                        <button
                          type="button"
                          onClick={() => removeDeliverable(d.id)}
                          className="text-[var(--color-ink-subtle)] hover:text-[var(--color-missing)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : d.completed ? (
                        <button
                          type="button"
                          onClick={() => toggleDeliverable(d.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ink-subtle)]"
                        >
                          <RotateCcw className="h-3 w-3" /> Reopen
                        </button>
                      ) : null}
                    </li>
                  ))}
                  {confirmedDeliverables.length === 0 && (
                    <li className="p-4 text-xs text-[var(--color-ink-subtle)]">
                      No verified deliverables yet — verify client quotes inside the Clarity Canvas.
                    </li>
                  )}
                </ul>

                {unresolvedDeliverables.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[var(--color-missing)]">
                      Unresolved requirements ({unresolvedDeliverables.length})
                    </div>
                    <ul className="divide-y divide-[var(--color-hairline)] rounded-lg border border-dashed border-rose-300 bg-[var(--color-missing-tint)]">
                      {unresolvedDeliverables.map((d) => (
                        <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                          <span className="font-medium text-[var(--color-ink)]">{d.name}</span>
                          <span className="text-[11px] text-[var(--color-missing)]">To be confirmed</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : mode === 'export' ? (
        <div className="flex flex-1 min-h-0">
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-12 text-xs text-[var(--color-ink-muted)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--color-accent)]" />
                Loading Export Center…
              </div>
            }
          >
            <ExportCenterView
              brief={brief}
              authToken={authToken}
              onBriefUpdated={onBriefUpdated}
              onNotify={onNotify}
            />
          </Suspense>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto bg-[var(--color-ivory)] p-4 pb-28 sm:p-8">
          <div className="mx-auto max-w-[960px] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-0.5">
                <button
                  type="button"
                  onClick={() => setHistorySubView('versions')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    historySubView === 'versions' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Versions ({brief.versions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubView('compare')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    historySubView === 'compare' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Compare
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubView('audit')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    historySubView === 'audit' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Audit Log ({(brief.scopeEvents ?? []).length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubView('lifecycle')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    historySubView === 'lifecycle' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Scope timeline
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubView('rules')}
                  className={`rounded-[5px] px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    historySubView === 'rules' ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]' : 'text-[var(--color-ink-muted)]'
                  }`}
                >
                  Rule trace ({brief.ruleTrace.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClearReplyError();
                  setReplyOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" /> Paste client reply
              </button>
            </div>

            {historySubView === 'lifecycle' ? (
              <ScopeChangeTimeline brief={brief} />
            ) : historySubView === 'rules' ? (
              <div className="divide-y divide-[var(--color-hairline)] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
                {brief.ruleTrace.map((entry) => (
                  <div key={entry.id} className="px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--color-ink)]">{entry.summary}</span>
                      <span aria-hidden="true" className="text-[var(--color-ink-subtle)]">·</span>
                      <span className="text-[var(--color-ink-subtle)]">{entry.category}</span>
                    </div>
                    <p className="mt-0.5 text-[var(--color-ink-muted)]">{entry.detail}</p>
                  </div>
                ))}
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="flex items-center justify-center p-12 text-xs text-[var(--color-ink-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--color-accent)]" />
                    Loading version history…
                  </div>
                }
              >
                <VersionHistoryHub
                  brief={brief}
                  activeTab={historySubView}
                  authToken={authToken}
                  onChangeTab={setHistorySubView}
                  onRestoreVersion={onRestoreVersion ?? (async () => null)}
                />
              </Suspense>
            )}
          </div>
        </div>
      )}

      {/* FLOATING COMMAND / ACTION BAR (Desktop centerpiece + compact mobile dock) */}
      <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 no-print max-w-[96vw]">
        <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[var(--color-graphite)]/95 p-1.5 shadow-[0_12px_36px_rgba(20,21,23,0.28)] backdrop-blur-md">
          {/* Mobile source button */}
          <button
            type="button"
            onClick={() => setMobileSourceOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            Source
          </button>

          {[
            { id: 'canvas' as const, label: 'Canvas', Icon: LayoutGrid, hideOnMobile: false },
            { id: 'lens' as const, label: 'Lens', Icon: Eye, hideOnMobile: true },
            {
              id: 'scope-guard' as const,
              label: 'Scope Guard',
              badge: (brief.changeRequests ?? []).filter((c) => c.decision === 'pending').length,
              Icon: ShieldCheck,
              hideOnMobile: false,
            },
            { id: 'client-view' as const, label: 'Client View', Icon: UserCheck, hideOnMobile: true },
            { id: 'questions' as const, label: 'Questions', badge: openQuestionsCount, Icon: MessageSquareText, hideOnMobile: true },
            { id: 'brief' as const, label: 'Brief', Icon: FileText, hideOnMobile: true },
            { id: 'export' as const, label: 'Export', Icon: FileSpreadsheet, hideOnMobile: false },
            { id: 'history' as const, label: 'Timeline', Icon: History, hideOnMobile: true },
          ].map(({ id, label, badge, Icon, hideOnMobile }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--color-ivory-bright)] text-[var(--color-ink)] font-semibold'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                } ${hideOnMobile ? 'hidden md:inline-flex' : ''}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
                {badge !== undefined && badge > 0 && (
                  <span className={`font-[var(--font-mono)] text-[10px] tabular-nums ${active ? 'text-[var(--color-accent)]' : 'text-amber-300'}`}>
                    {badge}
                  </span>
                )}
              </button>
            );
          })}

          <span className="mx-1 h-5 w-px bg-white/15 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              onClearReplyError();
              setReplyOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-electric)] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Paste Reply</span>
            <span className="sm:hidden">Reply</span>
          </button>
        </div>
      </div>

      {/* Mobile Source Drawer */}
      {mobileSourceOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-stone-950/45 lg:hidden no-print"
          onClick={() => setMobileSourceOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="animate-slide-up flex max-h-[82vh] flex-col rounded-t-2xl bg-[var(--color-ivory-bright)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-4 py-3">
              <span className="text-sm font-semibold text-[var(--color-ink)]">Source message</span>
              <button
                type="button"
                onClick={() => setMobileSourceOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SourceMessagePane
                messages={brief.messages}
                items={brief.items}
                activeItemId={activeItemId}
                onSelectItem={handleSelectFromSource}
                onOpenReply={() => {
                  setMobileSourceOpen(false);
                  onClearReplyError();
                  setReplyOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Tablet/Mobile Inspector Drawer */}
      {mobileInspectorOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-stone-950/45 xl:hidden no-print"
          onClick={() => setMobileInspectorOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="animate-slide-up flex max-h-[80vh] flex-col rounded-t-2xl bg-[var(--color-ivory-bright)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-4 py-3">
              <span className="text-sm font-semibold text-[var(--color-ink)]">Intelligence Inspector</span>
              <button
                type="button"
                onClick={() => setMobileInspectorOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <ProofInspectorPane
                brief={brief}
                activeItemId={activeItemId}
                proofMode
                onSelectItem={setActiveItemId}
                onSaveItemEdit={onSaveItemEdit}
                onRemoveItem={onRemoveItem}
                onJumpToQuestions={() => {
                  setMobileInspectorOpen(false);
                  setMode('questions');
                }}
                onOpenReply={() => {
                  setMobileInspectorOpen(false);
                  onClearReplyError();
                  setReplyOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Client Reply Simulator Modal */}
      {replyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4"
          onClick={() => setReplyOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reply-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[600px] rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="reply-dialog-title" className="text-xl font-semibold text-[var(--color-ink)]">
                  Update the Clarity Canvas
                </h2>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  Paste the client&apos;s reply to verify new requirements, update unresolved branches, and scan for contradictions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyOpen(false)}
                aria-label="Close"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <textarea
                value={replyText}
                onChange={(e) => {
                  setReplyText(e.target.value);
                  if (replyError) onClearReplyError();
                }}
                rows={5}
                autoFocus
                placeholder="Paste the client's email or chat reply..."
                className="w-full resize-y rounded-lg border border-[var(--color-hairline-strong)] bg-white px-3.5 py-2.5 text-sm leading-relaxed focus:border-[var(--color-accent)] focus:outline-none"
              />

              <div className="flex flex-wrap gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setReplyText(SPEC_BAKERY_REPLY)}
                  className="font-semibold text-[var(--color-accent)] hover:underline"
                >
                  Load sample reply
                </button>
                <button
                  type="button"
                  onClick={() => setReplyText(CONTRADICTION_REPLY)}
                  className="font-medium text-[var(--color-missing)] hover:underline"
                >
                  Load contradiction reply
                </button>
              </div>

              {replySensitiveHits.length > 0 && (
                <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-[var(--color-unclear-tint)] px-3 py-2 text-xs text-amber-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-unclear)]" />
                  <span>Possible sensitive data ({replySensitiveHits.map((h) => h.label).join(', ')}).</span>
                </div>
              )}

              {replyError && (
                <div className="flex flex-col gap-2 rounded-md border border-rose-300 bg-[var(--color-missing-tint)] px-3 py-2.5 text-xs text-rose-950 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-missing)]" />
                    <span>{replyError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSubmitReply('rule-based')}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)] px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    <Cpu className="h-3 w-3" /> Use fallback
                  </button>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReplyOpen(false)}
                  className="rounded-md px-4 py-2 text-xs font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isMergingReply || !replyText.trim()}
                  onClick={() => handleSubmitReply('rule-based')}
                  className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] disabled:opacity-50"
                >
                  Rule-based merge
                </button>
                <button
                  type="button"
                  disabled={isMergingReply || !replyText.trim()}
                  onClick={() => handleSubmitReply('gemini')}
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60"
                >
                  {isMergingReply ? (
                    <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Verifying…</>
                  ) : (
                    'Merge reply & show diff'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <PrintableBriefModal
        open={printModalOpen}
        brief={brief}
        markdown={editableMarkdown}
        onClose={() => setPrintModalOpen(false)}
        onDownloadMarkdown={handleDownloadMarkdown}
        onRecordExportPdf={() => onRecordExport?.('pdf')}
        onOpenExportCenter={() => {
          setPrintModalOpen(false);
          setMode('export');
        }}
      />
    </div>
  );
}
