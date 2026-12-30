import { useMemo, useState } from 'react';
import {
  Check,
  CircleDashed,
  Eye,
  GitCompareArrows,
  MessageSquarePlus,
  Pencil,
  Quote,
  X,
} from 'lucide-react';
import type { BriefItem, BriefLabel, BriefRecord, SourceMessage, UpdateItemRequest } from '../../shared/types.js';
import { formatRelativeTime } from '../utils/safety.js';
import { StatusIndicator } from './ui/DesignPrimitives.js';

interface HighlightSpan {
  start: number;
  end: number;
  itemId: string;
  category: string;
  kind: 'confirmed' | 'unclear' | 'conflict';
}

function collectSpans(msg: SourceMessage, items: BriefItem[]): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  const push = (
    quote: string | null | undefined,
    itemId: string,
    category: string,
    kind: HighlightSpan['kind']
  ) => {
    if (!quote || quote.length < 2) return;
    let start = msg.text.indexOf(quote);
    if (start === -1) start = msg.text.toLowerCase().indexOf(quote.toLowerCase());
    if (start === -1) return;
    spans.push({ start, end: start + quote.length, itemId, category, kind });
  };

  for (const item of items) {
    if (item.contradiction) {
      if (item.contradiction.sourceMessageIdA === msg.id) {
        push(item.contradiction.quoteA, item.id, item.category, 'conflict');
      }
      if (item.contradiction.sourceMessageIdB === msg.id) {
        push(item.contradiction.quoteB, item.id, item.category, 'conflict');
      }
      continue;
    }
    if (item.quoteVerified && item.sourceMessageId === msg.id && item.sourceQuote) {
      const narrowPhrase =
        item.label === 'unclear' && item.vagueTerms && item.vagueTerms.length > 0
          ? item.vagueTerms.find((t) => msg.text.toLowerCase().includes(t.toLowerCase())) ?? item.sourceQuote
          : item.sourceQuote;
      push(
        narrowPhrase,
        item.id,
        item.category,
        item.label === 'confirmed' ? 'confirmed' : 'unclear'
      );
    }
  }
  return spans;
}

function renderLensText(
  msg: SourceMessage,
  spans: HighlightSpan[],
  activeItemId: string | null,
  onSelect: (id: string) => void
) {
  if (spans.length === 0) return msg.text;
  const prioritized = [...spans].sort((a, b) => {
    const aa = a.itemId === activeItemId ? 0 : 1;
    const ba = b.itemId === activeItemId ? 0 : 1;
    return aa !== ba ? aa - ba : a.start - b.start;
  });

  const accepted: HighlightSpan[] = [];
  for (const s of prioritized) {
    if (!accepted.some((a) => s.start < a.end && s.end > a.start)) {
      accepted.push(s);
    }
  }
  accepted.sort((a, b) => a.start - b.start);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  accepted.forEach((span, idx) => {
    if (span.start > cursor) {
      nodes.push(<span key={`t_${idx}`}>{msg.text.slice(cursor, span.start)}</span>);
    }
    const active = span.itemId === activeItemId;
    const style = active
      ? span.kind === 'confirmed'
        ? 'bg-[var(--color-confirmed-bg)] text-emerald-950 border-b-2 border-emerald-600'
        : span.kind === 'conflict'
          ? 'bg-[var(--color-missing-bg)] text-rose-950 underline decoration-rose-600 decoration-wavy underline-offset-4'
          : 'bg-[var(--color-unclear-bg)] text-amber-950 border-b-2 border-amber-500'
      : span.kind === 'confirmed'
        ? 'bg-transparent text-[var(--color-ink)] border-b border-emerald-500/80 hover:bg-[var(--color-confirmed-bg)]/60'
        : span.kind === 'conflict'
          ? 'bg-transparent text-rose-900 underline decoration-rose-500 decoration-wavy underline-offset-4 hover:bg-[var(--color-missing-bg)]/70'
          : 'bg-transparent text-[var(--color-ink)] border-b border-dashed border-amber-500 hover:bg-[var(--color-unclear-bg)]/60';

    nodes.push(
      <button
        key={`hl_${span.itemId}_${idx}`}
        type="button"
        onClick={() => onSelect(span.itemId)}
        title={`Inspect ${span.category}`}
        className={`inline cursor-pointer rounded-[2px] px-[2px] py-[1px] text-left transition-colors ${style} ${
          active ? 'font-semibold' : ''
        }`}
      >
        {msg.text.slice(span.start, span.end)}
      </button>
    );
    cursor = span.end;
  });
  if (cursor < msg.text.length) {
    nodes.push(<span key="t_end">{msg.text.slice(cursor)}</span>);
  }
  return nodes;
}

interface EvidenceLensViewProps {
  brief: BriefRecord;
  activeItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onSaveItemEdit: (itemId: string, patch: UpdateItemRequest) => Promise<void>;
  onJumpToQuestions: () => void;
  onOpenReply: () => void;
}

