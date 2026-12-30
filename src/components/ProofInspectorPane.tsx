import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  GitCompareArrows,
  Pencil,
  Quote,
  Radar,
  Trash2,
} from 'lucide-react';
import type { BriefItem, BriefLabel, BriefRecord, UpdateItemRequest } from '../../shared/types.js';
import { computeClarityScore, whyQuestionMatters } from '../utils/clarity.js';

interface ProofInspectorPaneProps {
  brief: BriefRecord;
  activeItemId: string | null;
  proofMode: boolean;
  onSelectItem: (itemId: string) => void;
  onSaveItemEdit: (itemId: string, patch: UpdateItemRequest) => Promise<void>;
  onRemoveItem?: (itemId: string) => Promise<void>;
  onJumpToQuestions: () => void;
  onOpenReply: () => void;
}

export function ProofInspectorPane({
  brief,
  activeItemId,
  onSelectItem,
  onSaveItemEdit,
  onRemoveItem,
  onJumpToQuestions,
  onOpenReply,
}: ProofInspectorPaneProps) {
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [inlineEditOpen, setInlineEditOpen] = useState(false);
  const [valueDraft, setValueDraft] = useState('');
  const [quoteDraft, setQuoteDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState<BriefLabel>('unclear');

  const clarity = useMemo(() => computeClarityScore(brief), [brief]);
  const activeItem: BriefItem | null = useMemo(
    () => brief.items.find((i) => i.id === activeItemId) ?? null,
    [brief.items, activeItemId]
  );

  const conflicts = useMemo(
    () => brief.items.filter((i) => Boolean(i.contradiction)),
    [brief.items]
  );
  const activeConflicts = conflicts.filter((i) => !i.contradiction?.resolved);

  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clarity.overall / 100) * circumference;
  const ringColor =
    clarity.overall >= 75
      ? '#047857'
      : clarity.overall >= 45
        ? '#1D4ED8'
        : '#B45309';

  const startQuickEdit = (item: BriefItem) => {
    setValueDraft(item.value);
    setQuoteDraft(item.sourceQuote ?? '');
    setLabelDraft(item.label);
    setInlineEditOpen(true);
  };

  const saveQuickEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    await onSaveItemEdit(activeItem.id, {
      value: valueDraft.trim(),
      sourceQuote: quoteDraft.trim() || null,
      label: labelDraft,
    });
    setInlineEditOpen(false);
  };

  return (
    <aside className="flex h-full flex-col overflow-y-auto border-l border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-4 space-y-5">
      {/* Layer 3 header + Clarity Ring */}
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
              Layer 3 · Inspector
            </div>
            <h3 className="mt-0.5 text-[13px] font-semibold font-[var(--font-sans)] text-[var(--color-ink)]">
              Project Clarity
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--color-ink-subtle)]">
              Evidence-weighted heuristic
            </p>
          </div>
          <div className="relative flex h-14 w-14 items-center justify-center shrink-0">
            <svg className="h-14 w-14 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r={radius} fill="none" stroke="var(--color-ivory-muted)" strokeWidth="5" />
              <circle
                cx="32"
                cy="32"
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-500"
              />
            </svg>
            <span className="absolute font-[var(--font-mono)] text-xs font-bold text-[var(--color-ink)] tabular-nums">
              {clarity.overall}%
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          {clarity.dimensions.map((dim) => (
            <button
              key={dim.key}
              type="button"
              onClick={() => {
                if (dim.relatedItemId) onSelectItem(dim.relatedItemId);
              }}
              className="w-full text-left group rounded"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--color-ink-muted)] group-hover:text-[var(--color-accent)]">
                  {dim.label}
                </span>
                <span className="font-[var(--font-mono)] text-[var(--color-ink-subtle)] tabular-nums">
                  {dim.score}%
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--color-ivory-muted)]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    dim.status === 'strong'
                      ? 'bg-[var(--color-confirmed)]'
                      : dim.status === 'partial'
                        ? 'bg-[var(--color-accent)]'
                        : 'bg-[var(--color-hairline-strong)]'
                  }`}
                  style={{ width: `${Math.max(dim.score, 2)}%` }}
                />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Active Requirement Intelligence Readout */}
      <section className="border-t border-[var(--color-hairline)] pt-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold font-[var(--font-sans)] text-[var(--color-ink)]">
            Selected requirement
          </h3>
          {activeItem && !inlineEditOpen && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => startQuickEdit(activeItem)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-accent)] hover:underline"
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
              {onRemoveItem && brief.items.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveItem(activeItem.id)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ink-subtle)] hover:text-[var(--color-missing)]"
                >
                  <Trash2 className="h-3 w-3" /> Remove
                </button>
              )}
            </div>
          )}
        </div>

        {!activeItem ? (
          <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-white p-3.5 text-xs leading-relaxed text-[var(--color-ink-subtle)]">
            Select any node on the Clarity Canvas or any highlighted quote to inspect verification proof.
          </div>
        ) : inlineEditOpen ? (
          <form onSubmit={saveQuickEdit} className="space-y-2.5 rounded-lg border border-[var(--color-hairline-strong)] bg-white p-3">
            <div>
              <label className="text-[11px] font-medium text-[var(--color-ink-muted)]">Extracted claim</label>
              <input
                type="text"
                value={valueDraft}
                onChange={(e) => setValueDraft(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[var(--color-ink-muted)]">Exact source quote</label>
              <input
                type="text"
                value={quoteDraft}
                onChange={(e) => setQuoteDraft(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[var(--color-ink-muted)]">Status</label>
              <select
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value as BriefLabel)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory)] px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
              >
                <option value="confirmed">Verified (Confirmed)</option>
                <option value="unclear">Unclear</option>
                <option value="missing">Missing</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setInlineEditOpen(false)}
                className="text-[11px] text-[var(--color-ink-muted)] hover:underline"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-[var(--color-accent)] px-3 py-1 text-[11px] font-semibold text-white"
              >
                Re-verify
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3 rounded-lg border border-[var(--color-hairline)] bg-white p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--color-ink)]">{activeItem.category}</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  activeItem.contradiction && !activeItem.contradiction.resolved
                    ? 'text-[var(--color-missing)]'
                    : activeItem.label === 'confirmed'
                      ? 'text-[var(--color-confirmed)]'
                      : activeItem.label === 'unclear'
                        ? 'text-[var(--color-unclear)]'
                        : 'text-[var(--color-missing)]'
                }`}
              >
                {activeItem.contradiction && !activeItem.contradiction.resolved ? (
                  <><GitCompareArrows className="h-3.5 w-3.5" /> CONFLICT</>
                ) : activeItem.label === 'confirmed' ? (
                  <><CheckCircle2 className="h-3.5 w-3.5" /> CONFIRMED</>
                ) : activeItem.label === 'unclear' ? (
                  <><AlertCircle className="h-3.5 w-3.5" /> UNCLEAR</>
                ) : (
                  <><CircleDashed className="h-3.5 w-3.5" /> MISSING</>
                )}
              </span>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
                  {activeItem.editedByUser ? 'Human-edited description' : 'Requirement description'}
                </div>
                {typeof activeItem.confidenceScore === 'number' && (
                  <span
                    className="font-[var(--font-mono)] text-[9.5px] uppercase text-[var(--color-accent)] tabular-nums"
                    title="Calibrated deterministic verification match score (0–1)"
                  >
                    Match {activeItem.confidenceScore.toFixed(2)}
                  </span>
                )}
              </div>
              <div className="mt-1 font-medium text-[var(--color-ink)]">
                {activeItem.description || activeItem.value}
              </div>
            </div>

            <div>
              <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)] flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1">
                  <Quote className="h-2.5 w-2.5" /> Supporting quote
                </span>
                {activeItem.sourceMessageId && (
                  <span className="font-[var(--font-mono)] text-[9px] text-[var(--color-ink-subtle)]">
                    {activeItem.sourceMessageId}
                  </span>
                )}
              </div>
              {activeItem.sourceQuote ? (
                <p
                  className={`mt-1 rounded-md border px-2.5 py-2 text-[var(--color-ink)] ${
                    activeItem.quoteVerified
                      ? 'border-emerald-200 bg-[var(--color-confirmed-tint)]'
                      : 'border-amber-200 bg-[var(--color-unclear-tint)]'
                  }`}
                >
                  &ldquo;{activeItem.sourceQuote}&rdquo;
                </p>
              ) : (
                <p className="mt-1 italic text-[var(--color-ink-subtle)]">No matching quote in client text.</p>
              )}
            </div>

            {activeItem.originalClientMessage && (
              <div className="border-t border-[var(--color-hairline)] pt-2.5">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
                  Original client message
                </div>
                <p className="mt-1 line-clamp-3 rounded bg-[var(--color-ivory)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
                  {activeItem.originalClientMessage}
                </p>
              </div>
            )}

            <div className="border-t border-[var(--color-hairline)] pt-2.5">
              <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
                Verification explanation
              </div>
              <p className="mt-1 leading-snug text-[var(--color-ink-muted)]">
                {activeItem.verificationExplanation ||
                  activeItem.confidenceExplanation ||
                  (activeItem.contradiction && !activeItem.contradiction.resolved
                    ? 'CONFLICT — two verbatim quotes disagree.'
                    : activeItem.quoteVerified && activeItem.label === 'confirmed'
                      ? 'Exact substring matched in source with zero vague terms.'
                      : activeItem.downgradeReason
                        ? activeItem.downgradeReason
                        : 'Never mentioned in client text — held as MISSING.')}
              </p>
            </div>

            {activeItem.missingInformation && activeItem.label !== 'confirmed' && (
              <div className="border-t border-[var(--color-hairline)] pt-2.5">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-unclear)]">
                  Missing information
                </div>
                <p className="mt-1 text-[11px] leading-snug text-[var(--color-ink-muted)]">
                  {activeItem.missingInformation}
                </p>
              </div>
            )}

            {(activeItem.relatedContradictions ?? []).length > 0 && (
              <div className="border-t border-[var(--color-hairline)] pt-2.5">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-missing)]">
                  Related contradictions
                </div>
                <ul className="mt-1 space-y-1 text-[11px] text-rose-950">
                  {activeItem.relatedContradictions!.map((note, idx) => (
                    <li key={idx} className="rounded bg-[var(--color-missing-tint)] px-2 py-1">
                      {note}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(activeItem.previousEvidence ?? []).length > 0 && (
              <div className="border-t border-[var(--color-hairline)] pt-2.5">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
                  Previous evidence ({activeItem.previousEvidence!.length})
                </div>
                <ul className="mt-1 space-y-1 text-[11px] text-[var(--color-ink-muted)]">
                  {activeItem.previousEvidence!.map((prev, idx) => (
                    <li key={idx} className="rounded border border-[var(--color-hairline)] bg-[var(--color-ivory)] px-2 py-1">
                      <span className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink)]">
                        {prev.evidenceStatus}
                      </span>
                      {prev.sourceQuote ? ` · "${prev.sourceQuote}"` : ` · ${prev.value}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeItem.question && activeItem.label !== 'confirmed' && (
              <div className="border-t border-[var(--color-hairline)] pt-2.5 space-y-1">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
                  Clarification Question
                </div>
                <p className="leading-snug text-[var(--color-ink)]">{activeItem.question}</p>
                <p className="text-[11px] text-[var(--color-ink-subtle)]">
                  {whyQuestionMatters(activeItem.categoryKey)}
                </p>
              </div>
            )}

            {activeItem.clientAnswer && (
              <div className="border-t border-[var(--color-hairline)] pt-2.5">
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-confirmed)]">
                  Client Answer
                </div>
                <p className="mt-1 text-[var(--color-ink)]">{activeItem.clientAnswer}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Contradiction Radar */}
      <section className="border-t border-[var(--color-hairline)] pt-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Radar
              className={`h-4 w-4 ${activeConflicts.length > 0 ? 'text-[var(--color-missing)]' : 'text-[var(--color-confirmed)]'}`}
            />
            <h3 className="text-xs font-semibold font-[var(--font-sans)] text-[var(--color-ink)]">
              Contradiction Radar
            </h3>
          </div>
          <span
            className={`font-[var(--font-mono)] text-[11px] font-semibold tabular-nums ${
              activeConflicts.length > 0 ? 'text-[var(--color-missing)]' : 'text-[var(--color-confirmed)]'
            }`}
          >
            {activeConflicts.length > 0 ? `${activeConflicts.length} active` : 'Clear'}
          </span>
        </div>

        {conflicts.length === 0 ? (
          <p className="text-[11px] leading-relaxed text-[var(--color-ink-subtle)]">
            No conflicting statements detected. Paste a client reply to scan for scope or deadline clashes.
          </p>
        ) : (
          <div className="space-y-2">
            {conflicts.map((item) => {
              const c = item.contradiction!;
              const draft = resolutionDrafts[item.id] ?? c.resolutionNote ?? '';
              return (
                <div
                  key={item.id}
                  className={`rounded-lg border p-3 text-xs space-y-2 ${
                    c.resolved
                      ? 'border-emerald-200 bg-[var(--color-confirmed-tint)]'
                      : 'border-rose-300 bg-[var(--color-missing-tint)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--color-ink)]">{item.category}</span>
                    <span className={`text-[10.5px] font-semibold ${c.resolved ? 'text-[var(--color-confirmed)]' : 'text-[var(--color-missing)]'}`}>
                      {c.resolved ? 'Resolved' : 'Conflict'}
                    </span>
                  </div>
                  <div className="grid gap-1 text-[11px]">
                    <div className="rounded bg-white px-2 py-1 border border-[var(--color-hairline)]">
                      <span className="font-semibold text-[var(--color-missing)]">A:</span> &ldquo;{c.quoteA}&rdquo;
                    </div>
                    <div className="rounded bg-white px-2 py-1 border border-[var(--color-hairline)]">
                      <span className="font-semibold text-[var(--color-missing)]">B:</span> &ldquo;{c.quoteB}&rdquo;
                    </div>
                  </div>
                  {!c.resolved && (
                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        value={draft}
                        onChange={(e) =>
                          setResolutionDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Agreed decision..."
                        className="min-w-0 flex-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[11px] focus:border-[var(--color-ink)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!draft.trim() || resolvingId === item.id}
                        onClick={async () => {
                          setResolvingId(item.id);
                          try {
                            await onSaveItemEdit(item.id, {
                              value: draft.trim(),
                              resolutionNote: draft.trim(),
                              resolveContradiction: true,
                              label: 'confirmed',
                              sourceQuote: c.quoteB,
                            });
                          } finally {
                            setResolvingId(null);
                          }
                        }}
                        className="rounded-md bg-[var(--color-ink)] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40 whitespace-nowrap"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Actions */}
      <section className="border-t border-[var(--color-hairline)] pt-4 flex gap-2">
        <button
          type="button"
          onClick={onJumpToQuestions}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-2 text-[11px] font-semibold text-[var(--color-ink)] hover:border-[var(--color-accent)] whitespace-nowrap"
        >
          Questions <ArrowRight className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onOpenReply}
          className="flex-1 rounded-md bg-[var(--color-accent)] px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
        >
          Paste reply
        </button>
      </section>
    </aside>
  );
}
