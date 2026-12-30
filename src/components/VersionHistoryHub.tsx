import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  GitCompareArrows,
  History,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ActorRole,
  AuditEventType,
  BriefRecord,
  BriefVersion,
  ProjectActivitySummary,
  ScopeTimelineEvent,
  VersionComparisonResult,
} from '../../shared/types.js';
import { formatRelativeTime } from '../utils/safety.js';

export type HistoryHubTab = 'versions' | 'compare' | 'audit' | 'lifecycle' | 'rules';

interface VersionHistoryHubProps {
  brief: BriefRecord;
  activeTab: HistoryHubTab;
  authToken?: string | null;
  onChangeTab: (tab: HistoryHubTab) => void;
  onRestoreVersion: (versionNumber: number) => Promise<{
    requiresClientReapproval?: boolean;
    revertedSummary?: string;
  } | null>;
}

const AUDIT_EVENT_OPTIONS: Array<{ value: AuditEventType; label: string }> = [
  { value: 'project_created', label: 'Project created' },
  { value: 'message_received', label: 'Message received' },
  { value: 'ai_extraction_completed', label: 'AI extraction completed' },
  { value: 'evidence_verified', label: 'Evidence verified' },
  { value: 'requirement_added', label: 'Requirement added' },
  { value: 'requirement_modified', label: 'Requirement modified' },
  { value: 'requirement_removed', label: 'Requirement removed' },
  { value: 'requirement_status_changed', label: 'Requirement status changed' },
  { value: 'clarification_resolved', label: 'Clarification resolved' },
  { value: 'review_link_generated', label: 'Review link generated' },
  { value: 'review_link_opened', label: 'Review link opened' },
  { value: 'client_feedback_submitted', label: 'Client feedback submitted' },
  { value: 'developer_responded', label: 'Developer responded' },
  { value: 'client_brief_approved', label: 'Client brief approved' },
  { value: 'scope_change_requested', label: 'Scope change requested' },
  { value: 'scope_change_accepted', label: 'Scope change accepted' },
  { value: 'scope_change_rejected', label: 'Scope change rejected' },
  { value: 'brief_version_created', label: 'Brief version created' },
  { value: 'version_restored', label: 'Version restored' },
  { value: 'document_exported', label: 'Document exported' },
];

const ACTOR_ROLE_LABELS: Record<ActorRole, string> = {
  developer: 'Developer',
  client: 'Client',
  ai_system: 'AI System',
  verification_system: 'Verification Engine',
};

function triggerLabel(trigger: BriefVersion['trigger']): string {
  switch (trigger) {
    case 'initial':
      return 'Initial analysis';
    case 'reply':
      return 'Client reply merged';
    case 'edit':
      return 'Manual snapshot';
    case 'scope_change':
      return 'Scope change';
    case 'restore':
      return 'Restored version';
    case 'auto_item_change':
      return 'Requirement update';
    case 'client_approval':
      return 'Client approval';
    case 'auto_feedback':
      return 'Accepted feedback';
    case 'auto_clarification':
      return 'Clarification resolved';
    case 'auto_baseline':
      return 'Approved baseline update';
    default:
      return 'Update';
  }
}

function statusDisplay(item: {
  label: string;
  contradiction?: { resolved?: boolean } | null;
}): string {
  if (item.contradiction && !item.contradiction.resolved) return 'CONFLICT';
  return item.label.toUpperCase();
}

