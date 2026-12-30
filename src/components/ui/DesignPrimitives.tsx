import { AlertCircle, CheckCircle2, CircleDashed, GitCompareArrows } from 'lucide-react';
import type { BriefLabel } from '../../../shared/types.js';

export function BrandMark({ dark = false }: { dark?: boolean }) {
  return (
    <span
      className={`inline-flex h-7 w-7 items-center justify-center rounded-[7px] shrink-0 ${
        dark
          ? 'bg-[var(--color-ivory-bright)] text-[var(--color-ink)]'
          : 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]'
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 20 20"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Source line branching into verified check node */}
        <path d="M3.5 5.5h6.5" />
        <path d="M3.5 10h4.5" />
        <path d="M3.5 14.5h3" />
        <circle cx="14.5" cy="10" r="2.6" stroke={dark ? '#1D4ED8' : '#60A5FA'} />
        <path d="M10 5.5c2 0 2.5 1.9 2.5 2.5" stroke={dark ? '#1D4ED8' : '#60A5FA'} />
        <path d="M8 10h3.9" stroke={dark ? '#1D4ED8' : '#60A5FA'} />
      </svg>
    </span>
  );
}

interface StatusIndicatorProps {
  status: BriefLabel | 'conflict';
  compact?: boolean;
}

export function StatusIndicator({ status, compact = false }: StatusIndicatorProps) {
  const config =
    status === 'conflict'
      ? {
          text: 'Conflict',
          color: 'text-[var(--color-missing)]',
          Icon: GitCompareArrows,
        }
      : status === 'confirmed'
        ? {
            text: 'Verified',
            color: 'text-[var(--color-confirmed)]',
            Icon: CheckCircle2,
          }
        : status === 'unclear'
          ? {
              text: 'Unclear',
              color: 'text-[var(--color-unclear)]',
              Icon: AlertCircle,
            }
          : {
              text: 'Missing',
              color: 'text-[var(--color-missing)]',
              Icon: CircleDashed,
            };

  const Icon = config.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0 ${config.color} ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" />
      {config.text}
    </span>
  );
}

export function CompactClarityBar({
  confirmed,
  unclear,
  missing,
}: {
  confirmed: number;
  unclear: number;
  missing: number;
}) {
  const total = Math.max(confirmed + unclear + missing, 1);
  return (
    <div
      className="flex h-[5px] w-full overflow-hidden rounded-full bg-[var(--color-ivory-muted)]"
      role="img"
      aria-label={`${confirmed} verified, ${unclear} unclear, ${missing} missing`}
    >
      <div
        className="h-full bg-[var(--color-confirmed)] transition-all duration-300"
        style={{ width: `${(confirmed / total) * 100}%` }}
      />
      <div
        className="h-full bg-[var(--color-unclear)] transition-all duration-300"
        style={{ width: `${(unclear / total) * 100}%` }}
      />
      <div
        className="h-full bg-rose-400 transition-all duration-300"
        style={{ width: `${(missing / total) * 100}%` }}
      />
    </div>
  );
}
