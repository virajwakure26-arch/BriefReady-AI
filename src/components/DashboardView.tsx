import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  FileText,
  GitCompareArrows,
  History,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { BriefSummary, ScopeTimelineEvent } from '../../shared/types.js';
import { formatRelativeTime } from '../utils/safety.js';
import { CompactClarityBar } from './ui/DesignPrimitives.js';

export interface DashboardTotals {
  briefs: number;
  requirements: number;
  confirmed: number;
  unclear: number;
  missing: number;
  conflicts: number;
  clientConfirmed?: number;
  clarificationRequests?: number;
  suggestedChanges?: number;
  pendingClientFeedback?: number;
}

interface CrossProjectAuditEvent extends ScopeTimelineEvent {
  projectTitle?: string;
}

interface DashboardViewProps {
  mode?: 'all' | 'trash';
  authToken?: string | null;
  briefs: BriefSummary[];
  totals: DashboardTotals;
  onSelectBrief: (id: string) => void;
  onDeleteBrief: (id: string) => void;
  onRestoreBrief?: (id: string) => void;
  onPermanentDeleteBrief?: (id: string) => void;
  onNewRequest: () => void;
  onTryDemo: (variant: 'vague' | 'bakery') => void;
  onLaunchScopeGuardDemo?: () => void;
  onLaunchHackathonDemo?: () => void;
  onResetDemoData?: () => Promise<void>;
}

