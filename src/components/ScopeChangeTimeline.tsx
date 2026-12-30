import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  GitBranch,
  GitCompareArrows,
  History,
  X,
} from 'lucide-react';
import type { ApprovedSnapshot, BriefRecord, ScopeTimelineStage } from '../../shared/types.js';
import { formatRelativeTime } from '../utils/safety.js';

interface ScopeChangeTimelineProps {
  brief: BriefRecord;
}

const LIFECYCLE_MILESTONES: Array<{ key: ScopeTimelineStage[]; label: string }> = [
  { key: ['initial_request', 'scope_approved'], label: 'Original Approval' },
  { key: ['change_requested'], label: 'New Request' },
  { key: ['scope_analyzed'], label: 'Classified' },
  { key: ['impact_reviewed'], label: 'Dev Estimate' },
  { key: ['change_clarification', 'client_clarification'], label: 'Clarification' },
  { key: ['change_proposed', 'alternative_proposed'], label: 'Proposed' },
  {
    key: ['change_approved', 'change_rejected', 'client_change_approved', 'client_change_rejected'],
    label: 'Decision',
  },
  { key: ['baseline_updated'], label: 'Baseline Updated' },
];

export function ScopeChangeTimeline({ brief }: ScopeChangeTimelineProps) {
  const [inspectSnapshot, setInspectSnapshot] = useState<ApprovedSnapshot | null>(null);
  const comparableVersions = useMemo(
    () => brief.versions.filter((v) => Array.isArray(v.itemsSnapshot) && v.itemsSnapshot.length > 0),
    [brief.versions]
  );
  const [verA, setVerA] = useState<number>(
    comparableVersions.length >= 2
      ? comparableVersions[comparableVersions.length - 2].versionNumber
      : comparableVersions[0]?.versionNumber ?? 1
  );
  const [verB, setVerB] = useState<number>(
    comparableVersions[comparableVersions.length - 1]?.versionNumber ?? 1
  );

  const versionDiff = useMemo(() => {
    const a = comparableVersions.find((v) => v.versionNumber === verA)?.itemsSnapshot ?? [];
    const b = comparableVersions.find((v) => v.versionNumber === verB)?.itemsSnapshot ?? [];
    if (a.length === 0 || b.length === 0 || verA === verB) return null;

    const mapA = new Map(a.map((it) => [it.categoryKey, it]));
    const mapB = new Map(b.map((it) => [it.categoryKey, it]));

    const added = b.filter((it) => !mapA.has(it.categoryKey));
    const removed = a.filter((it) => !mapB.has(it.categoryKey));
    const modified = b
      .filter((it) => {
        const prev = mapA.get(it.categoryKey);
        return prev && (prev.value !== it.value || prev.label !== it.label);
      })
      .map((it) => ({ before: mapA.get(it.categoryKey)!, after: it }));

    return { added, removed, modified };
  }, [comparableVersions, verA, verB]);

  const events = [...(brief.scopeEvents ?? [])].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const snapshots = brief.approvedHistory ?? [];
  const reachedStages = new Set(events.map((e) => e.stage));

  return (
    <div className="space-y-6">
      {/* Horizontal Lifecycle Milestone Strip */}
      <div className="overflow-x-auto rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4">
        <div className="flex min-w-[740px] items-center justify-between gap-2">
          {LIFECYCLE_MILESTONES.map((step, idx) => {
            const done = step.key.some((k) => reachedStages.has(k));
            return (
              <div key={step.label} className="flex flex-1 items-center gap-2">
                <div className="flex flex-col items-start gap-1">
                  <div
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold font-[var(--font-mono)] ${
                      done
                        ? 'bg-[var(--color-confirmed)] text-white'
                        : 'border border-[var(--color-hairline-strong)] bg-white text-[var(--color-ink-subtle)]'
                    }`}
                  >
                    {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                  </div>
                  <span
                    className={`text-[10px] font-semibold whitespace-nowrap ${
                      done ? 'text-[var(--color-ink)]' : 'text-[var(--color-ink-subtle)]'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
                {idx < LIFECYCLE_MILESTONES.length - 1 && (
                  <div
                    className={`h-px flex-1 ${
                      done ? 'bg-[var(--color-confirmed)]' : 'bg-[var(--color-hairline)]'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Immutable Approved Baseline Snapshots */}
      {snapshots.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)]">
            <GitBranch className="h-3.5 w-3.5 text-[var(--color-confirmed)]" />
            Immutable approved baseline snapshots ({snapshots.length})
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {snapshots.map((snap, idx) => (
              <div
                key={`${snap.versionNumber}-${idx}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--color-ink)] truncate">
                    {snap.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                    {snap.versionId ?? `v${snap.versionNumber}`} ·{' '}
                    {snap.items.filter((i) => i.label === 'confirmed').length} confirmed ·{' '}
                    {snap.approvedBy ? `${snap.approvedBy} · ` : ''}
                    {formatRelativeTime(snap.approvedAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectSnapshot(snap)}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--color-confirmed)] hover:bg-emerald-50 whitespace-nowrap shrink-0"
                >
                  <Eye className="h-3 w-3" />
                  Inspect
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Visual Two-Version Comparison Diff */}
      {comparableVersions.length >= 2 && (
        <section className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
              <GitCompareArrows className="h-4 w-4 text-[var(--color-accent)]" />
              Compare brief versions
            </div>
            <div className="flex items-center gap-2 text-xs">
              <select
                value={verA}
                onChange={(e) => setVerA(Number(e.target.value))}
                aria-label="Select earlier version"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1 text-xs"
              >
                {comparableVersions.map((v) => (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    v{v.versionNumber}
                  </option>
                ))}
              </select>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--color-ink-subtle)]" />
              <select
                value={verB}
                onChange={(e) => setVerB(Number(e.target.value))}
                aria-label="Select later version"
                className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1 text-xs"
              >
                {comparableVersions.map((v) => (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    v{v.versionNumber}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!versionDiff ? (
            <p className="text-xs text-[var(--color-ink-subtle)]">
              Select two different versions to compare added, removed, and modified requirements.
            </p>
          ) : versionDiff.added.length === 0 &&
            versionDiff.removed.length === 0 &&
            versionDiff.modified.length === 0 ? (
            <p className="text-xs text-[var(--color-ink-muted)]">
              No requirement differences between v{verA} and v{verB}.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {versionDiff.added.map((it) => (
                <div
                  key={`add-${it.id}`}
                  className="rounded-md border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3 py-2"
                >
                  <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-confirmed)]">
                    Added · {it.category}
                  </span>
                  <div className="mt-0.5 text-[var(--color-ink)]">{it.value}</div>
                </div>
              ))}
              {versionDiff.removed.map((it) => (
                <div
                  key={`rem-${it.id}`}
                  className="rounded-md border border-rose-200 bg-[var(--color-missing-tint)] px-3 py-2"
                >
                  <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-missing)]">
                    Removed · {it.category}
                  </span>
                  <div className="mt-0.5 line-through text-[var(--color-ink-muted)]">{it.value}</div>
                </div>
              ))}
              {versionDiff.modified.map(({ before, after }) => (
                <div
                  key={`mod-${after.id}`}
                  className="rounded-md border border-amber-200 bg-[var(--color-unclear-tint)] px-3 py-2 space-y-1"
                >
                  <span className="font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-unclear)]">
                    Modified · {after.category}
                  </span>
                  <div className="grid gap-1 sm:grid-cols-2">
                    <div className="text-[var(--color-ink-muted)]">
                      <span className="font-semibold">v{verA} ({before.label}):</span> {before.value}
                    </div>
                    <div className="text-[var(--color-ink)]">
                      <span className="font-semibold">v{verB} ({after.label}):</span> {after.value}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Chronological Lifecycle Events */}
      {events.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-8 text-center">
          <History className="mx-auto h-6 w-6 text-[var(--color-ink-subtle)]" />
          <p className="mt-2 text-sm font-semibold text-[var(--color-ink)]">
            No scope lifecycle events recorded yet
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            Approve this brief in Client Portal or analyze a change request in Scope Guard to populate the timeline.
          </p>
        </div>
      ) : (
        <ol className="relative space-y-3 border-l border-[var(--color-hairline-strong)] pl-5">
          {[...events].reverse().map((ev) => {
            const isGreen =
              ev.stage === 'scope_approved' ||
              ev.stage === 'change_approved' ||
              ev.stage === 'client_change_approved' ||
              ev.stage === 'baseline_updated';
            const isRed =
              ev.stage === 'change_rejected' || ev.stage === 'client_change_rejected';
            const isAmber =
              ev.stage === 'change_requested' ||
              ev.stage === 'change_clarification' ||
              ev.stage === 'change_proposed' ||
              ev.stage === 'alternative_proposed';

            return (
              <li
                key={ev.id}
                className="relative rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-4 text-xs"
              >
                <span
                  aria-hidden="true"
                  className={`absolute -left-[25px] top-4 h-2.5 w-2.5 rounded-full border-2 border-[var(--color-ivory)] ${
                    isGreen
                      ? 'bg-[var(--color-confirmed)]'
                      : isRed
                        ? 'bg-[var(--color-missing)]'
                        : isAmber
                          ? 'bg-[var(--color-unclear)]'
                          : 'bg-[var(--color-accent)]'
                  }`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--color-ink)] text-sm">{ev.title}</span>
                  <span className="inline-flex items-center gap-1 font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                    <Clock className="h-3 w-3" />
                    {formatRelativeTime(ev.timestamp)}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--color-ink-subtle)]">
                  {ev.actor && (
                    <>
                      <span className="font-semibold text-[var(--color-ink)]">Actor: {ev.actor}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>Source: {ev.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>Requirement: {ev.requirementAffected}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[var(--color-ink-muted)]">
                    Status: {ev.approvalStatus}
                  </span>
                </div>

                {(ev.beforeText || ev.afterText) && (
                  <div className="mt-2.5 grid gap-2 rounded-md border border-[var(--color-hairline)] bg-white p-2.5 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                    <div>
                      <div className="font-[var(--font-mono)] text-[9px] text-[var(--color-ink-subtle)]">
                        BEFORE
                      </div>
                      <div className="text-[var(--color-ink-muted)]">{ev.beforeText || '—'}</div>
                    </div>
                    <ArrowRight className="hidden sm:block h-3.5 w-3.5 text-[var(--color-ink-subtle)]" />
                    <div>
                      <div className="font-[var(--font-mono)] text-[9px] text-[var(--color-confirmed)]">
                        AFTER
                      </div>
                      <div className="font-medium text-[var(--color-ink)]">{ev.afterText || '—'}</div>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {/* Read-Only Approved Snapshot Inspector Modal */}
      {inspectSnapshot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4"
          onClick={() => setInspectSnapshot(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[84vh] w-full max-w-[640px] flex-col rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-6 py-4">
              <div>
                <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-confirmed)]">
                  Immutable Approved Snapshot · {inspectSnapshot.versionId ?? `v${inspectSnapshot.versionNumber}`}
                </div>
                <h3 className="text-lg font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
                  {inspectSnapshot.label}
                </h3>
                <p className="text-[11px] text-[var(--color-ink-muted)]">
                  Approved by {inspectSnapshot.approvedBy ?? 'Project Sign-off'} ·{' '}
                  {new Date(inspectSnapshot.approvedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSnapshot(null)}
                aria-label="Close snapshot viewer"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--color-hairline)] bg-white p-3">
                <div>
                  <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
                    Approved Timeline
                  </div>
                  <div className="font-medium text-[var(--color-ink)]">
                    {inspectSnapshot.timeline || 'Not specified'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-[var(--font-mono)] uppercase text-[var(--color-ink-subtle)]">
                    Approved Budget
                  </div>
                  <div className="font-medium text-[var(--color-ink)]">
                    {inspectSnapshot.budget || 'Not specified'}
                  </div>
                </div>
              </div>
              <div>
                <div className="font-semibold text-[var(--color-ink)] mb-1.5">
                  Approved requirements ({inspectSnapshot.items.filter((i) => i.label === 'confirmed').length})
                </div>
                <ul className="space-y-1.5">
                  {inspectSnapshot.items
                    .filter((i) => i.label === 'confirmed')
                    .map((it) => (
                      <li
                        key={it.id}
                        className="rounded-md border border-emerald-200 bg-[var(--color-confirmed-tint)] px-3 py-2"
                      >
                        <div className="font-semibold text-[var(--color-ink)]">{it.category}</div>
                        <div className="text-[var(--color-ink-muted)]">{it.value}</div>
                        {it.sourceQuote && (
                          <div className="mt-0.5 italic text-emerald-900">
                            &ldquo;{it.sourceQuote}&rdquo;
                          </div>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-[var(--color-ink)] mb-1.5">
                  Deliverables ({inspectSnapshot.deliverables.length})
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[var(--color-ink-muted)]">
                  {inspectSnapshot.deliverables.map((d) => (
                    <li key={d.id}>
                      <span className="font-medium text-[var(--color-ink)]">{d.name}</span> — {d.description}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
