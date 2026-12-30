import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Eye,
  GitCompareArrows,
  MessageSquarePlus,
  Quote,
} from 'lucide-react';
import { BrandMark, StatusIndicator } from './ui/DesignPrimitives.js';

interface LandingPageProps {
  onAnalyzeRequest: () => void;
  onTryDemo: (variant: 'vague' | 'bakery') => void;
  onOpenWorkspace: () => void;
}

interface HeroNode {
  id: string;
  label: string;
  value: string;
  status: 'confirmed' | 'unclear' | 'missing';
  quote?: string;
  verification: string;
  question: string;
  anchorY: number; // SVG vertical anchor percentage for curve to node
}

interface HeroScenario {
  id: 'bakery' | 'vague';
  tabLabel: string;
  message: string;
  clarityPct: number;
  nodes: HeroNode[];
}

const HERO_SCENARIOS: HeroScenario[] = [
  {
    id: 'bakery',
    tabLabel: 'Bakery request',
    message:
      'Need a modern website for my bakery. Add a menu and contact page. Need it before the festival.',
    clarityPct: 38,
    nodes: [
      {
        id: 'menu-contact',
        label: 'Menu + Contact',
        value: 'Verified from source',
        status: 'confirmed',
        quote: 'menu and contact page',
        verification: 'Exact substring verified verbatim inside the client message.',
        question: 'No clarification needed — pages are explicitly stated.',
        anchorY: 16,
      },
      {
        id: 'modern-design',
        label: 'Modern Design',
        value: 'Unclear',
        status: 'unclear',
        quote: 'modern website',
        verification: 'Quote matched, but "modern" is subjective without visual references.',
        question: 'Can you share two websites whose look feels right for your bakery?',
        anchorY: 36,
      },
      {
        id: 'launch-date',
        label: 'Launch Date',
        value: 'Unclear',
        status: 'unclear',
        quote: 'before the festival',
        verification: 'Quote matched, but "before the festival" has no fixed calendar date.',
        question: 'What exact date must the website be live?',
        anchorY: 56,
      },
      {
        id: 'content-photos',
        label: 'Content + Photos',
        value: 'Missing',
        status: 'missing',
        verification: 'Never mentioned in the message. Marked Missing rather than guessed.',
        question: 'Who will provide the menu items, prices, and bakery photos — and by when?',
        anchorY: 75,
      },
      {
        id: 'definition-done',
        label: 'Definition of Done',
        value: 'Missing',
        status: 'missing',
        verification: 'No acceptance criteria found in the source message.',
        question: 'What must be working for you to sign off on the finished site?',
        anchorY: 92,
      },
    ],
  },
  {
    id: 'vague',
    tabLabel: 'Vague two-liner',
    message: 'Build a modern website quickly.',
    clarityPct: 18,
    nodes: [
      {
        id: 'website-scope',
        label: 'Website',
        value: 'Verified from source',
        status: 'confirmed',
        quote: 'website',
        verification: 'Only the core deliverable ("website") exists verbatim in the text.',
        question: 'Core deliverable confirmed; page count and features remain open.',
        anchorY: 20,
      },
      {
        id: 'style-vague',
        label: 'Visual Style',
        value: 'Unclear',
        status: 'unclear',
        quote: 'modern',
        verification: 'Subjective adjective detected by rule check — held as Unclear.',
        question: 'Which two reference websites reflect the style you have in mind?',
        anchorY: 42,
      },
      {
        id: 'timeline-vague',
        label: 'Timeline',
        value: 'Unclear',
        status: 'unclear',
        quote: 'quickly',
        verification: 'Relative urgency ("quickly") cannot be verified as a deadline.',
        question: 'Do you have a specific launch date in mind?',
        anchorY: 64,
      },
      {
        id: 'pages-missing',
        label: 'Pages & Features',
        value: 'Missing',
        status: 'missing',
        verification: 'Zero pages invented. Awaits client specification.',
        question: 'Which exact pages and interactive features are required?',
        anchorY: 86,
      },
    ],
  },
];

