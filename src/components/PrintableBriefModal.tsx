import { Download, Printer, ShieldCheck, X } from 'lucide-react';
import type { BriefRecord } from '../../shared/types.js';
import { deriveDeliverablesFromBrief } from '../utils/clarity.js';

interface PrintableBriefModalProps {
  open: boolean;
  brief: BriefRecord;
  markdown: string;
  onClose: () => void;
  onDownloadMarkdown: () => void;
  onRecordExportPdf?: () => void;
  onOpenExportCenter?: () => void;
}

export function PrintableBriefModal({
  open,
  brief,
  markdown,
  onClose,
  onDownloadMarkdown,
  onRecordExportPdf,
  onOpenExportCenter,
}: PrintableBriefModalProps) {
  if (!open) return null;

  const deliverables = deriveDeliverablesFromBrief(brief);
  const confirmedDeliverables = deliverables.filter((d) => !d.isUnresolved);
  const missingItems = brief.items.filter((i) => i.label === 'missing');
  const openQuestions = brief.questions.filter((q) => !q.answered);
  const verifiedApproval = brief.verifiedApprovals?.[0] ?? null;

  const confirmedTimeline = brief.items.find(
    (i) => i.categoryKey === 'deadline' && i.label === 'confirmed'
  );
  const confirmedBudget = brief.items.find(
    (i) => i.categoryKey === 'budget' && i.label === 'confirmed'
  );

  const exportTime = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 print-only-full"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-export-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-[860px] flex-col rounded-2xl border border-[var(--color-hairline-strong)] bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] px-6 py-4 no-print">
          <div>
            <h2 id="pdf-export-title" className="text-base font-semibold text-[var(--color-ink)] font-[var(--font-sans)]">
              Client-Ready Project Brief Export
            </h2>
            <p className="text-xs text-[var(--color-ink-subtle)]">
              Choose &ldquo;Save as PDF&rdquo; in your print dialog for a clean executive document.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDownloadMarkdown}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)]"
            >
              <Download className="h-3.5 w-3.5" /> .md
            </button>
            {onOpenExportCenter && (
              <button
                type="button"
                onClick={onOpenExportCenter}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-accent)] bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-accent)]"
              >
                Open Export Center
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onRecordExportPdf?.();
                window.print();
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              <Printer className="h-3.5 w-3.5" /> Print / Save as PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Content */}
        <article className="flex-1 overflow-y-auto bg-white p-8 sm:p-12 space-y-8 text-[var(--color-ink)]">
          {/* Executive Header */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[var(--color-ink)] pb-5">
            <div>
              <div className="font-[var(--font-mono)] text-[10px] uppercase tracking-widest text-[var(--color-accent)]">
                BriefReady · Evidence-Backed Project Specification
              </div>
              <h1 className="mt-1.5 text-3xl font-semibold">{brief.title}</h1>
              <p className="mt-1 text-xs text-[var(--color-ink-subtle)]">
                Generated {exportTime} · Version {brief.versions.length}
              </p>
            </div>
            <div className="text-right text-xs">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Approval Status
              </div>
              <div
                className={`mt-1 font-semibold ${
                  verifiedApproval ? 'text-[var(--color-confirmed)]' : 'text-[var(--color-unclear)]'
                }`}
              >
                {verifiedApproval
                  ? 'Client Approved (Token Verified)'
                  : (brief.approvalStatus ?? 'draft').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
              </div>
            </div>
          </header>

          {/* Overview */}
          <section className="space-y-1.5">
            <h2 className="text-sm font-semibold uppercase tracking-wider font-[var(--font-mono)] text-[var(--color-ink-subtle)]">
              Project Overview
            </h2>
            <p className="text-sm leading-relaxed text-[var(--color-ink)]">
              {brief.briefSections?.projectOverview ||
                'Every confirmed requirement below is backed by an exact quote from client messages. Unmentioned or ambiguous items remain clearly marked.'}
            </p>
          </section>

          {/* Timeline & Budget (Shown ONLY when supplied/confirmed) */}
          {(confirmedTimeline || confirmedBudget) && (
            <section className="grid gap-4 sm:grid-cols-2 border-y border-[var(--color-hairline)] py-4">
              {confirmedTimeline && (
                <div>
                  <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                    Confirmed Timeline
                  </div>
                  <div className="mt-1 text-sm font-semibold">{confirmedTimeline.value}</div>
                  {confirmedTimeline.sourceQuote && (
                    <div className="text-xs italic text-[var(--color-ink-muted)]">
                      &ldquo;{confirmedTimeline.sourceQuote}&rdquo;
                    </div>
                  )}
                </div>
              )}
              {confirmedBudget && (
                <div>
                  <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                    Confirmed Budget
                  </div>
                  <div className="mt-1 text-sm font-semibold">{confirmedBudget.value}</div>
                  {confirmedBudget.sourceQuote && (
                    <div className="text-xs italic text-[var(--color-ink-muted)]">
                      &ldquo;{confirmedBudget.sourceQuote}&rdquo;
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Verified Requirements Table */}
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold uppercase tracking-wider font-[var(--font-mono)] text-[var(--color-ink-subtle)]">
              Requirements &amp; Evidence
            </h2>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-ink)] text-left font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Requirement</th>
                  <th className="py-2">Supporting Client Quote</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-hairline)]">
                {brief.items.map((item) => {
                  const statusLabel =
                    item.contradiction && !item.contradiction.resolved
                      ? 'Conflict'
                      : item.label === 'confirmed'
                        ? 'Confirmed'
                        : item.label === 'unclear'
                          ? 'Unclear'
                          : 'Missing';
                  return (
                    <tr key={item.id} className="align-top">
                      <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">{item.category}</td>
                      <td className="py-2.5 pr-3 font-[var(--font-mono)] text-[10px] uppercase whitespace-nowrap">
                        {statusLabel}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--color-ink)]">{item.value}</td>
                      <td className="py-2.5 italic text-[var(--color-ink-muted)]">
                        {item.sourceQuote ? `"${item.sourceQuote}"` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* Deliverables */}
          <section className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider font-[var(--font-mono)] text-[var(--color-ink-subtle)]">
              Confirmed Deliverables ({confirmedDeliverables.length})
            </h2>
            {confirmedDeliverables.length === 0 ? (
              <p className="text-xs text-[var(--color-ink-muted)]">
                No deliverables confirmed yet.
              </p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {confirmedDeliverables.map((d) => (
                  <li key={d.id}>
                    <strong>{d.name}</strong> — {d.description}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Missing Info & Open Questions */}
          {(missingItems.length > 0 || openQuestions.length > 0) && (
            <section className="grid gap-6 sm:grid-cols-2">
              <div className="space-y-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider font-[var(--font-mono)] text-[var(--color-ink-subtle)]">
                  Missing Information
                </h2>
                <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--color-ink-muted)]">
                  {missingItems.map((m) => (
                    <li key={m.id}>
                      <strong className="text-[var(--color-ink)]">{m.category}:</strong> To be confirmed
                    </li>
                  ))}
                  {missingItems.length === 0 && <li>None</li>}
                </ul>
              </div>
              <div className="space-y-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider font-[var(--font-mono)] text-[var(--color-ink-subtle)]">
                  Open Clarification Questions
                </h2>
                <ol className="list-decimal space-y-1 pl-5 text-xs text-[var(--color-ink-muted)]">
                  {openQuestions.map((q) => (
                    <li key={q.id}>{q.text}</li>
                  ))}
                  {openQuestions.length === 0 && <li>None</li>}
                </ol>
              </div>
            </section>
          )}

          {/* Client Approval Block */}
          <footer className="rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory)] p-5 text-xs">
            {verifiedApproval ? (
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[var(--color-confirmed)] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-[var(--color-confirmed)]">
                    Verified Client Approval Recorded
                  </div>
                  <p>
                    Approved by <strong>{verifiedApproval.clientName}</strong>
                    {verifiedApproval.clientEmail ? ` (${verifiedApproval.clientEmail})` : ''} for{' '}
                    <strong>Version {verifiedApproval.versionNumber}</strong> on{' '}
                    {new Date(verifiedApproval.approvedAt).toLocaleString()}.
                  </p>
                  {verifiedApproval.note && (
                    <p className="italic text-[var(--color-ink-muted)]">
                      &ldquo;{verifiedApproval.note}&rdquo;
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-[var(--color-ink-muted)]">
                <strong className="text-[var(--color-ink)]">Approval status:</strong> Pending verified client approval via secure review link.
              </div>
            )}
          </footer>

          {/* Hidden markdown ref kept clean for accessibility */}
          <span className="sr-only">{markdown.length} characters</span>
        </article>
      </div>
    </div>
  );
}