export function DashboardView({
  mode = 'all',
  authToken,
  briefs,
  totals,
  onSelectBrief,
  onDeleteBrief,
  onRestoreBrief,
  onPermanentDeleteBrief,
  onNewRequest,
  onTryDemo,
  onLaunchScopeGuardDemo,
  onLaunchHackathonDemo,
  onResetDemoData,
}: DashboardViewProps) {
  const [dashTab, setDashTab] = useState<'projects' | 'audit'>('projects');
  const [confirmingDemoReset, setConfirmingDemoReset] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [auditEvents, setAuditEvents] = useState<CrossProjectAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditProject, setAuditProject] = useState('');
  const [auditRole, setAuditRole] = useState('');
  const [auditEventType, setAuditEventType] = useState('');
  const [auditDateFrom, setAuditDateFrom] = useState('');
  const [auditDateTo, setAuditDateTo] = useState('');

  const fetchCrossAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const qs = new URLSearchParams();
      if (auditSearch.trim()) qs.set('q', auditSearch.trim());
      if (auditProject) qs.set('projectId', auditProject);
      if (auditRole) qs.set('actorRole', auditRole);
      if (auditEventType) qs.set('eventType', auditEventType);
      if (auditDateFrom) qs.set('dateFrom', auditDateFrom);
      if (auditDateTo) qs.set('dateTo', auditDateTo);

      const res = await fetch(`/api/audit${qs.toString() ? `?${qs.toString()}` : ''}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      if (!res.ok) return;
      const data = (await res.json()) as { events?: CrossProjectAuditEvent[] };
      if (data.events) setAuditEvents(data.events);
    } finally {
      setAuditLoading(false);
    }
  }, [authToken, auditSearch, auditProject, auditRole, auditEventType, auditDateFrom, auditDateTo]);

  useEffect(() => {
    if (mode !== 'all' || dashTab !== 'audit') return;
    const t = setTimeout(() => {
      fetchCrossAudit().catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [mode, dashTab, fetchCrossAudit]);
  if (mode === 'trash') {
    return (
      <div className="mx-auto w-full max-w-[1040px] space-y-6 px-5 py-10 sm:px-8">
        <div>
          <h1 className="text-3xl font-semibold text-[var(--color-ink)]">Trash</h1>
          <p className="mt-1.5 text-sm text-[var(--color-ink-muted)]">
            Restore removed briefs or permanently delete them from this workspace.
          </p>
        </div>

        {briefs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-6 py-14 text-center">
            <Trash2 className="mx-auto h-6 w-6 text-[var(--color-ink-subtle)]" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-[var(--color-ink)]">Trash is empty</p>
            <p className="mt-1 text-xs text-[var(--color-ink-subtle)]">
              Briefs moved to Trash can be restored here anytime.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-hairline)] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
            {briefs.map((brief) => (
              <div
                key={brief.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[var(--color-ink-subtle)] shrink-0" />
                    <h2 className="truncate text-sm font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                      {brief.title}
                    </h2>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[var(--color-ink-subtle)] tabular-nums">
                    <span>{brief.confirmedCount} verified</span>
                    <span aria-hidden="true">·</span>
                    <span>{brief.unclearCount} unclear</span>
                    <span aria-hidden="true">·</span>
                    <span>{brief.missingCount} missing</span>
                    {brief.trashedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Removed {formatRelativeTime(brief.trashedAt)}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {onRestoreBrief && (
                    <button
                      type="button"
                      onClick={() => onRestoreBrief(brief.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory)] whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore
                    </button>
                  )}
                  {onPermanentDeleteBrief && (
                    <button
                      type="button"
                      onClick={() => onPermanentDeleteBrief(brief.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-missing)] hover:bg-[var(--color-missing-tint)] whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete permanently
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-10 px-5 py-10 sm:px-8">
      {/* Editorial Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--color-hairline)] pb-6">
        <div>
          <p className="font-[var(--font-mono)] text-[11px] text-[var(--color-accent)]">
            Project Intelligence Archive
          </p>
          <h1 className="mt-1.5 text-3xl font-semibold text-[var(--color-ink)] sm:text-4xl">
            Projects
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-0.5">
            <button
              type="button"
              onClick={() => setDashTab('projects')}
              className={`rounded-[5px] px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                dashTab === 'projects'
                  ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]'
                  : 'text-[var(--color-ink-muted)]'
              }`}
            >
              Projects ({briefs.length})
            </button>
            <button
              type="button"
              onClick={() => setDashTab('audit')}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                dashTab === 'audit'
                  ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]'
                  : 'text-[var(--color-ink-muted)]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Audit &amp; Activity Log
            </button>
          </div>

          <button
            type="button"
            onClick={onNewRequest}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            New Analysis
          </button>
        </div>
      </div>

      {dashTab === 'audit' ? (
        <section className="space-y-4">
          <div className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
                <Lock className="h-3.5 w-3.5 text-[var(--color-confirmed)]" />
                Cross-Project Immutable Audit Timeline
              </div>
              <span className="text-[11px] text-[var(--color-ink-subtle)] tabular-nums">
                {auditEvents.length} matching events
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--color-ink-subtle)]" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search across projects…"
                  className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>
              <select
                value={auditProject}
                onChange={(e) => setAuditProject(e.target.value)}
                aria-label="Filter by project"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All projects</option>
                {briefs.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
              <select
                value={auditRole}
                onChange={(e) => setAuditRole(e.target.value)}
                aria-label="Filter by actor role"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All actors</option>
                <option value="developer">Developer</option>
                <option value="client">Client</option>
                <option value="ai_system">AI System</option>
                <option value="verification_system">Verification Engine</option>
              </select>
              <select
                value={auditEventType}
                onChange={(e) => setAuditEventType(e.target.value)}
                aria-label="Filter by event type"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All event types</option>
                <option value="project_created">Project created</option>
                <option value="requirement_added">Requirement added</option>
                <option value="requirement_modified">Requirement modified</option>
                <option value="requirement_removed">Requirement removed</option>
                <option value="client_brief_approved">Client brief approved</option>
                <option value="scope_change_requested">Scope change requested</option>
                <option value="scope_change_accepted">Scope change accepted</option>
                <option value="scope_change_rejected">Scope change rejected</option>
                <option value="version_restored">Version restored</option>
                <option value="document_exported">Document exported</option>
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  value={auditDateFrom}
                  onChange={(e) => setAuditDateFrom(e.target.value)}
                  aria-label="Date from"
                  className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2 py-1.5 text-[11px]"
                />
                <input
                  type="date"
                  value={auditDateTo}
                  onChange={(e) => setAuditDateTo(e.target.value)}
                  aria-label="Date to"
                  className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2 py-1.5 text-[11px]"
                />
              </div>
            </div>
          </div>

          {auditLoading && auditEvents.length === 0 ? (
            <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-6 text-xs text-[var(--color-ink-muted)]">
              Loading activity across projects…
            </div>
          ) : auditEvents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-8 text-center text-xs text-[var(--color-ink-subtle)]">
              No audit events match your current filters.
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-hairline)] rounded-xl border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
              {auditEvents.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => ev.projectId && onSelectBrief(ev.projectId)}
                  className="cursor-pointer px-4 py-3 text-xs transition-colors hover:bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--color-accent)]">
                        {ev.projectTitle ?? ev.projectId}
                      </span>
                      <span aria-hidden="true" className="text-[var(--color-ink-subtle)]">·</span>
                      <span className="font-semibold text-[var(--color-ink)]">{ev.title}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                      <Clock className="h-3 w-3" />
                      {new Date(ev.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--color-ink-subtle)]">
                    <span>
                      {(ev.eventType ?? ev.stage).replace(/_/g, ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {ev.actor || ev.source} ({ev.actorRole ?? 'system'})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ev.requirementAffected}</span>
                    {ev.versionId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-[var(--font-mono)]">{ev.versionId}</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>

      {/* Editorial KPI Ledger */}
      <section className="grid grid-cols-2 divide-y divide-[var(--color-hairline)] border border-[var(--color-hairline)] rounded-lg bg-[var(--color-ivory-bright)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <div className="text-xs text-[var(--color-ink-subtle)]">Requirements mapped</div>
          <div className="mt-2 font-[var(--font-mono)] text-2xl font-semibold text-[var(--color-ink)] tabular-nums">
            {totals.requirements}
          </div>
          <div className="mt-1 text-[11px] text-[var(--color-ink-subtle)] tabular-nums">
            Across {totals.briefs} active {totals.briefs === 1 ? 'project' : 'projects'}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[var(--color-ink-subtle)]">Verified with quote</div>
          <div className="mt-2 font-[var(--font-mono)] text-2xl font-semibold text-[var(--color-confirmed)] tabular-nums">
            {totals.confirmed}
          </div>
          <div className="mt-1 text-[11px] text-[var(--color-ink-subtle)]">Exact source matches</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[var(--color-ink-subtle)]">Uncertain branches</div>
          <div className="mt-2 font-[var(--font-mono)] text-2xl font-semibold text-[var(--color-unclear)] tabular-nums">
            {totals.unclear}
          </div>
          <div className="mt-1 text-[11px] text-[var(--color-ink-subtle)]">Need client proof</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[var(--color-ink-subtle)]">Missing gaps</div>
          <div className="mt-2 font-[var(--font-mono)] text-2xl font-semibold text-[var(--color-missing)] tabular-nums">
            {totals.missing}
          </div>
          <div className="mt-1 text-[11px] text-[var(--color-ink-subtle)]">To be confirmed</div>
        </div>
      </section>

      {/* Client Collaboration Summary Row */}
      <section className="grid grid-cols-2 divide-y divide-[var(--color-hairline)] border border-[var(--color-hairline)] rounded-lg bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3.5">
          <div className="text-[11px] text-[var(--color-ink-subtle)]">Client confirmed</div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-confirmed)] tabular-nums">
            {totals.clientConfirmed ?? 0}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] text-[var(--color-ink-subtle)]">Clarification requests</div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-unclear)] tabular-nums">
            {totals.clarificationRequests ?? 0}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] text-[var(--color-ink-subtle)]">Suggested changes</div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-accent)] tabular-nums">
            {totals.suggestedChanges ?? 0}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] text-[var(--color-ink-subtle)]">Pending client feedback</div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-missing)] tabular-nums">
            {totals.pendingClientFeedback ?? 0}
          </div>
        </div>
      </section>

      {/* Saved Briefs Table/Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-[var(--color-ink)]">Saved briefs</h2>
          <span className="font-[var(--font-mono)] text-xs text-[var(--color-ink-subtle)] tabular-nums">
            {briefs.length} active
          </span>
        </div>

        {briefs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-10 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">No saved briefs yet.</p>
            <button
              type="button"
              onClick={onNewRequest}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[var(--color-ink)] px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Analyze your first request
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-hairline)] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
            {briefs.map((brief) => {
              const modeLabel =
                brief.analysisMode === 'sample-demo'
                  ? 'Sample demo'
                  : brief.analysisMode === 'rule-based-fallback'
                    ? 'Rule-based'
                    : 'Gemini verified';
              return (
                <article
                  key={brief.id}
                  onClick={() => onSelectBrief(brief.id)}
                  className="group grid cursor-pointer gap-4 px-5 py-4 transition-colors hover:bg-white sm:grid-cols-[1.4fr_0.9fr_auto] sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[15px] font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                        {brief.title}
                      </h3>
                      {brief.conflictCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-missing)] whitespace-nowrap">
                          <GitCompareArrows className="h-3 w-3" />
                          {brief.conflictCount} conflict
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-ink-subtle)]">
                      <span>{modeLabel}</span>
                      {brief.hasVerifiedClientApproval ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[var(--color-confirmed)]">
                            Client approved{brief.verifiedApprovalVersion ? ` v${brief.verifiedApprovalVersion}` : ''}
                          </span>
                        </>
                      ) : brief.approvalStatus && brief.approvalStatus !== 'draft' ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={brief.approvalStatus === 'approved' ? 'font-medium text-[var(--color-confirmed)]' : 'text-[var(--color-accent)]'}>
                            {brief.approvalStatus.replace(/_/g, ' ')}
                          </span>
                        </>
                      ) : null}
                      {brief.reviewLinkStatus && brief.reviewLinkStatus !== 'none' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              brief.reviewLinkStatus === 'active'
                                ? 'text-[var(--color-confirmed)]'
                                : 'text-[var(--color-missing)]'
                            }
                          >
                            Link {brief.reviewLinkStatus}
                          </span>
                        </>
                      )}
                      {(brief.pendingClientFeedbackCount ?? 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[var(--color-missing)] tabular-nums">
                            {brief.pendingClientFeedbackCount} pending feedback
                          </span>
                        </>
                      )}
                      {(brief.pendingChangeCount ?? 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[var(--color-unclear)] tabular-nums">
                            {brief.pendingChangeCount} pending {brief.pendingChangeCount === 1 ? 'change' : 'changes'}
                          </span>
                        </>
                      )}
                      {brief.lastClientFeedbackAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Client {formatRelativeTime(brief.lastClientFeedbackAt)}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(brief.updatedAt)}</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <CompactClarityBar
                      confirmed={brief.confirmedCount}
                      unclear={brief.unclearCount}
                      missing={brief.missingCount}
                    />
                    <div className="flex items-center gap-2 text-[11px] tabular-nums text-[var(--color-ink-muted)]">
                      <span className="text-[var(--color-confirmed)] font-medium">{brief.confirmedCount} verified</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--color-unclear)] font-medium">{brief.unclearCount} unclear</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--color-missing)] font-medium">{brief.missingCount} missing</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-accent)] opacity-0 transition-opacity group-hover:opacity-100">
                      Open canvas <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteBrief(brief.id);
                      }}
                      title="Move to trash"
                      aria-label={`Move ${brief.title} to trash`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-missing-bg)] hover:text-[var(--color-missing)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Interactive Demo Launchers */}
      <section className="space-y-4">
        {(onLaunchHackathonDemo || onResetDemoData) && (
          <div className="flex flex-col gap-4 rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[11px] font-semibold text-[var(--color-accent)]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Live Demo Environment
              </div>
              <h2 className="mt-1 text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Hackathon Showcase — Full End-to-End Walkthrough
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--color-ink-muted)]">
                Loads a clearly labelled sample project with verified quotes, a 5-page vs. single-page contradiction,
                client feedback, a locked v1 baseline, an out-of-scope payment request, and v1→v2 history. Resetting
                only clears demo items and preserves all real projects.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onLaunchHackathonDemo && (
                <button
                  type="button"
                  onClick={onLaunchHackathonDemo}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-ink)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ivory-bright)] transition-colors hover:bg-[var(--color-accent)] whitespace-nowrap"
                >
                  Open showcase demo
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              {onResetDemoData &&
                (confirmingDemoReset ? (
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-missing)] bg-[var(--color-missing-tint)] px-2.5 py-1.5">
                    <span className="text-[11px] font-medium text-[var(--color-ink)]">
                      Reset demo data only?
                    </span>
                    <button
                      type="button"
                      disabled={resettingDemo}
                      onClick={async () => {
                        setResettingDemo(true);
                        try {
                          await onResetDemoData();
                        } finally {
                          setResettingDemo(false);
                          setConfirmingDemoReset(false);
                        }
                      }}
                      className="rounded bg-[var(--color-missing)] px-2 py-0.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {resettingDemo ? 'Resetting…' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      disabled={resettingDemo}
                      onClick={() => setConfirmingDemoReset(false)}
                      className="rounded border border-[var(--color-hairline-strong)] bg-white px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingDemoReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-2 text-xs font-semibold text-[var(--color-ink-muted)] transition-colors hover:border-[var(--color-ink)] hover:text-[var(--color-ink)] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset demo data
                  </button>
                ))}
            </div>
          </div>
        )}

      <div className="grid gap-4 sm:grid-cols-3">
        {onLaunchScopeGuardDemo && (
          <button
            type="button"
            onClick={onLaunchScopeGuardDemo}
            className="flex flex-col justify-between rounded-lg border-2 border-[var(--color-ink)] bg-[var(--color-ivory-bright)] p-5 text-left transition-colors hover:border-[var(--color-accent)] hover:bg-white"
          >
            <div>
              <div className="font-[var(--font-mono)] text-[11px] text-[var(--color-confirmed)]">Scope Guard Demo</div>
              <h3 className="mt-1 text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                Approved bakery scope + new requests
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-muted)]">
                Test online ordering, payments, accounts, and delivery tracking against an approved 5-page baseline.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-confirmed)]">
              Launch Scope Guard <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onTryDemo('bakery')}
          className="flex flex-col justify-between rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-5 text-left transition-colors hover:border-[var(--color-accent)] hover:bg-white"
        >
          <div>
            <div className="font-[var(--font-mono)] text-[11px] text-[var(--color-accent)]">Demo 01</div>
            <h3 className="mt-1 text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Bakery website with festival deadline
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-muted)]">
              Explore the Clarity Canvas, Evidence Lens highlights, and live contradiction reply simulation.
            </p>
          </div>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-accent)]">
            Launch canvas demo <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onTryDemo('vague')}
          className="flex flex-col justify-between rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-5 text-left transition-colors hover:border-[var(--color-accent)] hover:bg-white"
        >
          <div>
            <div className="font-[var(--font-mono)] text-[11px] text-[var(--color-accent)]">Demo 02</div>
            <h3 className="mt-1 text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              &ldquo;Build a modern website quickly.&rdquo;
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-muted)]">
              See how missing requirements stay open as unresolved gaps with zero hallucinated scope.
            </p>
          </div>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-accent)]">
            Launch vague demo <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>
      </section>
        </>
      )}
    </div>
  );
}
