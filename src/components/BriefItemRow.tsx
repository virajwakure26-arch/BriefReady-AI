import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Pencil,
  Quote,
  X,
} from 'lucide-react';
import type { BriefItem, BriefLabel, UpdateItemRequest } from '../../shared/types.js';
import { whyQuestionMatters } from '../utils/clarity.js';
import { StatusIndicator } from './ui/DesignPrimitives.js';

interface BriefItemRowProps {
  item: BriefItem;
  isActive: boolean;
  onSelect: () => void;
  onSaveEdit: (itemId: string, patch: UpdateItemRequest) => Promise<void>;
}

export function BriefItemRow({ item, isActive, onSelect, onSaveEdit }: BriefItemRowProps) {
  const hasActiveConflict = Boolean(item.contradiction && !item.contradiction.resolved);
  const defaultExpanded = hasActiveConflict || item.label === 'unclear';

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [valueDraft, setValueDraft] = useState(item.value);
  const [labelDraft, setLabelDraft] = useState<BriefLabel>(item.label);
  const [quoteDraft, setQuoteDraft] = useState(item.sourceQuote ?? '');
  const [questionDraft, setQuestionDraft] = useState(item.question ?? '');
  const [resolutionDraft, setResolutionDraft] = useState(item.contradiction?.resolutionNote ?? '');
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    setValueDraft(item.value);
    setLabelDraft(item.label);
    setQuoteDraft(item.sourceQuote ?? '');
    setQuestionDraft(item.question ?? '');
    setResolutionDraft(item.contradiction?.resolutionNote ?? '');
  }, [item]);

  // Expand automatically when a conflict appears or the user clicks to inspect
  useEffect(() => {
    if (hasActiveConflict || isActive) {
      setExpanded(true);
    }
  }, [hasActiveConflict, isActive]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveEdit(item.id, {
        value: valueDraft.trim(),
        label: labelDraft,
        sourceQuote: quoteDraft.trim() || null,
        question: labelDraft === 'confirmed' ? null : questionDraft.trim() || null,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleResolveConflict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolutionDraft.trim()) return;
    setResolving(true);
    try {
      await onSaveEdit(item.id, {
        value: resolutionDraft.trim(),
        resolutionNote: resolutionDraft.trim(),
        resolveContradiction: true,
        label: 'confirmed',
        sourceQuote: item.contradiction?.quoteB ?? item.sourceQuote,
      });
    } finally {
      setResolving(false);
    }
  };

  const statusValue = hasActiveConflict ? 'conflict' : item.label;
  const rationale = item.label !== 'confirmed' ? whyQuestionMatters(item.categoryKey) : '';

  return (
    <div
      id={`brief-item-${item.id}`}
      onClick={() => {
        if (!editing) {
          onSelect();
          setExpanded(true);
        }
      }}
      className={`group rounded-xl border transition-all ${
        !editing ? 'cursor-pointer' : ''
      } ${
        isActive
          ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]/35 shadow-[0_2px_10px_rgba(79,70,229,0.08)]'
          : hasActiveConflict
            ? 'border-red-200 bg-white hover:border-red-300'
            : item.label === 'unclear'
              ? 'border-amber-200/80 bg-white hover:border-amber-300'
              : 'border-[var(--color-hairline)] bg-white hover:border-slate-300'
      }`}
    >
      {!editing ? (
        <div className="px-4 py-3">
          {/* Scannable summary row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <button
                type="button"
                aria-expanded={expanded}
                aria-label={expanded ? `Collapse ${item.category}` : `Expand ${item.category}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((v) => !v);
                }}
                className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-[var(--color-navy)]"
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-[13px] font-semibold text-[var(--color-navy)]">
                    {item.category}
                  </span>
                  {item.editedByUser && (
                    <span className="text-[11px] text-slate-400">· Edited</span>
                  )}
                </div>

                <p
                  className={`mt-0.5 text-[13.5px] leading-snug ${
                    item.label === 'missing'
                      ? 'text-slate-500 italic'
                      : 'text-[var(--color-ink)]'
                  }`}
                >
                  {item.value}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <StatusIndicator status={statusValue} />

              <button
                type="button"
                aria-label={`Edit ${item.category}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditing(true);
                  setExpanded(true);
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-[var(--color-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Expandable details */}
          {expanded && (
            <div className="mt-3 space-y-2.5 pl-7 border-t border-slate-100 pt-2.5">
              {/* Contradiction side-by-side statements + user resolution input */}
              {item.contradiction && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`space-y-2.5 rounded-lg p-3 ${
                    item.contradiction.resolved
                      ? 'bg-emerald-50/70'
                      : 'bg-[var(--color-missing-bg)]/80'
                  }`}
                >
                  <p
                    className={`text-xs font-medium ${
                      item.contradiction.resolved ? 'text-emerald-950' : 'text-red-950'
                    }`}
                  >
                    {item.contradiction.resolved
                      ? `Conflict resolved: ${item.contradiction.resolutionNote}`
                      : item.contradiction.explanation}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-white px-2.5 py-2 text-xs text-slate-800 border border-slate-200/80">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-red-700">
                        Statement A
                      </div>
                      <div className="mt-0.5 leading-snug">&ldquo;{item.contradiction.quoteA}&rdquo;</div>
                    </div>
                    <div className="rounded-md bg-white px-2.5 py-2 text-xs text-slate-800 border border-slate-200/80">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-red-700">
                        Statement B
                      </div>
                      <div className="mt-0.5 leading-snug">&ldquo;{item.contradiction.quoteB}&rdquo;</div>
                    </div>
                  </div>

                  {!item.contradiction.resolved && (
                    <form onSubmit={handleResolveConflict} className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={resolutionDraft}
                        onChange={(e) => setResolutionDraft(e.target.value)}
                        placeholder="Record agreed resolution (e.g., Single page confirmed)"
                        className="flex-1 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs text-[var(--color-ink)] focus:border-[var(--color-navy)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={resolving || !resolutionDraft.trim()}
                        className="rounded-md bg-[var(--color-navy)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-navy-hover)] disabled:opacity-50 whitespace-nowrap"
                      >
                        {resolving ? 'Saving…' : 'Resolve conflict'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Evidence quote */}
              {!item.contradiction && item.sourceQuote && (
                <div className="flex items-start gap-2 text-xs text-slate-600">
                  <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="leading-snug">
                    &ldquo;{item.sourceQuote}&rdquo;
                    {item.quoteVerified ? (
                      <span className="ml-1.5 text-[11px] font-medium text-[var(--color-confirmed)]">
                        Verified verbatim
                      </span>
                    ) : (
                      <span className="ml-1.5 text-[11px] font-medium text-[var(--color-unclear)]">
                        Not found verbatim
                      </span>
                    )}
                  </span>
                </div>
              )}

              {item.downgradeReason && !item.contradiction && (
                <p className="text-[11px] text-[var(--color-unclear)]">{item.downgradeReason}</p>
              )}

              {item.clientAnswer && (
                <p className="text-xs text-slate-700">
                  <span className="font-semibold text-[var(--color-accent)]">Client answer note:</span>{' '}
                  {item.clientAnswer}
                </p>
              )}

              {item.label !== 'confirmed' && item.question && (
                <div className="space-y-1 text-xs leading-snug text-slate-700">
                  <p>
                    <span className="font-semibold text-[var(--color-navy)]">Suggested question:</span>{' '}
                    {item.question}
                  </p>
                  {rationale && (
                    <p className="text-[11px] text-slate-500">
                      Why it matters: {rationale}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSave} onClick={(e) => e.stopPropagation()} className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[var(--color-navy)]">
              Edit: {item.category}
            </span>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Cancel edit"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600">
                Requirement summary
              </label>
              <input
                type="text"
                value={valueDraft}
                onChange={(e) => setValueDraft(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-1.5 text-sm text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600">Status</label>
              <select
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value as BriefLabel)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2.5 py-1.5 text-sm text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
              >
                <option value="confirmed">Confirmed</option>
                <option value="unclear">Unclear</option>
                <option value="missing">Missing</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600">
              Source quote (required for Confirmed — checked word-for-word)
            </label>
            <input
              type="text"
              value={quoteDraft}
              onChange={(e) => setQuoteDraft(e.target.value)}
              placeholder="Paste exact words from the client message..."
              className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
            />
          </div>

          {labelDraft !== 'confirmed' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Clarification question
              </label>
              <input
                type="text"
                value={questionDraft}
                onChange={(e) => setQuestionDraft(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:bg-white focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? 'Verifying…' : 'Save & verify'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