export function EvidenceLensView({
  brief,
  activeItemId,
  onSelectItem,
  onSaveItemEdit,
  onJumpToQuestions,
  onOpenReply,
}: EvidenceLensViewProps) {
  const [editing, setEditing] = useState(false);
  const [valueDraft, setValueDraft] = useState('');
  const [quoteDraft, setQuoteDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState<BriefLabel>('unclear');
  const [resolutionDraft, setResolutionDraft] = useState('');

  const missingItems = useMemo(
    () => brief.items.filter((i) => i.label === 'missing'),
    [brief.items]
  );
  const activeItem = useMemo(
    () => brief.items.find((i) => i.id === activeItemId) ?? brief.items.find((i) => i.quoteVerified) ?? brief.items[0] ?? null,
    [brief.items, activeItemId]
  );

  const spansByMessage = useMemo(() => {
    const map = new Map<string, HighlightSpan[]>();
    for (const msg of brief.messages) {
      map.set(msg.id, collectSpans(msg, brief.items));
    }
    return map;
  }, [brief.messages, brief.items]);

  const beginEdit = () => {
    if (!activeItem) return;
    setValueDraft(activeItem.value);
    setQuoteDraft(activeItem.sourceQuote ?? '');
    setLabelDraft(activeItem.label);
    setEditing(true);
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    await onSaveItemEdit(activeItem.id, {
      value: valueDraft.trim(),
      sourceQuote: quoteDraft.trim() || null,
      label: labelDraft,
    });
    setEditing(false);
  };

  const statusValue =
    activeItem?.contradiction && !activeItem.contradiction.resolved
      ? 'conflict'
      : activeItem?.label ?? 'missing';

  return (
    <div className="h-full overflow-y-auto bg-[var(--color-ivory)] p-4 pb-24 sm:p-8 lg:pb-12">
      <div className="mx-auto max-w-[1280px] space-y-6">
        {/* Lens Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--color-hairline)] pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[11px] text-[var(--color-accent)]">
              <Eye className="h-3.5 w-3.5" />
              Evidence Lens
            </div>
            <h2 className="mt-1 text-2xl font-semibold text-[var(--color-ink)]">
              Source document under verification
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-[2px] bg-[var(--color-confirmed-bg)] border-b-2 border-emerald-500" aria-hidden="true" />
              Verified quote
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-[2px] bg-[var(--color-unclear-bg)] border-b-2 border-amber-500" aria-hidden="true" />
              Unclear phrase
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-[2px] bg-[var(--color-missing-bg)] border-b-2 border-rose-500" aria-hidden="true" />
              Conflict
            </span>
            <button
              type="button"
              onClick={onOpenReply}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-white"
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Add reply
            </button>
          </div>
        </div>

        {/* 2-column Lens Stage: Verbatim Document (center) + Structured Inspector & Missing Margin */}
        <div className="grid gap-6 xl:grid-cols-[1.25fr_0.75fr] items-start">
          {/* Untouched Client Source Document */}
          <div className="space-y-6">
            <div className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 sm:p-9 space-y-6">
              {brief.messages.map((msg, idx) => {
                const spans = spansByMessage.get(msg.id) ?? [];
                return (
                  <article key={msg.id} className={idx > 0 ? 'border-t border-[var(--color-hairline)] pt-6' : ''}>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-ink-subtle)] mb-3">
                      <span className="font-semibold text-[var(--color-ink)]">{msg.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-[var(--font-mono)] tabular-nums">
                        {formatRelativeTime(msg.createdAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{spans.length} highlighted {spans.length === 1 ? 'fragment' : 'fragments'}</span>
                    </div>

                    <div className="text-[18px] leading-[1.95] text-[var(--color-ink)] whitespace-pre-wrap break-words font-[var(--font-sans)]">
                      {renderLensText(msg, spans, activeItem?.id ?? null, (id) => {
                        setEditing(false);
                        onSelectItem(id);
                      })}
                    </div>
                  </article>
                );
              })}

              <div className="border-t border-[var(--color-hairline)] pt-3 text-[11px] text-[var(--color-ink-subtle)]">
                Original wording is locked and never rewritten. Click any highlighted fragment to inspect its interpretation.
              </div>
            </div>

            {/* Unresolved Gaps OUTSIDE the source text */}
            {missingItems.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-missing)]">
                    <CircleDashed className="h-3.5 w-3.5" />
                    Missing outside source text ({missingItems.length})
                  </div>
                  <span className="text-[11px] text-[var(--color-ink-subtle)]">
                    Unmentioned — never invented
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {missingItems.map((item) => {
                    const active = activeItem?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setEditing(false);
                          onSelectItem(item.id);
                        }}
                        className={`rounded-lg border border-dashed p-3.5 text-left transition-colors ${
                          active
                            ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]/50'
                            : 'border-rose-300 bg-[var(--color-missing-tint)] hover:border-rose-400'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[var(--color-ink)]">{item.category}</div>
                        <p className="mt-1 text-[11px] italic text-[var(--color-ink-muted)]">
                          {item.question || 'To be confirmed with client'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          {/* Structured Evidence Lens Readout Panel */}
          <aside className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-graphite)] p-6 text-[var(--color-ivory-bright)] xl:sticky xl:top-6 space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3.5">
              <div>
                <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-blue-300">
                  Lens Inspector
                </div>
                <h3 className="mt-0.5 text-base font-semibold text-white font-[var(--font-sans)]">
                  {activeItem?.category ?? 'Select a fragment'}
                </h3>
              </div>
              {activeItem && (
                <div className="bg-white/10 rounded-md px-2 py-1">
                  <StatusIndicator status={statusValue} compact />
                </div>
              )}
            </div>

            {!activeItem ? (
              <p className="text-xs leading-relaxed text-slate-300">
                Click any highlighted quote inside the client message or any missing gap marker to inspect proof.
              </p>
            ) : editing ? (
              <form onSubmit={submitEdit} className="space-y-3">
                <div>
                  <label className="text-[11px] font-medium text-slate-300">Interpretation</label>
                  <input
                    type="text"
                    value={valueDraft}
                    onChange={(e) => setValueDraft(e.target.value)}
                    className="mt-1 w-full rounded-md border border-white/20 bg-white/10 px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-300">Source quote</label>
                  <input
                    type="text"
                    value={quoteDraft}
                    onChange={(e) => setQuoteDraft(e.target.value)}
                    className="mt-1 w-full rounded-md border border-white/20 bg-white/10 px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-300">Status</label>
                  <select
                    value={labelDraft}
                    onChange={(e) => setLabelDraft(e.target.value as BriefLabel)}
                    className="mt-1 w-full rounded-md border border-white/20 bg-[var(--color-dark-workspace)] px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
                  >
                    <option value="confirmed">Verified (Confirmed)</option>
                    <option value="unclear">Unclear</option>
                    <option value="missing">Missing</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" /> Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--color-electric)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" /> Save &amp; verify
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-slate-400">
                    Source
                  </div>
                  {activeItem.sourceQuote ? (
                    <blockquote className="mt-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-2.5 text-[13px] leading-relaxed text-white">
                      <Quote className="inline h-3 w-3 mr-1 text-slate-400" />
                      {activeItem.sourceQuote}
                    </blockquote>
                  ) : (
                    <p className="mt-1 italic text-slate-400">Not present in source text.</p>
                  )}
                </div>

                <div>
                  <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-slate-400">
                    Interpretation
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-100">{activeItem.value}</p>
                </div>

                <div>
                  <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-slate-400">
                    Verification
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-300">
                    {activeItem.contradiction && !activeItem.contradiction.resolved
                      ? 'Two verbatim statements conflict and require human resolution.'
                      : activeItem.quoteVerified && activeItem.label === 'confirmed'
                        ? 'Quote matched verbatim inside client text with zero vague terms.'
                        : activeItem.downgradeReason
                          ? activeItem.downgradeReason
                          : 'Not mentioned in client messages — held as Missing.'}
                  </p>
                </div>

                {activeItem.contradiction && !activeItem.contradiction.resolved && (
                  <div className="rounded-lg border border-rose-400/40 bg-rose-500/10 p-3 space-y-2">
                    <div className="inline-flex items-center gap-1 font-semibold text-rose-300">
                      <GitCompareArrows className="h-3.5 w-3.5" /> Conflicting quotes
                    </div>
                    <p className="text-[11px] text-rose-100">A: &ldquo;{activeItem.contradiction.quoteA}&rdquo;</p>
                    <p className="text-[11px] text-rose-100">B: &ldquo;{activeItem.contradiction.quoteB}&rdquo;</p>
                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        value={resolutionDraft}
                        onChange={(e) => setResolutionDraft(e.target.value)}
                        placeholder="Record agreed decision..."
                        className="flex-1 rounded-md border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!resolutionDraft.trim()}
                        onClick={async () => {
                          await onSaveItemEdit(activeItem.id, {
                            value: resolutionDraft.trim(),
                            resolutionNote: resolutionDraft.trim(),
                            resolveContradiction: true,
                            label: 'confirmed',
                            sourceQuote: activeItem.contradiction?.quoteB ?? activeItem.sourceQuote,
                          });
                          setResolutionDraft('');
                        }}
                        className="rounded-md bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-ink)] disabled:opacity-40"
                      >
                        Resolve
                      </button>
                    </div>
                  </div>
                )}

                {activeItem.question && activeItem.label !== 'confirmed' && (
                  <div>
                    <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-blue-300">
                      Clarification Question
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-200">{activeItem.question}</p>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
                  <button
                    type="button"
                    onClick={beginEdit}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-white px-3 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory)] whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={onJumpToQuestions}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-white/20 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap"
                  >
                    Clarify
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