function highlightMessageFragments(
  message: string,
  nodes: HeroNode[],
  activeNodeId: string,
  onSelect: (id: string) => void
) {
  const spans = nodes
    .filter((n) => Boolean(n.quote))
    .map((n) => {
      const start = message.toLowerCase().indexOf(n.quote!.toLowerCase());
      return start === -1
        ? null
        : {
            start,
            end: start + n.quote!.length,
            node: n,
          };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .sort((a, b) => a.start - b.start);

  const nonOverlapping: typeof spans = [];
  for (const s of spans) {
    if (!nonOverlapping.some((a) => s.start < a.end && s.end > a.start)) {
      nonOverlapping.push(s);
    }
  }

  const out: React.ReactNode[] = [];
  let cursor = 0;
  nonOverlapping.forEach((s, idx) => {
    if (s.start > cursor) {
      out.push(<span key={`t_${idx}`}>{message.slice(cursor, s.start)}</span>);
    }
    const isActive = s.node.id === activeNodeId;
    const tone = isActive
      ? s.node.status === 'confirmed'
        ? 'bg-[var(--color-confirmed-bg)] text-emerald-950 border-b-2 border-emerald-600 font-semibold'
        : 'bg-[var(--color-unclear-bg)] text-amber-950 border-b-2 border-amber-500 font-semibold'
      : s.node.status === 'confirmed'
        ? 'bg-transparent text-[var(--color-ink)] border-b border-emerald-500/80 hover:bg-[var(--color-confirmed-bg)]/60'
        : 'bg-transparent text-[var(--color-ink)] border-b border-dashed border-amber-500 hover:bg-[var(--color-unclear-bg)]/60';

    out.push(
      <button
        key={s.node.id}
        type="button"
        onClick={() => onSelect(s.node.id)}
        className={`inline cursor-pointer rounded-[2px] px-[2px] py-[1px] text-left transition-colors ${tone}`}
      >
        {message.slice(s.start, s.end)}
      </button>
    );
    cursor = s.end;
  });
  if (cursor < message.length) {
    out.push(<span key="t_end">{message.slice(cursor)}</span>);
  }
  return out;
}

export function LandingPage({
  onAnalyzeRequest,
  onTryDemo,
  onOpenWorkspace,
}: LandingPageProps) {
  const [scenarioId, setScenarioId] = useState<'bakery' | 'vague'>('bakery');
  const [activeNodeId, setActiveNodeId] = useState<string>('menu-contact');

  const scenario = useMemo(
    () => HERO_SCENARIOS.find((s) => s.id === scenarioId) ?? HERO_SCENARIOS[0],
    [scenarioId]
  );

  const activeNode = useMemo(
    () => scenario.nodes.find((n) => n.id === activeNodeId) ?? scenario.nodes[0],
    [scenario, activeNodeId]
  );

  const handleSwitchScenario = (next: 'bakery' | 'vague') => {
    setScenarioId(next);
    const target = HERO_SCENARIOS.find((s) => s.id === next)!;
    setActiveNodeId(target.nodes[0].id);
  };

  return (
    <div className="min-h-full bg-[var(--color-ivory)] text-[var(--color-ink)]">
      {/* Minimal 3-zone Editorial Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-5 sm:px-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-[16px] font-semibold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0"
          >
            <BrandMark />
            <span className="font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.02em]">
              BriefReady
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[var(--color-ink-muted)]">
            <a
              href="#clarity-canvas"
              className="hover:text-[var(--color-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Clarity Canvas
            </a>
            <a
              href="#evidence-lens"
              className="hover:text-[var(--color-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Evidence Lens
            </a>
            <button
              type="button"
              onClick={() => onTryDemo('bakery')}
              className="hover:text-[var(--color-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Live Demo
            </button>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="hover:text-[var(--color-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Workspace
            </button>
          </nav>

          <button
            type="button"
            onClick={onAnalyzeRequest}
            className="rounded-md bg-[var(--color-ink)] px-4 py-2 text-xs font-semibold text-[var(--color-ivory-bright)] transition-colors hover:bg-[var(--color-accent)] whitespace-nowrap shrink-0"
          >
            Analyze a Request
          </button>
        </div>
      </header>

      {/* Split Hero: Editorial Statement + Animated Clarity Transformation */}
      <section
        id="top"
        className="editorial-rule-bg border-b border-[var(--color-hairline)]"
      >
        <div className="mx-auto grid max-w-[1280px] items-center gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[0.82fr_1.18fr] lg:py-20">
          {/* LEFT: Editorial typography + primary actions */}
          <div className="animate-fade-up">
            <p className="font-[var(--font-mono)] text-[11px] font-medium text-[var(--color-accent)]">
              BriefReady Clarity Canvas
            </p>
            <h1 className="mt-4 text-[clamp(2.5rem,4.6vw,4rem)] font-semibold leading-[1.04] text-[var(--color-ink)]">
              Your client&apos;s words. Your project&apos;s truth.
            </h1>
            <p className="mt-5 max-w-md text-[16px] leading-[1.65] text-[var(--color-ink-muted)]">
              Turn vague requests into verified requirements, intelligent questions, and briefs
              everyone agrees on.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onAnalyzeRequest}
                className="inline-flex items-center gap-2 rounded-md bg-[var(--color-accent)] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
              >
                Analyze a Request
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onTryDemo(scenarioId)}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-5 py-3 text-sm font-semibold text-[var(--color-ink)] transition-colors hover:bg-white whitespace-nowrap"
              >
                Explore Live Demo
              </button>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-ink-subtle)]">
              <span>No invented requirements</span>
              <span aria-hidden="true">·</span>
              <span>Verbatim quote verification</span>
              <span aria-hidden="true">·</span>
              <span>Contradiction detection</span>
            </div>
          </div>

          {/* RIGHT: Interactive Clarity Transformation Visualization */}
          <div
            id="clarity-canvas"
            className="canvas-grid-surface rounded-xl border border-[var(--color-hairline-strong)] p-4 sm:p-6 animate-fade-up"
          >
            {/* Top switch + clarity readout */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--color-hairline)]">
              <div className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-0.5">
                {HERO_SCENARIOS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSwitchScenario(s.id)}
                    className={`rounded-[5px] px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      scenarioId === s.id
                        ? 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)]'
                        : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {s.tabLabel}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)] tabular-nums">
                <span>Clarity</span>
                <span className="font-[var(--font-mono)] font-semibold text-[var(--color-accent)]">
                  {scenario.clarityPct}%
                </span>
              </div>
            </div>

            {/* Source Document → SVG Curves → Connected Requirement Nodes */}
            <div className="mt-5 grid gap-4 md:grid-cols-[0.9fr_52px_1.1fr] md:gap-0 items-center">
              {/* Source Document Card */}
              <div className="rounded-lg border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-4 sm:p-5">
                <div className="flex items-center justify-between text-[11px] text-[var(--color-ink-subtle)]">
                  <span className="font-semibold text-[var(--color-ink)]">Source Message</span>
                  <span className="font-[var(--font-mono)]">Verbatim</span>
                </div>
                <p className="mt-3 text-[15px] leading-[1.85] text-[var(--color-ink)]">
                  &ldquo;{highlightMessageFragments(scenario.message, scenario.nodes, activeNode.id, setActiveNodeId)}&rdquo;
                </p>
                <div className="mt-4 pt-3 border-t border-[var(--color-hairline)] flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-subtle)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-3 rounded-[2px] bg-[var(--color-confirmed-bg)] border border-emerald-400" aria-hidden="true" />
                    Verified
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-3 rounded-[2px] bg-[var(--color-unclear-bg)] border border-amber-400" aria-hidden="true" />
                    Unclear
                  </span>
                </div>
              </div>

              {/* Dynamic SVG Connection Curves */}
              <svg
                viewBox="0 0 52 240"
                className="hidden md:block h-[240px] w-[52px] overflow-visible"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {scenario.nodes.map((node) => {
                  const targetY = (node.anchorY / 100) * 240;
                  const active = node.id === activeNode.id;
                  const strokeColor =
                    node.status === 'confirmed'
                      ? '#047857'
                      : node.status === 'unclear'
                        ? '#B45309'
                        : '#BE123C';
                  return (
                    <path
                      key={node.id}
                      d={`M 0 120 C 26 120, 26 ${targetY}, 52 ${targetY}`}
                      fill="none"
                      stroke={active ? strokeColor : 'rgba(20,21,23,0.18)'}
                      strokeWidth={active ? 2 : 1}
                      className={active ? 'connector-animated' : ''}
                    />
                  );
                })}
              </svg>

              {/* Connected Requirement Nodes */}
              <div className="space-y-2">
                {scenario.nodes.map((node) => {
                  const active = node.id === activeNode.id;
                  const dotColor =
                    node.status === 'confirmed'
                      ? 'border-emerald-300 bg-[var(--color-confirmed-tint)]'
                      : node.status === 'unclear'
                        ? 'border-amber-300 bg-[var(--color-unclear-tint)]'
                        : 'border-dashed border-rose-300 bg-[var(--color-missing-tint)]';
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setActiveNodeId(node.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-all ${
                        active
                          ? `${dotColor} ring-1 ring-[var(--color-accent)]`
                          : 'border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] hover:border-[var(--color-hairline-strong)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--color-ink)]">
                          {node.label}
                        </div>
                        <div className="text-[11px] text-[var(--color-ink-muted)]">{node.value}</div>
                      </div>
                      <StatusIndicator status={node.status} compact />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Node Evidence & Question Readout */}
            <div className="mt-4 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-4">
              <div className="grid gap-4 sm:grid-cols-2 text-xs">
                <div>
                  <div className="font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-subtle)]">
                    Verification Check
                  </div>
                  <p className="mt-1 leading-relaxed text-[var(--color-ink)]">
                    {activeNode.verification}
                  </p>
                </div>
                <div>
                  <div className="font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wide text-[var(--color-accent)]">
                    Generated Question
                  </div>
                  <p className="mt-1 leading-relaxed text-[var(--color-ink)]">
                    {activeNode.question}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Signature Innovation: Evidence Lens Spotlight (Dark Graphite contrast section) */}
      <section id="evidence-lens" className="bg-[var(--color-graphite)] text-[var(--color-ivory-bright)] py-16 sm:py-22">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
            <div>
              <div className="inline-flex items-center gap-2 font-[var(--font-mono)] text-[11px] text-blue-300">
                <Eye className="h-3.5 w-3.5" />
                Signature Feature
              </div>
              <h2 className="mt-3 text-3xl font-semibold leading-tight text-white sm:text-4xl">
                Evidence Lens puts proof under a microscope.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-300">
                Switch into Evidence Lens to inspect every phrase in the client&apos;s untouched
                message. Emerald marks verified requirements, amber flags vague language, coral
                exposes contradictions, and missing topics stay visibly outside the document.
              </p>

              <div className="mt-7 grid grid-cols-2 gap-4 border-t border-white/10 pt-6 text-xs">
                <div>
                  <div className="font-semibold text-white">Source</div>
                  <p className="mt-1 text-slate-400">Exact verbatim words from the client.</p>
                </div>
                <div>
                  <div className="font-semibold text-white">Interpretation</div>
                  <p className="mt-1 text-slate-400">Structured requirement BriefReady extracted.</p>
                </div>
                <div>
                  <div className="font-semibold text-white">Verification</div>
                  <p className="mt-1 text-slate-400">Deterministic rule match — never assumed.</p>
                </div>
                <div>
                  <div className="font-semibold text-white">Action</div>
                  <p className="mt-1 text-slate-400">Edit, clarify, or resolve conflicts inline.</p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-white/15 bg-[var(--color-dark-workspace)] p-6 space-y-5">
              <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-white/10 pb-3">
                <span className="font-[var(--font-mono)]">evidence_lens_preview</span>
                <span>Original message untouched</span>
              </div>

              <div className="text-[16px] leading-[1.9] text-slate-200">
                &ldquo;Need a{' '}
                <span className="rounded bg-amber-500/25 px-1 py-0.5 text-amber-200 border-b border-amber-400">
                  modern website
                </span>{' '}
                for my bakery. Add a{' '}
                <span className="rounded bg-emerald-500/25 px-1 py-0.5 text-emerald-200 border-b border-emerald-400">
                  menu and contact page
                </span>
                . Need it{' '}
                <span className="rounded bg-amber-500/25 px-1 py-0.5 text-amber-200 border-b border-amber-400">
                  before the festival
                </span>
                . Actually, make it{' '}
                <span className="rounded bg-rose-500/25 px-1 py-0.5 text-rose-200 underline decoration-rose-400 decoration-wavy underline-offset-4">
                  one single-page site
                </span>
                .&rdquo;
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3 text-xs pt-2">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                  </div>
                  <p className="mt-1 text-slate-300">Menu &amp; contact page</p>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="inline-flex items-center gap-1 font-semibold text-amber-300">
                    <AlertCircle className="h-3.5 w-3.5" /> Unclear
                  </div>
                  <p className="mt-1 text-slate-300">&ldquo;Modern&rdquo; &amp; festival date</p>
                </div>
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3">
                  <div className="inline-flex items-center gap-1 font-semibold text-rose-300">
                    <GitCompareArrows className="h-3.5 w-3.5" /> Conflict
                  </div>
                  <p className="mt-1 text-slate-300">Multi-page vs single-page</p>
                </div>
              </div>

              <div className="rounded-lg border border-dashed border-white/20 bg-white/5 px-3.5 py-2.5 flex items-center justify-between text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <CircleDashed className="h-3.5 w-3.5 text-rose-300" />
                  Missing outside source: Content owner · Definition of done
                </span>
                <button
                  type="button"
                  onClick={() => onTryDemo('bakery')}
                  className="font-semibold text-blue-300 hover:underline whitespace-nowrap"
                >
                  Try live
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Three Pillars of Trust */}
      <section className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8 sm:py-22">
        <div className="grid gap-8 md:grid-cols-3 border-t border-[var(--color-hairline)] pt-10">
          <div>
            <Quote className="h-5 w-5 text-[var(--color-accent)]" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-[var(--color-ink)]">
              Proof over polish
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
              Any chatbot can write a neat summary. BriefReady refuses to mark a requirement
              Verified unless the exact quote exists inside the client&apos;s words.
            </p>
          </div>
          <div>
            <GitCompareArrows className="h-5 w-5 text-[var(--color-missing)]" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-[var(--color-ink)]">
              Conflicts surfaced early
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
              When a follow-up reply disagrees with an earlier promise, the Clarity Canvas draws a
              direct contradiction link showing both quotes side by side.
            </p>
          </div>
          <div>
            <MessageSquarePlus className="h-5 w-5 text-[var(--color-confirmed)]" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-[var(--color-ink)]">
              Living project map
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
              Paste the client&apos;s reply to transform unresolved branches into solid verified
              nodes, with a complete Before / After diff and exportable brief.
            </p>
          </div>
        </div>

        {/* Final Editorial CTA */}
        <div className="mt-16 flex flex-col items-start justify-between gap-6 rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-7 py-10 sm:flex-row sm:items-center sm:px-10">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold text-[var(--color-ink)] sm:text-3xl">
              Step into the Clarity Canvas.
            </h2>
            <p className="mt-2 text-sm text-[var(--color-ink-muted)]">
              Paste any messy client request or walk through the interactive bakery project demo.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={onAnalyzeRequest}
              className="rounded-md bg-[var(--color-accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
            >
              Analyze a Request
            </button>
            <button
              type="button"
              onClick={() => onTryDemo('bakery')}
              className="rounded-md border border-[var(--color-hairline-strong)] bg-white px-5 py-2.5 text-sm font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory)] whitespace-nowrap"
            >
              Open Live Demo
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[var(--color-hairline)] bg-[var(--color-ivory-bright)]">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-5 py-7 text-xs text-[var(--color-ink-subtle)] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="font-[var(--font-display)] text-sm font-semibold text-[var(--color-ink)]">
              BriefReady
            </span>
            <span aria-hidden="true">·</span>
            <span>Team DoomHackers · HACKTHEFUTURE 2026</span>
          </div>
          <div>Arjun Sharma · Viraj Wakure · Koushik Sanapala · Yash Rathod</div>
        </div>
      </footer>
    </div>
  );
}
