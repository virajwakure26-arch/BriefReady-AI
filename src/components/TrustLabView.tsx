import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  LayoutGrid,
  Loader2,
  Play,
  ShieldCheck,
  Table2,
  XCircle,
} from 'lucide-react';
import type { EvidenceStatus, ExportFormat, TrustLabReport } from '../../shared/types.js';

function statusClass(status: EvidenceStatus): string {
  if (status === 'CONFIRMED') return 'text-[var(--color-confirmed)]';
  if (status === 'CONFLICT' || status === 'MISSING') return 'text-[var(--color-missing)]';
  return 'text-[var(--color-unclear)]';
}

export function TrustLabView() {
  const [report, setReport] = useState<TrustLabReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [filter, setFilter] = useState<'all' | 'passed' | 'failed' | 'detections'>('all');
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  const exportReport = async (format: ExportFormat) => {
    setExportingFormat(format);
    setError(null);
    try {
      const res = await fetch('/api/trust-lab/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not export AI Trust Report.');
      }
      const blob = await res.blob();
      const ext = format === 'markdown' ? 'md' : format;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `briefready-ai-trust-report.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export AI Trust Report.');
    } finally {
      setExportingFormat(null);
    }
  };

  const runSuite = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/trust-lab/run');
      const data = (await res.json()) as { report?: TrustLabReport; error?: string };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Could not run AI Trust Lab checks.');
      }
      setReport(data.report);
      if (data.report.cases.length > 0 && !expandedId) {
        setExpandedId(data.report.cases[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run verification checks.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSuite();
  }, []);

  const filteredCases = useMemo(() => {
    if (!report) return [];
    return report.cases.filter((tc) => {
      if (filter === 'passed') return tc.passed;
      if (filter === 'failed') return !tc.passed;
      if (filter === 'detections') {
        return (
          (tc.verificationFailures ?? 0) > 0 ||
          (tc.unsupportedClaimDetections ?? 0) > 0 ||
          (tc.contradictionDetections ?? 0) > 0
        );
      }
      return true;
    });
  }, [report, filter]);

  return (
    <div className="mx-auto max-w-[1080px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--color-hairline-strong)] pb-5">
        <div>
          <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
            <FlaskConical className="h-3.5 w-3.5" />
            AI Trust Lab · Advanced Evidence Verification
          </div>
          <h2 className="mt-1 text-3xl font-semibold text-[var(--color-ink)]">
            Proof over promises
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            Runs 10 real test scenarios against BriefReady&apos;s quote verifier, contradiction detector, anti-hallucination guard, and reply-history merger. Every metric below is computed directly from live executed tests.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-0.5">
            {(['pdf', 'markdown', 'json', 'html'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                disabled={exportingFormat !== null || !report}
                onClick={() => exportReport(fmt)}
                className="inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px] font-semibold uppercase text-[var(--color-ink-muted)] hover:bg-white hover:text-[var(--color-ink)] disabled:opacity-45"
                title={`Export AI Trust Report as ${fmt.toUpperCase()}`}
              >
                {exportingFormat === fmt ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Download className="h-3 w-3" />
                )}
                {fmt === 'markdown' ? 'MD' : fmt.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={runSuite}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {loading ? 'Running suite…' : 'Run Test Suite'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-300 bg-[var(--color-missing-tint)] px-4 py-3 text-xs text-rose-950">
          {error}
        </div>
      )}

      {/* 6 Live Executed Metrics Ledger */}
      {report && (
        <section className="space-y-2">
          <div className="grid grid-cols-2 divide-y divide-[var(--color-hairline)] overflow-hidden rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
            <div className="p-4">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Total tests
              </div>
              <div className="mt-1.5 font-[var(--font-display)] text-2xl font-semibold text-[var(--color-ink)] tabular-nums">
                {report.totalTests}
              </div>
            </div>
            <div className="p-4">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Passed tests
              </div>
              <div className="mt-1.5 font-[var(--font-display)] text-2xl font-semibold text-[var(--color-confirmed)] tabular-nums">
                {report.passedCount}
              </div>
            </div>
            <div className="p-4">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Failed tests
              </div>
              <div
                className={`mt-1.5 font-[var(--font-display)] text-2xl font-semibold tabular-nums ${
                  report.failedCount === 0 ? 'text-[var(--color-ink)]' : 'text-[var(--color-missing)]'
                }`}
              >
                {report.failedCount}
              </div>
            </div>
            <div className="p-4">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Verification failures
              </div>
              <div className="mt-1.5 font-[var(--font-display)] text-2xl font-semibold text-[var(--color-unclear)] tabular-nums">
                {report.verificationFailures ?? 0}
              </div>
            </div>
            <div className="p-4">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Unsupported claims
              </div>
              <div className="mt-1.5 font-[var(--font-display)] text-2xl font-semibold text-[var(--color-accent)] tabular-nums">
                {report.unsupportedClaimDetections ?? 0}
              </div>
            </div>
            <div className="p-4">
              <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                Contradictions
              </div>
              <div className="mt-1.5 font-[var(--font-display)] text-2xl font-semibold text-[var(--color-missing)] tabular-nums">
                {report.contradictionDetections ?? 0}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--color-ink-subtle)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Engine: {report.engine} · Live run at {new Date(report.executedAt).toLocaleTimeString()}
            </span>
            <span>Counts reflect actual verifier downgrades and conflict detections caught during execution.</span>
          </div>
        </section>
      )}

      {/* Controls: Filter + Cards/Table View Switcher */}
      {report && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `All (${report.totalTests})`],
                ['passed', `Passed (${report.passedCount})`],
                ['failed', `Failed (${report.failedCount})`],
                ['detections', 'Detections caught'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap ${
                  filter === key
                    ? 'bg-[var(--color-ink)] text-white'
                    : 'border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-semibold ${
                viewMode === 'cards' ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]'
              }`}
            >
              <LayoutGrid className="h-3 w-3" /> Test cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-semibold ${
                viewMode === 'table' ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]'
              }`}
            >
              <Table2 className="h-3 w-3" /> Results table
            </button>
          </div>
        </div>
      )}

      {loading && !report && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-stone-200/70" />
          ))}
        </div>
      )}

      {/* Results Display: Cards */}
      {report && viewMode === 'cards' && (
        <div className="space-y-2.5">
          {filteredCases.map((tc, index) => {
            const isOpen = expandedId === tc.id;
            const num = tc.testNumber ?? index + 1;
            return (
              <article
                key={tc.id}
                className={`rounded-xl border bg-[var(--color-ivory-bright)] overflow-hidden transition-colors ${
                  tc.passed ? 'border-[var(--color-hairline-strong)]' : 'border-rose-400'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : tc.id)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[var(--color-ivory)]/60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {tc.passed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-confirmed)]" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-[var(--color-missing)]" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                          {String(num).padStart(2, '0')}
                        </span>
                        <span className="text-sm font-semibold text-[var(--color-ink)]">
                          {tc.name}
                        </span>
                        <span className="text-[11px] text-[var(--color-ink-subtle)]">
                          · {tc.category}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {(tc.statusesObserved ?? []).length > 0 && (
                      <span
                        className={`hidden sm:inline font-[var(--font-mono)] text-[10px] font-semibold ${statusClass(
                          tc.statusesObserved![0]
                        )}`}
                      >
                        {tc.statusesObserved![0]}
                      </span>
                    )}
                    <span
                      className={`font-[var(--font-mono)] text-[11px] font-semibold uppercase ${
                        tc.passed ? 'text-[var(--color-confirmed)]' : 'text-[var(--color-missing)]'
                      }`}
                    >
                      {tc.passed ? 'Pass' : 'Fail'}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-[var(--color-ink-subtle)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[var(--color-ink-subtle)]" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-[var(--color-hairline)] bg-white p-5 text-xs space-y-3">
                    <div>
                      <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                        Input message
                      </div>
                      <pre className="mt-1 whitespace-pre-wrap rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory)] p-3 font-[var(--font-sans)] text-[12px] text-[var(--color-ink)]">
                        {tc.inputMessage}
                      </pre>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-md border border-[var(--color-hairline)] p-3">
                        <div className="font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                          Expected result
                        </div>
                        <p className="mt-1 text-[var(--color-ink)]">{tc.expectedResult}</p>
                      </div>
                      <div
                        className={`rounded-md border p-3 ${
                          tc.passed
                            ? 'border-emerald-200 bg-[var(--color-confirmed-tint)]/60'
                            : 'border-rose-300 bg-[var(--color-missing-tint)]'
                        }`}
                      >
                        <div
                          className={`font-[var(--font-mono)] text-[10px] uppercase ${
                            tc.passed ? 'text-[var(--color-confirmed)]' : 'text-[var(--color-missing)]'
                          }`}
                        >
                          Actual result
                        </div>
                        <p className="mt-1 text-[var(--color-ink)]">{tc.actualResult}</p>
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <span className="font-semibold text-[var(--color-ink)]">Explanation: </span>
                        <span className="text-[var(--color-ink-muted)]">{tc.explanation}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--color-ink)]">Evidence check: </span>
                        <span className="text-[var(--color-ink-muted)]">{tc.evidenceVerification}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 border-t border-[var(--color-hairline)] pt-2.5 font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                      <span>Verification failures: {tc.verificationFailures ?? 0}</span>
                      <span>Unsupported claims: {tc.unsupportedClaimDetections ?? 0}</span>
                      <span>Contradictions: {tc.contradictionDetections ?? 0}</span>
                      {typeof tc.durationMs === 'number' && <span>Runtime: {tc.durationMs.toFixed(2)} ms</span>}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Results Display: Professional Detailed Table */}
      {report && viewMode === 'table' && (
        <div className="overflow-x-auto rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)]">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[var(--color-hairline-strong)] bg-[var(--color-ivory)] font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Scenario</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-4 py-3">Evidence Check</th>
                <th className="px-4 py-3 text-right">Verif. Fail</th>
                <th className="px-4 py-3 text-right">Unsupported</th>
                <th className="px-4 py-3 text-right">Conflicts</th>
                <th className="px-4 py-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-hairline)] bg-white">
              {filteredCases.map((tc, index) => (
                <tr key={tc.id} className="hover:bg-[var(--color-ivory)]/50">
                  <td className="px-4 py-3 font-[var(--font-mono)] text-[var(--color-ink-subtle)] tabular-nums">
                    {String(tc.testNumber ?? index + 1).padStart(2, '0')}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--color-ink)]">{tc.name}</td>
                  <td className="px-4 py-3 text-[var(--color-ink-muted)]">{tc.category}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 font-[var(--font-mono)] text-[11px] font-semibold uppercase ${
                        tc.passed ? 'text-[var(--color-confirmed)]' : 'text-[var(--color-missing)]'
                      }`}
                    >
                      {tc.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {tc.passed ? 'Pass' : 'Fail'}
                    </span>
                  </td>
                  <td className="max-w-[260px] px-4 py-3 text-[var(--color-ink-muted)]">
                    <span className="line-clamp-2">{tc.evidenceVerification}</span>
                  </td>
                  <td className="px-4 py-3 text-right font-[var(--font-mono)] tabular-nums text-[var(--color-ink)]">
                    {tc.verificationFailures ?? 0}
                  </td>
                  <td className="px-4 py-3 text-right font-[var(--font-mono)] tabular-nums text-[var(--color-ink)]">
                    {tc.unsupportedClaimDetections ?? 0}
                  </td>
                  <td className="px-4 py-3 text-right font-[var(--font-mono)] tabular-nums text-[var(--color-ink)]">
                    {tc.contradictionDetections ?? 0}
                  </td>
                  <td className="px-4 py-3 text-right font-[var(--font-mono)] tabular-nums text-[var(--color-ink-subtle)]">
                    {typeof tc.durationMs === 'number' ? `${tc.durationMs.toFixed(1)}ms` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
