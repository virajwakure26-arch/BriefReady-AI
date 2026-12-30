import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface DemoStep {
  step: number;
  title: string;
  description: string;
  ctaLabel?: string;
}

export const DEMO_STEPS: DemoStep[] = [
  { step: 1, title: 'Vague client message', description: 'Original request sits verbatim on the left — nothing silently rewritten.' },
  { step: 2, title: 'Requirement analysis', description: 'Only evidence-backed claims are Confirmed; vague wording stays Unclear.' },
  { step: 3, title: 'Proof Mode verification', description: 'Click any item to highlight its exact source words and verify the quote.' },
  { step: 4, title: 'Unclear & missing gaps', description: 'Unmentioned checklist topics remain Missing and read "To be confirmed".' },
  { step: 5, title: 'Top 3 clarification questions', description: 'Prioritized questions ready to copy and send politely to the client.' },
  { step: 6, title: 'Paste a client reply', description: 'Simulate receiving the client reply with exact dates, assets, and design link.', ctaLabel: 'Open reply modal' },
  { step: 7, title: 'Before & after diff', description: 'Inspect Newly Confirmed items and watch the Project Clarity Score rise.' },
  { step: 8, title: 'Contradiction Radar', description: 'Simulate a conflicting reply ("single-page website") to catch clashes side-by-side.', ctaLabel: 'Trigger conflict' },
  { step: 9, title: 'Final editable brief', description: 'Edit sections, link evidence, and save a reviewed version snapshot.' },
  { step: 10, title: 'Deliverables & export', description: 'Check off confirmed deliverables and copy or export Markdown / PDF.' },
];

interface GuidedDemoBarProps {
  currentStep: number; // 1..10
  onPrev: () => void;
  onNext: () => void;
  onAction: (step: number) => void;
  onClose: () => void;
}

export function GuidedDemoBar({
  currentStep,
  onPrev,
  onNext,
  onAction,
  onClose,
}: GuidedDemoBarProps) {
  const stepMeta = DEMO_STEPS[currentStep - 1] ?? DEMO_STEPS[0];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-200 bg-[var(--color-navy)] px-4 py-2.5 text-white shrink-0 no-print">
      <div className="flex min-w-0 items-center gap-3">
        <span className="font-[var(--font-mono)] text-[11px] font-semibold text-indigo-300 tabular-nums whitespace-nowrap shrink-0">
          Demo {currentStep} / {DEMO_STEPS.length}
        </span>
        <div className="min-w-0">
          <span className="text-xs font-semibold text-white">{stepMeta.title}</span>
          <span className="hidden md:inline text-xs text-slate-300"> — {stepMeta.description}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {stepMeta.ctaLabel && (
          <button
            type="button"
            onClick={() => onAction(currentStep)}
            className="rounded-md bg-[var(--color-accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
          >
            {stepMeta.ctaLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onPrev}
          disabled={currentStep <= 1}
          aria-label="Previous demo step"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20 disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={currentStep >= DEMO_STEPS.length}
          aria-label="Next demo step"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20 disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Exit guided demo"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
