import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Eraser,
  FileCheck2,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PRESET_REQUESTS } from '../data/presets.js';
import { detectSensitiveData } from '../utils/safety.js';

const MAX_LENGTH = 12_000;

interface NewRequestViewProps {
  isSubmitting: boolean;
  error: string | null;
  onSubmit: (text: string, mode?: 'gemini' | 'rule-based') => void;
  onTryDemo: (variant: 'vague' | 'bakery') => void;
  onClearError: () => void;
}

export function NewRequestView({
  isSubmitting,
  error,
  onSubmit,
  onTryDemo,
  onClearError,
}: NewRequestViewProps) {
  const [text, setText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const sensitiveHits = useMemo(() => detectSensitiveData(text), [text]);
  const isOverLimit = text.length > MAX_LENGTH;

  const validateAndRun = (mode: 'gemini' | 'rule-based') => {
    const trimmed = text.trim();
    if (!trimmed) {
      setValidationError('Paste a client message first, or click Sample Request / Try Demo.');
      return;
    }
    if (trimmed.length < 6) {
      setValidationError('Enter a complete sentence or request so BriefReady can verify quotes.');
      return;
    }
    if (trimmed.length > MAX_LENGTH) {
      setValidationError(`Please keep the message under ${MAX_LENGTH.toLocaleString()} characters.`);
      return;
    }
    setValidationError(null);
    onClearError();
    onSubmit(trimmed, mode);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    validateAndRun('gemini');
  };

  const applyPreset = (presetText: string) => {
    setText(presetText);
    setValidationError(null);
    onClearError();
  };

  return (
    <div className="mx-auto flex w-full max-w-[940px] flex-col px-5 py-8 sm:px-8 sm:py-10">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold text-[var(--color-accent)]">
          Core rule: no quote from the client, no Confirmed label
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[var(--color-navy)] sm:text-[34px]">
          Analyze a client request
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--color-ink-muted)]">
          Paste the original message word-for-word. BriefReady runs extraction, programmatic quote
          verification, vague-word detection, the 10-point gap checklist, and contradiction checks.
        </p>
      </div>

      {/* Main paste form */}
      <form
        onSubmit={handleSubmit}
        className="mt-6 rounded-xl border border-[var(--color-hairline)] bg-white p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="client-message-input"
            className="text-sm font-semibold text-[var(--color-navy)]"
          >
            Client&apos;s original message
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyPreset(PRESET_REQUESTS[0].text)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] whitespace-nowrap"
            >
              Sample Request
            </button>
            <button
              type="button"
              onClick={() => onTryDemo('vague')}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              Try Demo
            </button>
            <button
              type="button"
              onClick={() => {
                setText('');
                setValidationError(null);
                onClearError();
              }}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap"
            >
              <Eraser className="h-3 w-3" />
              Clear
            </button>
            <span
              className={`font-[var(--font-mono)] text-xs tabular-nums ${
                isOverLimit ? 'text-[var(--color-missing)] font-semibold' : 'text-slate-400'
              }`}
            >
              {text.length.toLocaleString()} / {MAX_LENGTH.toLocaleString()}
            </span>
          </div>
        </div>

        <textarea
          id="client-message-input"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (validationError) setValidationError(null);
            if (error) onClearError();
          }}
          placeholder="Hi, I need a website for my bakery with a menu and contact page. Should look modern. Need it before the festival."
          rows={6}
          className="mt-2.5 w-full resize-y rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-4 py-3 text-[15px] leading-relaxed text-[var(--color-ink)] placeholder:text-slate-400 focus:border-[var(--color-accent)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/15"
        />

        {/* Loading pipeline indicator */}
        {isSubmitting && (
          <div className="mt-3 rounded-lg border border-indigo-200 bg-[var(--color-accent-soft)] px-4 py-3 text-xs text-indigo-950">
            <div className="flex items-center gap-2 font-semibold">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-accent)]" />
              Running verification pipeline…
            </div>
            <p className="mt-1 text-[11px] text-indigo-900/80">
              AI Extraction → Quote Verification → Vague Language Detection → Gap Checklist → Contradiction Detection
            </p>
          </div>
        )}

        {/* Privacy warning */}
        {sensitiveHits.length > 0 && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-[var(--color-unclear-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-amber-950"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-unclear)]" />
            <div>
              <span className="font-semibold">Privacy warning:</span>{' '}
              Detected {sensitiveHits.map((h) => h.label).join(', ')}. Please remove passwords,
              OTPs, card numbers, or API keys before submitting.
            </div>
          </div>
        )}

        {/* Validation / API Error with explicit retry & fallback options */}
        {(validationError || error) && (
          <div
            role="alert"
            className="mt-3 flex flex-col gap-3 rounded-lg border border-red-200 bg-[var(--color-missing-bg)] px-3.5 py-3 text-xs text-red-950 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-missing)]" />
              <span>{validationError || error}</span>
            </div>
            {error && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => validateAndRun('gemini')}
                  className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-900 hover:bg-red-50 whitespace-nowrap"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry AI
                </button>
                <button
                  type="button"
                  onClick={() => validateAndRun('rule-based')}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--color-navy)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--color-navy-hover)] whitespace-nowrap"
                >
                  <Cpu className="h-3 w-3" />
                  Use rule-based fallback
                </button>
                <button
                  type="button"
                  onClick={() => onTryDemo('bakery')}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[var(--color-navy)] hover:bg-slate-50 whitespace-nowrap"
                >
                  <FileCheck2 className="h-3 w-3" />
                  Open sample
                </button>
              </div>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            Reminder: Do not paste passwords or payment details · Client text is treated as data only
          </p>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isSubmitting || isOverLimit || !text.trim()}
              onClick={() => validateAndRun('rule-based')}
              className="rounded-lg border border-[var(--color-hairline)] bg-white px-3.5 py-2.5 text-xs font-semibold text-[var(--color-navy)] transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              Rule-based only
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isOverLimit}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing…
                </>
              ) : (
                <>
                  Analyze Request
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Preset test requests */}
      <section className="mt-8">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-sm font-semibold text-[var(--color-navy)]">
            Quick test scenarios
          </h2>
          <span className="text-xs text-slate-500">Click to load into the editor</span>
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {PRESET_REQUESTS.map((preset) => {
            const active = text.trim() === preset.text.trim();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.text)}
                className={`flex flex-col rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]'
                    : 'border-[var(--color-hairline)] bg-white hover:border-slate-300'
                }`}
              >
                <span className="text-[13px] font-semibold text-[var(--color-navy)]">
                  {preset.label}
                </span>
                <span className="mt-1 text-xs leading-snug text-slate-500">
                  {preset.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