export function VersionHistoryHub({
  brief,
  activeTab,
  authToken,
  onChangeTab,
  onRestoreVersion,
}: VersionHistoryHubProps) {
  const latestVersionNum = brief.versions[brief.versions.length - 1]?.versionNumber ?? 1;
  const previousVersionNum =
    brief.versions.length >= 2
      ? brief.versions[brief.versions.length - 2].versionNumber
      : latestVersionNum;

  // Comparison state
  const [compareA, setCompareA] = useState<number>(previousVersionNum);
  const [compareB, setCompareB] = useState<number>(latestVersionNum);
  const [comparison, setComparison] = useState<VersionComparisonResult | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [showUnchanged, setShowUnchanged] = useState(false);

  // Restore confirmation dialog state
  const [restoreTarget, setRestoreTarget] = useState<BriefVersion | null>(null);
  const [restorePreview, setRestorePreview] = useState<VersionComparisonResult | null>(null);
  const [restorePreviewLoading, setRestorePreviewLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Audit filter & live summary state
  const [auditEvents, setAuditEvents] = useState<ScopeTimelineEvent[]>(
    () => [...(brief.scopeEvents ?? [])].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  );
  const [activitySummary, setActivitySummary] = useState<ProjectActivitySummary | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [filterSearch, setFilterSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('');
  const [filterEventType, setFilterEventType] = useState<string>('');
  const [filterReqId, setFilterReqId] = useState<string>('');
  const [filterChangeId, setFilterChangeId] = useState<string>('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // Reset default compare selectors when switching briefs or adding a version
  useEffect(() => {
    const latest = brief.versions[brief.versions.length - 1]?.versionNumber ?? 1;
    const prev =
      brief.versions.length >= 2
        ? brief.versions[brief.versions.length - 2].versionNumber
        : latest;
    setCompareA(prev);
    setCompareB(latest);
  }, [brief.id, brief.versions.length]);

  const headers = useMemo<Record<string, string>>((): Record<string, string> => {
    if (!authToken) return {};
    return { Authorization: `Bearer ${authToken}` };
  }, [authToken]);

  // Fetch audit events & stored Project Activity Summary
  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterSearch.trim()) qs.set('q', filterSearch.trim());
      if (filterRole) qs.set('actorRole', filterRole);
      if (filterEventType) qs.set('eventType', filterEventType);
      if (filterReqId) qs.set('requirementId', filterReqId);
      if (filterChangeId) qs.set('changeRequestId', filterChangeId);
      if (filterDateFrom) qs.set('dateFrom', filterDateFrom);
      if (filterDateTo) qs.set('dateTo', filterDateTo);

      const res = await fetch(
        `/api/briefs/${encodeURIComponent(brief.id)}/audit${qs.toString() ? `?${qs.toString()}` : ''}`,
        { headers }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        events?: ScopeTimelineEvent[];
        activitySummary?: ProjectActivitySummary;
      };
      if (data.events) setAuditEvents(data.events);
      if (data.activitySummary) setActivitySummary(data.activitySummary);
    } finally {
      setAuditLoading(false);
    }
  }, [
    brief.id,
    filterSearch,
    filterRole,
    filterEventType,
    filterReqId,
    filterChangeId,
    filterDateFrom,
    filterDateTo,
    headers,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadAudit().catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [loadAudit, brief.updatedAt, brief.scopeEvents?.length, brief.versions.length]);

  // Fetch Side-by-Side comparison when Compare tab is active
  useEffect(() => {
    if (activeTab !== 'compare') return;
    let cancelled = false;
    setCompareLoading(true);
    setCompareError(null);
    fetch(
      `/api/briefs/${encodeURIComponent(brief.id)}/versions/compare?vA=${compareA}&vB=${compareB}`,
      { headers }
    )
      .then(async (res) => {
        const data = (await res.json()) as {
          comparison?: VersionComparisonResult;
          error?: string;
        };
        if (!res.ok || !data.comparison) {
          throw new Error(data.error || 'Could not load version comparison.');
        }
        if (!cancelled) setComparison(data.comparison);
      })
      .catch((err) => {
        if (!cancelled) {
          setCompareError(err instanceof Error ? err.message : 'Unable to compare versions.');
        }
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, brief.id, compareA, compareB, headers, brief.versions.length]);

  const handleOpenRestoreModal = async (ver: BriefVersion) => {
    setRestoreTarget(ver);
    setRestorePreview(null);
    setRestorePreviewLoading(true);
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(brief.id)}/versions/compare?vA=${latestVersionNum}&vB=${ver.versionNumber}`,
        { headers }
      );
      if (res.ok) {
        const data = (await res.json()) as { comparison?: VersionComparisonResult };
        if (data.comparison) setRestorePreview(data.comparison);
      }
    } finally {
      setRestorePreviewLoading(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await onRestoreVersion(restoreTarget.versionNumber);
      if (res) {
        setRestoreTarget(null);
        setRestorePreview(null);
      }
    } finally {
      setRestoring(false);
    }
  };

  const fallbackSummary: ProjectActivitySummary = activitySummary ?? {
    projectId: brief.id,
    projectTitle: brief.title,
    totalProjectEvents: (brief.scopeEvents ?? []).length,
    totalBriefVersions: brief.versions.length,
    totalRequirementChanges: (brief.scopeEvents ?? []).filter((e) =>
      ['requirement_added', 'requirement_modified', 'requirement_removed', 'requirement_status_changed'].includes(
        e.eventType ?? ''
      )
    ).length,
    totalClientInteractions: (brief.scopeEvents ?? []).filter((e) => e.actorRole === 'client').length,
    totalScopeChanges: (brief.changeRequests ?? []).length,
    latestProjectActivity: brief.updatedAt,
    currentApprovedBaselineVersion: brief.approvedVersionNumber ?? null,
  };

  const hasActiveFilters = Boolean(
    filterSearch || filterRole || filterEventType || filterReqId || filterChangeId || filterDateFrom || filterDateTo
  );

  return (
    <div className="space-y-5">
      {/* Persistent Project Activity Summary Strip */}
      <section
        aria-label="Project activity summary"
        className="grid grid-cols-2 divide-y divide-[var(--color-hairline)] rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] sm:grid-cols-4 lg:grid-cols-7 sm:divide-x sm:divide-y-0"
      >
        <div className="px-3.5 py-3">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Total Events
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-ink)] tabular-nums">
            {fallbackSummary.totalProjectEvents}
          </div>
        </div>
        <div className="px-3.5 py-3">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Versions
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-ink)] tabular-nums">
            {fallbackSummary.totalBriefVersions}
          </div>
        </div>
        <div className="px-3.5 py-3">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Req. Changes
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-accent)] tabular-nums">
            {fallbackSummary.totalRequirementChanges}
          </div>
        </div>
        <div className="px-3.5 py-3">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Client Actions
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-confirmed)] tabular-nums">
            {fallbackSummary.totalClientInteractions}
          </div>
        </div>
        <div className="px-3.5 py-3">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Scope Changes
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-lg font-semibold text-[var(--color-unclear)] tabular-nums">
            {fallbackSummary.totalScopeChanges}
          </div>
        </div>
        <div className="px-3.5 py-3">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Approved Baseline
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-sm font-semibold text-[var(--color-confirmed)] tabular-nums">
            {fallbackSummary.currentApprovedBaselineVersion
              ? `v${fallbackSummary.currentApprovedBaselineVersion}`
              : 'Draft'}
          </div>
        </div>
        <div className="px-3.5 py-3 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
            Latest Activity
          </div>
          <div
            className="mt-1 text-xs font-medium text-[var(--color-ink)] truncate"
            title={new Date(fallbackSummary.latestProjectActivity).toLocaleString()}
          >
            {formatRelativeTime(fallbackSummary.latestProjectActivity)}
          </div>
        </div>
      </section>

      {/* VERSIONS LIST + SAFE RESTORE */}
      {activeTab === 'versions' && (
        <div className="space-y-3.5">
          {[...brief.versions].reverse().map((ver) => {
            const isLatest = ver.versionNumber === latestVersionNum;
            const isBaseline = brief.approvedVersionNumber === ver.versionNumber;
            const itemCount = ver.itemsSnapshot?.length ?? brief.items.length;
            const newlyConfirmed = ver.changes.filter((c) => c.changeType === 'newly_confirmed');
            const conflicts = ver.changes.filter((c) => c.changeType === 'contradiction');
            const otherChanges = ver.changes.filter(
              (c) => c.changeType !== 'newly_confirmed' && c.changeType !== 'contradiction'
            );

            return (
              <article
                key={ver.versionId ?? ver.versionNumber}
                className={`rounded-xl border p-5 space-y-3 ${
                  isBaseline
                    ? 'border-emerald-300 bg-[var(--color-ivory-bright)]'
                    : 'border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-[var(--font-mono)] text-sm font-bold text-[var(--color-ink)]">
                        Version {ver.versionNumber}
                      </span>
                      {ver.versionId && (
                        <span className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                          {ver.versionId}
                        </span>
                      )}
                      <span aria-hidden="true" className="text-[var(--color-ink-subtle)]">·</span>
                      <span className="font-medium text-[var(--color-ink-muted)]">
                        {triggerLabel(ver.trigger)}
                      </span>
                      {isBaseline && (
                        <>
                          <span aria-hidden="true" className="text-[var(--color-ink-subtle)]">·</span>
                          <span className="inline-flex items-center gap-1 font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-confirmed)]">
                            <Lock className="h-3 w-3" /> Approved baseline
                          </span>
                        </>
                      )}
                      {isLatest && (
                        <>
                          <span aria-hidden="true" className="text-[var(--color-ink-subtle)]">·</span>
                          <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-accent)]">
                            Current
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--color-ink-subtle)]">
                      <span>
                        Actor: <strong className="text-[var(--color-ink-muted)]">{ver.actor || 'System'}</strong>
                        {ver.actorRole ? ` (${ACTOR_ROLE_LABELS[ver.actorRole] ?? ver.actorRole})` : ''}
                      </span>
                      {ver.previousVersionNumber ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-[var(--font-mono)]">
                            Previous: v{ver.previousVersionNumber}
                          </span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{itemCount} requirements captured</span>
                      <span aria-hidden="true">·</span>
                      <span title={new Date(ver.createdAt).toLocaleString()}>
                        {formatRelativeTime(ver.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {ver.versionNumber > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCompareA(ver.previousVersionNumber ?? ver.versionNumber - 1);
                          setCompareB(ver.versionNumber);
                          onChangeTab('compare');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]"
                      >
                        <GitCompareArrows className="h-3.5 w-3.5" />
                        Compare v{ver.previousVersionNumber ?? ver.versionNumber - 1}→v{ver.versionNumber}
                      </button>
                    )}
                    {!isLatest && (
                      <button
                        type="button"
                        onClick={() => handleOpenRestoreModal(ver)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:border-[var(--color-ink)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-sm text-[var(--color-ink)]">{ver.summary}</p>

                {newlyConfirmed.map((chg, idx) => (
                  <div
                    key={`nc-${idx}`}
                    className="grid gap-2 rounded-md border border-emerald-200 bg-[var(--color-confirmed-tint)] p-3 text-xs sm:grid-cols-[1fr_auto_1fr] sm:items-center"
                  >
                    <div>
                      <div className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">BEFORE</div>
                      <div className="font-semibold text-[var(--color-ink)]">
                        {chg.category}: {chg.previousLabel}
                      </div>
                    </div>
                    <ArrowRight className="hidden sm:block h-4 w-4 text-[var(--color-confirmed)]" />
                    <div>
                      <div className="font-[var(--font-mono)] text-[10px] text-[var(--color-confirmed)]">AFTER</div>
                      <div className="font-semibold text-emerald-950">{chg.newValue}</div>
                    </div>
                  </div>
                ))}

                {otherChanges.map((chg, idx) => (
                  <div
                    key={`chg-${idx}`}
                    className="rounded-md border border-[var(--color-hairline)] bg-white px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[var(--color-ink)]">{chg.category}:</span>{' '}
                    {chg.previousValue ? `${chg.previousValue} → ` : ''}
                    {chg.newValue}
                  </div>
                ))}

                {conflicts.map((chg, idx) => (
                  <div
                    key={`conf-${idx}`}
                    className="rounded-md border border-rose-300 bg-[var(--color-missing-tint)] px-3 py-2 text-xs text-rose-950"
                  >
                    <span className="font-semibold">{chg.category}:</span> {chg.newValue}
                  </div>
                ))}
              </article>
            );
          })}
        </div>
      )}

      {/* SIDE-BY-SIDE VERSION COMPARISON */}
      {activeTab === 'compare' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label htmlFor="compare-vA" className="font-semibold text-[var(--color-ink-muted)]">
                Left (Base):
              </label>
              <select
                id="compare-vA"
                value={compareA}
                onChange={(e) => setCompareA(Number(e.target.value))}
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink)]"
              >
                {brief.versions.map((v) => (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    Version {v.versionNumber} ({triggerLabel(v.trigger)})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  const prevA = compareA;
                  setCompareA(compareB);
                  setCompareB(prevA);
                }}
                aria-label="Swap comparison versions"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--color-hairline)] bg-white text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </button>

              <label htmlFor="compare-vB" className="font-semibold text-[var(--color-ink-muted)]">
                Right (Target):
              </label>
              <select
                id="compare-vB"
                value={compareB}
                onChange={(e) => setCompareB(Number(e.target.value))}
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink)]"
              >
                {brief.versions.map((v) => (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    Version {v.versionNumber} ({triggerLabel(v.trigger)})
                  </option>
                ))}
              </select>
            </div>

            {comparison && (
              <div className="flex flex-wrap items-center gap-3 font-[var(--font-mono)] text-[11px] tabular-nums">
                <span className="text-[var(--color-confirmed)] font-semibold">
                  +{comparison.summaryCounts.added} Added
                </span>
                <span className="text-[var(--color-missing)] font-semibold">
                  -{comparison.summaryCounts.removed} Removed
                </span>
                <span className="text-[var(--color-unclear)] font-semibold">
                  ~{comparison.summaryCounts.modified} Modified
                </span>
                <span className="text-[var(--color-ink-subtle)]">
                  {comparison.summaryCounts.unchanged} Unchanged
                </span>
              </div>
            )}
          </div>

          {compareLoading ? (
            <div className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-6 text-xs text-[var(--color-ink-muted)]">
              Loading side-by-side comparison…
            </div>
          ) : compareError ? (
            <div className="rounded-xl border border-rose-300 bg-[var(--color-missing-tint)] p-4 text-xs text-rose-950">
              {compareError}
            </div>
          ) : comparison ? (
            <div className="space-y-4">
              {/* Side-by-side Version Headers */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-3.5 text-xs">
                  <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                    Version {comparison.versionA.versionNumber} · {comparison.versionA.versionId}
                  </div>
                  <div className="mt-1 font-semibold text-[var(--color-ink)]">
                    {comparison.versionA.summary}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--color-ink-muted)]">
                    {comparison.versionA.actor} · {formatRelativeTime(comparison.versionA.createdAt)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--color-hairline-strong)] bg-white p-3.5 text-xs">
                  <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-accent)]">
                    Version {comparison.versionB.versionNumber} · {comparison.versionB.versionId}
                  </div>
                  <div className="mt-1 font-semibold text-[var(--color-ink)]">
                    {comparison.versionB.summary}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--color-ink-muted)]">
                    {comparison.versionB.actor} · {formatRelativeTime(comparison.versionB.createdAt)}
                  </div>
                </div>
              </div>

              {comparison.summaryCounts.totalChanges === 0 && (
                <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-5 text-xs text-[var(--color-ink-muted)]">
                  No requirement, deliverable, timeline, or budget differences between Version {compareA} and Version {compareB}.
                </div>
              )}

              {/* Timeline / Budget Confirmed Diffs */}
              {(comparison.timelineDiff.changed || comparison.budgetDiff.changed) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {comparison.timelineDiff.changed && (
                    <div className="rounded-lg border border-amber-300 bg-[var(--color-unclear-tint)] p-3.5 text-xs space-y-1">
                      <div className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-unclear)]">
                        Confirmed Timeline Changed
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-[var(--color-ink-muted)]">v{compareA}:</span>{' '}
                          {comparison.timelineDiff.before ?? 'Not confirmed'}
                        </div>
                        <div>
                          <span className="font-semibold text-[var(--color-ink)]">v{compareB}:</span>{' '}
                          {comparison.timelineDiff.after ?? 'Not confirmed'}
                        </div>
                      </div>
                    </div>
                  )}
                  {comparison.budgetDiff.changed && (
                    <div className="rounded-lg border border-amber-300 bg-[var(--color-unclear-tint)] p-3.5 text-xs space-y-1">
                      <div className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-unclear)]">
                        Confirmed Budget Changed
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-[var(--color-ink-muted)]">v{compareA}:</span>{' '}
                          {comparison.budgetDiff.before ?? 'Not confirmed'}
                        </div>
                        <div>
                          <span className="font-semibold text-[var(--color-ink)]">v{compareB}:</span>{' '}
                          {comparison.budgetDiff.after ?? 'Not confirmed'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Added (Green) */}
              {comparison.added.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--color-confirmed)] font-[var(--font-sans)]">
                    Added requirements ({comparison.added.length})
                  </h3>
                  {comparison.added.map((diff) => (
                    <div
                      key={`add-${diff.key}`}
                      className="grid gap-3 rounded-lg border border-emerald-300 bg-[var(--color-confirmed-tint)] p-3.5 text-xs sm:grid-cols-2"
                    >
                      <div className="text-[var(--color-ink-subtle)] italic">
                        Not present in v{compareA}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-emerald-950">{diff.category}</span>
                          <span className="font-[var(--font-mono)] text-[10px] font-semibold text-[var(--color-confirmed)]">
                            ADDED · {diff.after ? statusDisplay(diff.after) : ''}
                          </span>
                        </div>
                        <p className="text-[var(--color-ink)]">{diff.after?.value}</p>
                        {diff.after?.sourceQuote && (
                          <p className="italic text-emerald-900">&ldquo;{diff.after.sourceQuote}&rdquo;</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Removed (Red) */}
              {comparison.removed.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--color-missing)] font-[var(--font-sans)]">
                    Removed requirements ({comparison.removed.length})
                  </h3>
                  {comparison.removed.map((diff) => (
                    <div
                      key={`rem-${diff.key}`}
                      className="grid gap-3 rounded-lg border border-rose-300 bg-[var(--color-missing-tint)] p-3.5 text-xs sm:grid-cols-2"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-rose-950">{diff.category}</span>
                          <span className="font-[var(--font-mono)] text-[10px] font-semibold text-[var(--color-missing)]">
                            REMOVED · {diff.before ? statusDisplay(diff.before) : ''}
                          </span>
                        </div>
                        <p className="line-through text-[var(--color-ink-muted)]">{diff.before?.value}</p>
                      </div>
                      <div className="text-[var(--color-ink-subtle)] italic">
                        Removed in v{compareB}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Modified (Yellow/Amber) */}
              {comparison.modified.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--color-unclear)] font-[var(--font-sans)]">
                    Modified requirements ({comparison.modified.length})
                  </h3>
                  {comparison.modified.map((diff) => (
                    <div
                      key={`mod-${diff.key}`}
                      className="rounded-lg border border-amber-300 bg-[var(--color-unclear-tint)] p-4 text-xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--color-ink)]">{diff.category}</span>
                        <div className="flex flex-wrap items-center gap-2 font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-unclear)]">
                          {diff.statusChanged && <span>Status changed</span>}
                          {diff.valueChanged && <span>Description changed</span>}
                          {diff.quoteChanged && <span>Evidence quote changed</span>}
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-md border border-amber-200 bg-white/85 p-3 space-y-1">
                          <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                            v{compareA} · {diff.before ? statusDisplay(diff.before) : ''}
                          </div>
                          <p className="text-[var(--color-ink-muted)]">{diff.before?.value}</p>
                          {diff.before?.sourceQuote && (
                            <p className="italic text-[var(--color-ink-subtle)]">
                              &ldquo;{diff.before.sourceQuote}&rdquo;
                            </p>
                          )}
                        </div>
                        <div className="rounded-md border border-amber-300 bg-white p-3 space-y-1">
                          <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-unclear)]">
                            v{compareB} · {diff.after ? statusDisplay(diff.after) : ''}
                          </div>
                          <p className="font-medium text-[var(--color-ink)]">{diff.after?.value}</p>
                          {diff.after?.sourceQuote && (
                            <p className="italic text-emerald-900">
                              &ldquo;{diff.after.sourceQuote}&rdquo;
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Deliverables Diff */}
              {(comparison.deliverables.added.length > 0 ||
                comparison.deliverables.removed.length > 0 ||
                comparison.deliverables.modified.length > 0) && (
                <div className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4 text-xs space-y-2">
                  <h3 className="font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                    Deliverable changes ({comparison.summaryCounts.deliverablesChanged})
                  </h3>
                  <div className="space-y-1.5">
                    {comparison.deliverables.added.map((d) => (
                      <div key={`da-${d.name}`} className="text-[var(--color-confirmed)]">
                        + Added deliverable: <strong>{d.name}</strong>
                      </div>
                    ))}
                    {comparison.deliverables.removed.map((d) => (
                      <div key={`dr-${d.name}`} className="text-[var(--color-missing)]">
                        - Removed deliverable: <strong>{d.name}</strong>
                      </div>
                    ))}
                    {comparison.deliverables.modified.map((d) => (
                      <div key={`dm-${d.name}`} className="text-[var(--color-unclear)]">
                        ~ Modified deliverable: <strong>{d.name}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Unchanged (Grey Collapsible) */}
              {comparison.unchanged.length > 0 && (
                <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
                  <button
                    type="button"
                    onClick={() => setShowUnchanged((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                  >
                    <span>Unchanged requirements ({comparison.unchanged.length})</span>
                    {showUnchanged ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {showUnchanged && (
                    <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
                      {comparison.unchanged.map((diff) => (
                        <div key={`unc-${diff.key}`} className="grid gap-3 px-4 py-2.5 text-xs text-[var(--color-ink-muted)] sm:grid-cols-2">
                          <div>
                            <span className="font-semibold text-[var(--color-ink)]">{diff.category}:</span>{' '}
                            {diff.before?.value}
                          </div>
                          <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)] sm:text-right">
                            {diff.after ? statusDisplay(diff.after) : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* IMMUTABLE AUDIT TIMELINE WITH SEARCH & MULTI-FILTERS */}
      {activeTab === 'audit' && (
        <section className="space-y-4">
          <div className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
                <Filter className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                Filter immutable audit log
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[var(--color-ink-subtle)]">
                <span className="tabular-nums">
                  Showing {auditEvents.length} events
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterSearch('');
                      setFilterRole('');
                      setFilterEventType('');
                      setFilterReqId('');
                      setFilterChangeId('');
                      setFilterDateFrom('');
                      setFilterDateTo('');
                    }}
                    className="font-semibold text-[var(--color-accent)] hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--color-ink-subtle)]" />
                <input
                  type="text"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  placeholder="Search events, quotes, actor…"
                  aria-label="Search audit events"
                  className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>

              <select
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value)}
                aria-label="Filter by actor role"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All actor roles</option>
                <option value="developer">Developer</option>
                <option value="client">Client</option>
                <option value="ai_system">AI System</option>
                <option value="verification_system">Verification Engine</option>
              </select>

              <select
                value={filterEventType}
                onChange={(e) => setFilterEventType(e.target.value)}
                aria-label="Filter by event type"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All event types</option>
                {AUDIT_EVENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                value={filterReqId}
                onChange={(e) => setFilterReqId(e.target.value)}
                aria-label="Filter by requirement"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All requirements</option>
                {brief.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.category}: {it.value.slice(0, 36)}
                  </option>
                ))}
              </select>

              <select
                value={filterChangeId}
                onChange={(e) => setFilterChangeId(e.target.value)}
                aria-label="Filter by scope change"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All scope changes</option>
                {(brief.changeRequests ?? []).map((chg) => (
                  <option key={chg.id} value={chg.id}>
                    {chg.requestedFeature}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={(e) => setFilterDateFrom(e.target.value)}
                  aria-label="Date from"
                  className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2 py-1.5 text-[11px]"
                />
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={(e) => setFilterDateTo(e.target.value)}
                  aria-label="Date to"
                  className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2 py-1.5 text-[11px]"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[var(--color-ink-subtle)]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--color-confirmed)]" />
            <span>
              Append-only audit log — UTC timestamps and actor roles are enforced server-side. Historical entries cannot be edited or deleted.
            </span>
          </div>

          {auditLoading && auditEvents.length === 0 ? (
            <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-6 text-xs text-[var(--color-ink-muted)]">
              Loading immutable audit trail…
            </div>
          ) : auditEvents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-8 text-center">
              <History className="mx-auto h-6 w-6 text-[var(--color-ink-subtle)]" />
              <p className="mt-2 text-sm font-semibold text-[var(--color-ink)]">
                No audit events match your current filters
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-hairline)] rounded-xl border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
              {auditEvents.map((ev) => (
                <article key={ev.id} className="p-4 text-xs space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-accent)]">
                          {(ev.eventType ?? ev.stage).replace(/_/g, ' ')}
                        </span>
                        <span aria-hidden="true" className="text-[var(--color-ink-subtle)]">·</span>
                        <span className="font-semibold text-[var(--color-ink)]">{ev.title}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--color-ink-subtle)]">
                        <span>
                          Actor: <strong className="text-[var(--color-ink-muted)]">{ev.actor || ev.source}</strong>
                          {ev.actorRole ? ` (${ACTOR_ROLE_LABELS[ev.actorRole] ?? ev.actorRole})` : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Target: {ev.requirementAffected}</span>
                        {ev.versionId && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-[var(--font-mono)]">{ev.versionId}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-[var(--font-mono)] text-[10px]">{ev.id}</span>
                      </div>
                    </div>
                    <span
                      className="inline-flex items-center gap-1 font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)] shrink-0"
                      title={new Date(ev.timestamp).toLocaleString()}
                    >
                      <Clock className="h-3 w-3" />
                      {new Date(ev.timestamp).toLocaleString()}
                    </span>
                  </div>

                  {(ev.beforeText || ev.afterText) && (
                    <div className="grid gap-2 rounded-md border border-[var(--color-hairline)] bg-white p-2.5 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                      <div>
                        <div className="font-[var(--font-mono)] text-[9px] text-[var(--color-ink-subtle)]">BEFORE</div>
                        <div className="text-[var(--color-ink-muted)]">{ev.beforeText || '—'}</div>
                      </div>
                      <ArrowRight className="hidden sm:block h-3.5 w-3.5 text-[var(--color-ink-subtle)]" />
                      <div>
                        <div className="font-[var(--font-mono)] text-[9px] text-[var(--color-confirmed)]">AFTER</div>
                        <div className="font-medium text-[var(--color-ink)]">{ev.afterText || '—'}</div>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SAFE RESTORE CONFIRMATION MODAL */}
      {restoreTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-4 backdrop-blur-[2px]"
          onClick={() => !restoring && setRestoreTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-version-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                  Safe Non-Destructive Restore
                </div>
                <h2
                  id="restore-version-title"
                  className="mt-1 text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]"
                >
                  Restore Version {restoreTarget.versionNumber} as Version {latestVersionNum + 1}?
                </h2>
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                aria-label="Close restore confirmation"
                className="rounded-md p-1 text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[var(--color-hairline)] bg-white p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Target Version</span>
                <span className="font-[var(--font-mono)] font-semibold text-[var(--color-ink)]">
                  v{restoreTarget.versionNumber} ({restoreTarget.versionId ?? `v${restoreTarget.versionNumber}`})
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Created</span>
                <span className="text-[var(--color-ink)]">
                  {new Date(restoreTarget.createdAt).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-ink-subtle)]">Captured Summary</span>
                <span className="text-right text-[var(--color-ink-muted)] max-w-[65%]">
                  {restoreTarget.summary}
                </span>
              </div>
            </div>

            {restorePreviewLoading ? (
              <div className="text-xs text-[var(--color-ink-subtle)]">
                Calculating requirement differences against current Version {latestVersionNum}…
              </div>
            ) : restorePreview ? (
              <div className="rounded-lg border border-amber-200 bg-[var(--color-unclear-tint)] p-3.5 text-xs space-y-1.5">
                <div className="font-semibold text-amber-950">
                  Changes that will be applied in new Version {latestVersionNum + 1}:
                </div>
                {restorePreview.summaryCounts.totalChanges === 0 ? (
                  <p className="text-amber-900">
                    Snapshot matches current requirements; restoring records an explicit restore checkpoint.
                  </p>
                ) : (
                  <ul className="list-disc pl-4 space-y-0.5 text-amber-950">
                    {restorePreview.added.length > 0 && (
                      <li>
                        Re-adds {restorePreview.added.length}:{' '}
                        {restorePreview.added.map((d) => d.category).join(', ')}
                      </li>
                    )}
                    {restorePreview.removed.length > 0 && (
                      <li>
                        Reverts/removes {restorePreview.removed.length} newer item(s):{' '}
                        {restorePreview.removed.map((d) => d.category).join(', ')}
                      </li>
                    )}
                    {restorePreview.modified.length > 0 && (
                      <li>
                        Updates {restorePreview.modified.length} requirement(s):{' '}
                        {restorePreview.modified.map((d) => d.category).join(', ')}
                      </li>
                    )}
                  </ul>
                )}
              </div>
            ) : null}

            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3.5 py-2.5 text-xs text-emerald-950">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-confirmed)]" />
              <span>
                Historical versions v1–v{latestVersionNum} remain preserved.
                {brief.approvedVersionNumber
                  ? ` Immutable approved baseline v${brief.approvedVersionNumber} stays intact — client re-approval will be required if restored scope alters approved baseline.`
                  : ' No historical data is ever overwritten.'}
              </span>
            </div>

            {brief.approvedVersionNumber && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-[11px] text-[var(--color-ink-muted)]">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-unclear)]" />
                <span>
                  Client approval will not be silently rewritten; you can send the restored version back through Client Portal sign-off.
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestoreTarget(null)}
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-4 py-2 text-xs font-semibold text-[var(--color-ink)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={handleConfirmRestore}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-ink)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {restoring ? 'Restoring…' : `Confirm Restore as v${latestVersionNum + 1}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
