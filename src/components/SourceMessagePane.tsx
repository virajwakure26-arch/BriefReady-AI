import { useEffect, useMemo, useRef } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import type { BriefItem, SourceMessage } from '../../shared/types.js';
import { formatRelativeTime } from '../utils/safety.js';

interface HighlightRange {
  start: number;
  end: number;
  itemId: string;
  category: string;
  kind: 'confirmed' | 'unclear' | 'conflict';
}

interface SourceMessagePaneProps {
  messages: SourceMessage[];
  items: BriefItem[];
  activeItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onOpenReply: () => void;
}

function findRangesForMessage(msg: SourceMessage, items: BriefItem[]): HighlightRange[] {
  const candidates: HighlightRange[] = [];
  const pushQuote = (
    quote: string | null | undefined,
    itemId: string,
    category: string,
    kind: HighlightRange['kind']
  ) => {
    if (!quote || quote.length < 2) return;
    let start = msg.text.indexOf(quote);
    if (start === -1) start = msg.text.toLowerCase().indexOf(quote.toLowerCase());
    if (start === -1) return;
    candidates.push({ start, end: start + quote.length, itemId, category, kind });
  };

  for (const item of items) {
    if (item.contradiction) {
      if (item.contradiction.sourceMessageIdA === msg.id) {
        pushQuote(item.contradiction.quoteA, item.id, item.category, 'conflict');
      }
      if (item.contradiction.sourceMessageIdB === msg.id) {
        pushQuote(item.contradiction.quoteB, item.id, item.category, 'conflict');
      }
      continue;
    }
    if (item.quoteVerified && item.sourceMessageId === msg.id && item.sourceQuote) {
      // For unclear items, pinpoint the exact vague term inside the sentence when available
      const narrowPhrase =
        item.label === 'unclear' && item.vagueTerms && item.vagueTerms.length > 0
          ? item.vagueTerms.find((t) => msg.text.toLowerCase().includes(t.toLowerCase())) ?? item.sourceQuote
          : item.sourceQuote;
      pushQuote(
        narrowPhrase,
        item.id,
        item.category,
        item.label === 'confirmed' ? 'confirmed' : 'unclear'
      );
    }
  }

  candidates.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  return candidates;
}

function renderMessageWithHighlights(
  msg: SourceMessage,
  ranges: HighlightRange[],
  activeItemId: string | null,
  onSelectItem: (itemId: string) => void
) {
  if (ranges.length === 0) return <span>{msg.text}</span>;

  const ordered = [...ranges].sort((a, b) => {
    const aActive = a.itemId === activeItemId ? 0 : 1;
    const bActive = b.itemId === activeItemId ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return a.start - b.start;
  });

  const accepted: HighlightRange[] = [];
  for (const cand of ordered) {
    if (!accepted.some((acc) => cand.start < acc.end && cand.end > acc.start)) {
      accepted.push(cand);
    }
  }
  accepted.sort((a, b) => a.start - b.start);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  accepted.forEach((range, idx) => {
    if (range.start > cursor) {
      nodes.push(<span key={`txt_${idx}`}>{msg.text.slice(cursor, range.start)}</span>);
    }
    const isActive = range.itemId === activeItemId;
    const colorClass = isActive
      ? range.kind === 'confirmed'
        ? 'bg-[var(--color-confirmed-bg)] text-emerald-950 border-b-2 border-emerald-600'
        : range.kind === 'conflict'
          ? 'bg-[var(--color-missing-bg)] text-rose-950 underline decoration-rose-600 decoration-wavy underline-offset-4'
          : 'bg-[var(--color-unclear-bg)] text-amber-950 border-b-2 border-amber-500'
      : range.kind === 'confirmed'
        ? 'bg-transparent text-[var(--color-ink)] border-b border-emerald-500/80 hover:bg-[var(--color-confirmed-bg)]/60'
        : range.kind === 'conflict'
          ? 'bg-transparent text-rose-900 underline decoration-rose-500 decoration-wavy underline-offset-4 hover:bg-[var(--color-missing-bg)]/70'
          : 'bg-transparent text-[var(--color-ink)] border-b border-dashed border-amber-500 hover:bg-[var(--color-unclear-bg)]/60';

    nodes.push(
      <mark
        key={`mk_${range.itemId}_${idx}`}
        data-item-id={range.itemId}
        role="button"
        tabIndex={0}
        title={`Inspect ${range.category}`}
        onClick={() => onSelectItem(range.itemId)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectItem(range.itemId);
          }
        }}
        className={`cursor-pointer rounded-[2px] px-[2px] py-[1px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${colorClass} ${
          isActive ? 'font-medium' : ''
        }`}
      >
        {msg.text.slice(range.start, range.end)}
      </mark>
    );
    cursor = range.end;
  });

  if (cursor < msg.text.length) {
    nodes.push(<span key="txt_tail">{msg.text.slice(cursor)}</span>);
  }
  return nodes;
}

export function SourceMessagePane({
  messages,
  items,
  activeItemId,
  onSelectItem,
  onOpenReply,
}: SourceMessagePaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const rangesByMsg = useMemo(() => {
    const map = new Map<string, HighlightRange[]>();
    for (const msg of messages) {
      map.set(msg.id, findRangesForMessage(msg, items));
    }
    return map;
  }, [messages, items]);

  useEffect(() => {
    if (!activeItemId || !containerRef.current) return;
    const mark = containerRef.current.querySelector(
      `mark[data-item-id="${CSS.escape(activeItemId)}"]`
    ) as HTMLElement | null;
    if (mark) mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeItemId]);

  return (
    <div className="flex h-full flex-col bg-[var(--color-ivory-bright)] border-r border-[var(--color-hairline)]">
      {/* Layer 1 Heading */}
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--color-hairline)] shrink-0">
        <div>
          <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-ink-subtle)]">
            Layer 1 · Source
          </div>
          <h2 className="mt-0.5 text-[13px] font-semibold font-[var(--font-sans)] text-[var(--color-ink)]">
            Client words (verbatim)
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenReply}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap shrink-0"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          Reply
        </button>
      </div>

      {/* Untouched Source Document Stream */}
      <div ref={containerRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        {messages.map((msg) => {
          const ranges = rangesByMsg.get(msg.id) ?? [];
          return (
            <article key={msg.id} className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] text-[var(--color-ink-subtle)]">
                <span className="font-semibold text-[var(--color-ink)]">{msg.label}</span>
                <span aria-hidden="true">·</span>
                <span className="font-[var(--font-mono)] tabular-nums">{formatRelativeTime(msg.createdAt)}</span>
              </div>

              <div className="rounded-lg border border-[var(--color-hairline)] bg-white p-4 text-[14.5px] leading-[1.8] text-[var(--color-ink)] whitespace-pre-wrap break-words">
                {renderMessageWithHighlights(msg, ranges, activeItemId, onSelectItem)}
              </div>
            </article>
          );
        })}
      </div>

      {/* Quiet color legend */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-5 py-2.5 border-t border-[var(--color-hairline)] text-[11px] text-[var(--color-ink-muted)] shrink-0 bg-[var(--color-ivory-bright)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-[2px] bg-[var(--color-confirmed-bg)] border-b border-emerald-500" aria-hidden="true" />
          Verified
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-[2px] bg-[var(--color-unclear-bg)] border-b border-amber-500" aria-hidden="true" />
          Unclear
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-[2px] bg-[var(--color-missing-bg)] border-b border-rose-500" aria-hidden="true" />
          Conflict
        </span>
      </div>
    </div>
  );
}
