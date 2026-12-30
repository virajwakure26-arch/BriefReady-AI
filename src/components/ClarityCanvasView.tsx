import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CircleDashed,
  Eye,
  GitCompareArrows,
  MessageSquareText,
  Plus,
  Quote,
  X,
} from 'lucide-react';
import type { BriefItem, BriefRecord } from '../../shared/types.js';

interface ClarityCanvasViewProps {
  brief: BriefRecord;
  activeItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onOpenEvidenceLens: () => void;
  onAddRequirement?: (payload: {
    category: string;
    value: string;
    sourceQuote?: string;
    categoryKey?: string;
  }) => Promise<boolean>;
}

interface NodeGroup {
  key: 'conflicts' | 'verified' | 'uncertain' | 'missing';
  title: string;
  subtitle: string;
  accent: string;
  border: string;
  nodeBg: string;
  Icon: typeof CheckCircle2;
  items: BriefItem[];
}

export function ClarityCanvasView({
  brief,
  activeItemId,
  onSelectItem,
  onOpenEvidenceLens,
  onAddRequirement,
}: ClarityCanvasViewProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [newCategory, setNewCategory] = useState('Pages and features');
  const [newValue, setNewValue] = useState('');
  const [newQuote, setNewQuote] = useState('');
  const [adding, setAdding] = useState(false);

  const handleSubmitNewItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddRequirement || !newCategory.trim() || !newValue.trim()) return;
    setAdding(true);
    try {
      const ok = await onAddRequirement({
        category: newCategory.trim(),
        value: newValue.trim(),
        sourceQuote: newQuote.trim() || undefined,
      });
      if (ok) {
        setNewValue('');
        setNewQuote('');
        setAddOpen(false);
      }
    } finally {
      setAdding(false);
    }
  };

  const groups = useMemo<NodeGroup[]>(() => {
    const conflicts = brief.items.filter((i) => Boolean(i.contradiction) && !i.contradiction?.resolved);
    const verified = brief.items.filter(
      (i) => i.label === 'confirmed' && !(i.contradiction && !i.contradiction.resolved)
    );
    const uncertain = brief.items.filter(
      (i) => i.label === 'unclear' && !(i.contradiction && !i.contradiction.resolved)
    );
    const missing = brief.items.filter(
      (i) => i.label === 'missing' && !(i.contradiction && !i.contradiction.resolved)
    );

    const list: NodeGroup[] = [];
    if (conflicts.length > 0) {
      list.push({
        key: 'conflicts',
        title: 'Conflicts',
        subtitle: 'Statements that disagree — resolve before building',
        accent: 'text-[var(--color-missing)]',
        border: 'border-rose-300',
        nodeBg: 'bg-[var(--color-missing-tint)]',
        Icon: GitCompareArrows,
        items: conflicts,
      });
    }
    list.push(
      {
        key: 'verified',
        title: 'Verified',
        subtitle: 'Explicitly stated and backed by verbatim client quotes',
        accent: 'text-[var(--color-confirmed)]',
        border: 'border-emerald-300',
        nodeBg: 'bg-[var(--color-confirmed-tint)]',
        Icon: CheckCircle2,
        items: verified,
      },
      {
        key: 'uncertain',
        title: 'Uncertain',
        subtitle: 'Mentioned by client but needs concrete definition',
        accent: 'text-[var(--color-unclear)]',
        border: 'border-amber-300',
        nodeBg: 'bg-[var(--color-unclear-tint)]',
        Icon: AlertCircle,
        items: uncertain,
      },
      {
        key: 'missing',
        title: 'Missing',
        subtitle: 'Required for launch — never mentioned in source text',
        accent: 'text-[var(--color-missing)]',
        border: 'border-dashed border-rose-300',
        nodeBg: 'bg-[var(--color-ivory-bright)]',
        Icon: CircleDashed,
        items: missing,
      }
    );
    return list;
  }, [brief.items]);

  return (
    <div className="canvas-grid-surface h-full overflow-y-auto p-4 pb-28 sm:p-6 lg:pb-24">
      <div className="mx-auto max-w-[920px] space-y-6">
        {/* Canvas Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
              Layer 2 · Requirement Map
            </div>
            <h2 className="mt-0.5 text-xl font-semibold text-[var(--color-ink)]">
              Structured clarity branches
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onAddRequirement && (
              <button
                type="button"
                onClick={() => setAddOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap"
              >
                {addOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {addOpen ? 'Cancel' : 'Add requirement'}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenEvidenceLens}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              Open Evidence Lens
            </button>
          </div>
        </div>

        {addOpen && onAddRequirement && (
          <form
            onSubmit={handleSubmitNewItem}
            className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4 text-xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--color-ink)]">
                Add new requirement (verified against source messages)
              </span>
              <span className="text-[11px] text-[var(--color-ink-subtle)]">
                No matching quote → stays Unclear
              </span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Category
                </label>
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="e.g., Pages and features, Integrations, Deadline"
                  className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Exact supporting client quote (optional)
                </label>
                <input
                  type="text"
                  value={newQuote}
                  onChange={(e) => setNewQuote(e.target.value)}
                  placeholder="Paste verbatim phrase from source message..."
                  className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                Requirement description
              </label>
              <input
                type="text"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="e.g., Catering inquiry form with event date picker"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-xs focus:border-[var(--color-accent)] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={adding || !newCategory.trim() || !newValue.trim()}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--color-ink)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent)] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {adding ? 'Verifying & saving…' : 'Add & create version'}
              </button>
            </div>
          </form>
        )}

        {/* Connected Requirement Node Groups */}
        <div className="relative space-y-6">
          {/* Subtle vertical spine representing flow from Source → Clarity */}
          <div
            className="hidden sm:block absolute left-3 top-4 bottom-4 w-px bg-[var(--color-hairline-strong)]"
            aria-hidden="true"
          />

          {groups.map((group) => {
            const GroupIcon = group.Icon;
            return (
              <section key={group.key} className="relative sm:pl-9 space-y-3">
                {/* Branch connector dot on architectural spine */}
                <span
                  className={`hidden sm:flex absolute left-[5px] top-1 h-4 w-4 items-center justify-center rounded-full border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] ${group.accent}`}
                  aria-hidden="true"
                >
                  <GroupIcon className="h-2.5 w-2.5" />
                </span>

                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <GroupIcon className={`sm:hidden h-4 w-4 ${group.accent}`} aria-hidden="true" />
                    <h3 className={`text-sm font-bold font-[var(--font-sans)] ${group.accent}`}>
                      {group.title}
                    </h3>
                    <span className="font-[var(--font-mono)] text-[11px] text-[var(--color-ink-subtle)] tabular-nums">
                      {group.items.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--color-ink-subtle)]">{group.subtitle}</p>
                </div>

                {group.items.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)]/60 px-4 py-3 text-xs text-[var(--color-ink-subtle)]">
                    No requirements in this group.
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {group.items.map((item) => {
                      const active = item.id === activeItemId;
                      return (
                        <button
                          key={item.id}
                          id={`brief-item-${item.id}`}
                          type="button"
                          onClick={() => onSelectItem(item.id)}
                          className={`group relative flex flex-col justify-between rounded-lg border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
                            active
                              ? `${group.nodeBg} border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]`
                              : `${group.border} ${
                                  group.key === 'missing'
                                    ? 'bg-[var(--color-ivory-bright)]/85 hover:bg-[var(--color-ivory-bright)]'
                                    : 'bg-[var(--color-ivory-bright)] hover:bg-white'
                                }`
                          }`}
                        >
                          {/* Active horizontal focus connector stub on desktop */}
                          {active && (
                            <span
                              className="hidden sm:block absolute -left-6 top-1/2 h-[2px] w-6 -translate-y-1/2 bg-[var(--color-accent)]"
                              aria-hidden="true"
                            />
                          )}

                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[13px] font-semibold text-[var(--color-ink)]">
                                {item.category}
                              </span>
                              <span className={`font-[var(--font-mono)] text-[10px] font-semibold whitespace-nowrap ${group.accent}`}>
                                {group.key === 'conflicts'
                                  ? 'CONFLICT'
                                  : group.key === 'verified'
                                    ? 'CONFIRMED'
                                    : group.key === 'uncertain'
                                      ? 'UNCLEAR'
                                      : 'MISSING'}
                              </span>
                            </div>

                            <p
                              className={`mt-1.5 text-[13px] leading-snug ${
                                item.label === 'missing'
                                  ? 'italic text-[var(--color-ink-subtle)]'
                                  : 'text-[var(--color-ink)]'
                              }`}
                            >
                              {item.value}
                            </p>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-[var(--color-hairline)]/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            {item.contradiction && !item.contradiction.resolved ? (
                              <span className="inline-flex items-center gap-1 font-medium text-[var(--color-missing)]">
                                <GitCompareArrows className="h-3 w-3" />2 conflicting quotes
                              </span>
                            ) : item.sourceQuote ? (
                              <span className="inline-flex items-center gap-1 truncate max-w-[85%] text-[var(--color-ink-muted)]">
                                <Quote className="h-3 w-3 shrink-0 text-[var(--color-ink-subtle)]" />
                                <span className="truncate">&ldquo;{item.sourceQuote}&rdquo;</span>
                              </span>
                            ) : (
                              <span className="text-[var(--color-ink-subtle)]">No quote in source</span>
                            )}

                            {item.question && item.label !== 'confirmed' && (
                              <span
                                className="inline-flex items-center gap-1 text-[var(--color-accent)] font-medium shrink-0"
                                title="Has clarification question"
                              >
                                <MessageSquareText className="h-3 w-3" />
                                Ask
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
