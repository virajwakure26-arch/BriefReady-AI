import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  BriefRecord,
  ExportDocumentType,
  ExportFormat,
  ExportHistoryRecord,
  ExportSectionKey,
} from '../../shared/types.js';

interface ExportCenterViewProps {
  brief: BriefRecord;
  authToken?: string | null;
  onBriefUpdated?: (brief: BriefRecord) => void;
  onNotify: (msg: string) => void;
}

const DOC_TYPES: Array<{
  id: ExportDocumentType;
  label: string;
  desc: string;
  defaultSections: ExportSectionKey[];
}> = [
  {
    id: 'complete_brief',
    label: 'Complete Project Brief',
    desc: 'Cover, overview, requirements, evidence, planning, clarifications & approval.',
    defaultSections: ['overview', 'requirements', 'evidence', 'planning', 'clarifications', 'approval'],
  },
  {
    id: 'requirements_only',
    label: 'Requirements Only',
    desc: 'Structured specification & deliverables for engineering handoff.',
    defaultSections: ['requirements', 'planning'],
  },
  {
    id: 'approval_report',
    label: 'Client Approval Report',
    desc: 'Distinguishes client-approved baseline scope from unresolved items.',
    defaultSections: ['overview', 'requirements', 'clarifications', 'approval'],
  },
  {
    id: 'scope_change_report',
    label: 'Scope Change Report',
    desc: 'Baseline vs. new requests, classifications & developer-approved estimates.',
    defaultSections: ['overview', 'scope_changes', 'approval'],
  },
  {
    id: 'evidence_verification_report',
    label: 'Evidence Verification Report',
    desc: 'Quote traceability, downgraded claims, and contradiction details.',
    defaultSections: ['requirements', 'evidence', 'clarifications'],
  },
  {
    id: 'ai_trust_report',
    label: 'AI Trust Lab Report',
    desc: 'Live executed verification tests — zero fabricated accuracy metrics.',
    defaultSections: ['ai_trust'],
  },
];

const ALL_SECTIONS: Array<{ key: ExportSectionKey; label: string }> = [
  { key: 'overview', label: 'Project Overview' },
  { key: 'requirements', label: 'Requirements' },
  { key: 'evidence', label: 'Evidence Verification' },
  { key: 'planning', label: 'Planning & Deliverables' },
  { key: 'clarifications', label: 'Client Clarifications' },
  { key: 'approval', label: 'Approval Information' },
  { key: 'scope_changes', label: 'Scope Changes' },
  { key: 'ai_trust', label: 'AI Trust Lab Results' },
];

const FORMATS: Array<{ id: ExportFormat; label: string; ext: string; Icon: typeof FileText }> = [
  { id: 'pdf', label: 'PDF', ext: '.pdf', Icon: Printer },
  { id: 'markdown', label: 'Markdown', ext: '.md', Icon: FileText },
  { id: 'json', label: 'JSON', ext: '.json', Icon: FileJson },
  { id: 'html', label: 'HTML', ext: '.html', Icon: Code2 },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExportCenterView({
  brief,
  authToken,
  onBriefUpdated,
  onNotify,
}: ExportCenterViewProps) {
  const latestVersionNumber =
    brief.versions[brief.versions.length - 1]?.versionNumber ?? Math.max(1, brief.versions.length);

  const [documentType, setDocumentType] = useState<ExportDocumentType>('complete_brief');
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [versionNumber, setVersionNumber] = useState<number>(latestVersionNumber);
  const [sections, setSections] = useState<ExportSectionKey[]>(DOC_TYPES[0].defaultSections);
  const [coverOpen, setCoverOpen] = useState(false);

  const [clientName, setClientName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [developerName, setDeveloperName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [businessObjectives, setBusinessObjectives] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [projectGoals, setProjectGoals] = useState('');

  const [activeTab, setActiveTab] = useState<'preview' | 'history'>('preview');
  const [previewMode, setPreviewMode] = useState<'rendered' | 'markdown' | 'json'>('rendered');
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [previewMarkdown, setPreviewMarkdown] = useState<string>('');
  const [previewJson, setPreviewJson] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{
    record: ExportHistoryRecord;
    downloadUrl: string;
  } | null>(null);

  const [history, setHistory] = useState<ExportHistoryRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    setVersionNumber(latestVersionNumber);
  }, [brief.id, latestVersionNumber]);

  const headers = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = {};
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const coverPayload = useMemo(
    () => ({
      clientName: clientName.trim() || undefined,
      companyName: companyName.trim() || undefined,
      developerName: developerName.trim() || undefined,
      projectDescription: projectDescription.trim() || undefined,
      businessObjectives: businessObjectives.trim() || undefined,
      targetAudience: targetAudience.trim() || undefined,
      projectGoals: projectGoals.trim() || undefined,
    }),
    [
      clientName,
      companyName,
      developerName,
      projectDescription,
      businessObjectives,
      targetAudience,
      projectGoals,
    ]
  );

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(brief.id)}/exports`, {
        headers,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { exports?: ExportHistoryRecord[] };
      setHistory(data.exports ?? []);
    } catch {
      // non-blocking history load
    } finally {
      setHistoryLoading(false);
    }
  }, [brief.id, headers]);

  const refreshPreview = useCallback(async () => {
    if (sections.length === 0) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(brief.id)}/exports/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          documentType,
          format,
          versionNumber,
          sections,
          cover: coverPayload,
        }),
      });
      const data = (await res.json()) as {
        previewHtml?: string;
        previewMarkdown?: string;
        previewJson?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate document preview.');
      }
      setPreviewHtml(data.previewHtml ?? '');
      setPreviewMarkdown(data.previewMarkdown ?? '');
      setPreviewJson(data.previewJson ?? '');
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to load preview.');
    } finally {
      setPreviewLoading(false);
    }
  }, [brief.id, coverPayload, documentType, format, headers, sections, versionNumber]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    const timer = setTimeout(() => {
      refreshPreview();
    }, 240);
    return () => clearTimeout(timer);
  }, [refreshPreview]);

  const handleSelectDocType = (nextType: ExportDocumentType) => {
    setDocumentType(nextType);
    const preset = DOC_TYPES.find((d) => d.id === nextType);
    if (preset) setSections(preset.defaultSections);
  };

  const toggleSection = (key: ExportSectionKey) => {
    setSections((prev) =>
      prev.includes(key) ? (prev.length > 1 ? prev.filter((s) => s !== key) : prev) : [...prev, key]
    );
  };

  const triggerAuthenticatedDownload = async (
    exportId: string,
    filename: string,
    explicitUrl?: string
  ) => {
    setDownloadingId(exportId);
    try {
      const url =
        explicitUrl ??
        `/api/briefs/${encodeURIComponent(brief.id)}/exports/${encodeURIComponent(exportId)}/download`;
      const res = await fetch(url, { headers });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Download failed.');
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      onNotify(`Downloaded ${filename}`);
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : 'Could not download export.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleGenerate = async () => {
    if (sections.length === 0) {
      setGenerateError('Select at least one section to include.');
      return;
    }
    setGenerating(true);
    setGenerateError(null);
    setProgressStage('Compiling saved version snapshot…');
    try {
      await new Promise((r) => setTimeout(r, 120));
      setProgressStage(
        format === 'pdf'
          ? 'Rendering multi-page consultancy PDF…'
          : `Generating ${format.toUpperCase()} document…`
      );
      const res = await fetch(`/api/briefs/${encodeURIComponent(brief.id)}/exports/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          documentType,
          format,
          versionNumber,
          sections,
          cover: coverPayload,
        }),
      });
      const data = (await res.json()) as {
        exportRecord?: ExportHistoryRecord;
        downloadUrl?: string;
        brief?: BriefRecord;
        error?: string;
      };
      if (!res.ok || !data.exportRecord || !data.downloadUrl) {
        throw new Error(data.error || 'Export generation failed.');
      }

      setProgressStage('Saving immutable snapshot to export history…');
      setLastExport({ record: data.exportRecord, downloadUrl: data.downloadUrl });
      if (data.brief && onBriefUpdated) {
        onBriefUpdated(data.brief);
      }
      await fetchHistory();
      await triggerAuthenticatedDownload(
        data.exportRecord.id,
        data.exportRecord.filename,
        data.downloadUrl
      );
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : 'Unable to generate document export.');
    } finally {
      setGenerating(false);
      setProgressStage(null);
    }
  };

  const isHistoricalSelected = versionNumber < latestVersionNumber;
  const approvedVersion = brief.approvedVersionNumber ?? null;

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-[var(--color-ivory)] overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] px-5 py-3.5 shrink-0">
        <div>
          <div className="inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[10px] uppercase tracking-wider text-[var(--color-accent)]">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Center · Client-Ready Documentation
          </div>
          <h2 className="mt-0.5 text-xl font-semibold text-[var(--color-ink)]">
            {brief.title}
          </h2>
        </div>

        <div className="inline-flex items-center rounded-md border border-[var(--color-hairline)] bg-[var(--color-ivory)] p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-semibold ${
              activeTab === 'preview'
                ? 'bg-[var(--color-ink)] text-white'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" /> Document Preview
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('history');
              fetchHistory();
            }}
            className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-semibold ${
              activeTab === 'history'
                ? 'bg-[var(--color-ink)] text-white'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            <History className="h-3.5 w-3.5" /> Export History ({history.length})
          </button>
        </div>
      </div>

      {/* Main Responsive Split */}
      <div className="grid flex-1 min-h-0 lg:grid-cols-[360px_1fr] overflow-y-auto lg:overflow-hidden">
        {/* Left Configuration Column */}
        <aside className="border-b lg:border-b-0 lg:border-r border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] p-5 pb-28 lg:overflow-y-auto space-y-5">
          {/* Document Type */}
          <div className="space-y-2">
            <label className="font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-subtle)]">
              Document Type
            </label>
            <div className="space-y-1.5">
              {DOC_TYPES.map((dt) => {
                const selected = documentType === dt.id;
                return (
                  <button
                    key={dt.id}
                    type="button"
                    onClick={() => handleSelectDocType(dt.id)}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]/70'
                        : 'border-[var(--color-hairline)] bg-white hover:border-[var(--color-hairline-strong)]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--color-ink)]">{dt.label}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[var(--color-ink-muted)]">
                      {dt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Version Picker */}
          <div className="space-y-1.5">
            <label
              htmlFor="export-version-select"
              className="font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-subtle)]"
            >
              Project Version Snapshot
            </label>
            <select
              id="export-version-select"
              value={versionNumber}
              onChange={(e) => setVersionNumber(Number(e.target.value))}
              className="w-full rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-2 text-xs font-medium text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:outline-none"
            >
              {[...brief.versions].reverse().map((v) => {
                const isBaseline = approvedVersion === v.versionNumber;
                const isLatest = v.versionNumber === latestVersionNumber;
                return (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    v{v.versionNumber}
                    {isLatest ? ' (Latest)' : ''}
                    {isBaseline ? ' · Approved Baseline' : ''} — {v.summary.slice(0, 42)}
                  </option>
                );
              })}
            </select>
            {isHistoricalSelected && (
              <p className="text-[11px] text-[var(--color-unclear)]">
                Exporting historical snapshot v{versionNumber}. Newer versions will not be included.
              </p>
            )}
          </div>

          {/* Format Selection */}
          <div className="space-y-1.5">
            <div className="font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-subtle)]">
              Export Format
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {FORMATS.map(({ id, label, Icon }) => {
                const active = format === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setFormat(id);
                      if (id === 'markdown') setPreviewMode('markdown');
                      else if (id === 'json') setPreviewMode('json');
                      else setPreviewMode('rendered');
                    }}
                    className={`flex flex-col items-center gap-1 rounded-md border py-2 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-[var(--color-accent)] bg-[var(--color-ink)] text-white'
                        : 'border-[var(--color-hairline)] bg-white text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section Selection */}
          <div className="space-y-1.5">
            <div className="font-[var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[var(--color-ink-subtle)]">
              Included Sections ({sections.length})
            </div>
            <div className="grid grid-cols-1 gap-1 rounded-lg border border-[var(--color-hairline)] bg-white p-2.5">
              {ALL_SECTIONS.map((s) => {
                const checked = sections.includes(s.key);
                return (
                  <label
                    key={s.key}
                    className="flex items-center gap-2 rounded px-1.5 py-1 text-xs text-[var(--color-ink)] hover:bg-[var(--color-ivory)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSection(s.key)}
                      className="rounded border-[var(--color-hairline-strong)] accent-[var(--color-accent)]"
                    />
                    <span>{s.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Optional Cover Details */}
          <div className="rounded-lg border border-[var(--color-hairline)] bg-white">
            <button
              type="button"
              onClick={() => setCoverOpen((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold text-[var(--color-ink)]"
            >
              <span>Cover &amp; Overview Details (Optional)</span>
              {coverOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {coverOpen && (
              <div className="space-y-2.5 border-t border-[var(--color-hairline)] p-3 text-xs">
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Client name (auto-filled from portal/approval if blank)"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Developer company / studio name"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={developerName}
                  onChange={(e) => setDeveloperName(e.target.value)}
                  placeholder="Prepared by (developer name)"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={projectDescription}
                  onChange={(e) => setProjectDescription(e.target.value)}
                  placeholder="Project description override (optional)"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={businessObjectives}
                  onChange={(e) => setBusinessObjectives(e.target.value)}
                  placeholder="Business objectives (optional)"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="Target audience (optional)"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={projectGoals}
                  onChange={(e) => setProjectGoals(e.target.value)}
                  placeholder="Project goals (optional)"
                  className="w-full rounded border border-[var(--color-hairline)] px-2.5 py-1.5 focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>
            )}
          </div>

          {generateError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-[var(--color-missing-tint)] p-3 text-xs text-rose-950">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--color-missing)] mt-0.5" />
              <span>{generateError}</span>
            </div>
          )}

          {/* Generate Button & Progress */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={generating || sections.length === 0}
              onClick={handleGenerate}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[var(--color-accent-hover)] disabled:opacity-60"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating {format.toUpperCase()}…
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate &amp; Download {format.toUpperCase()}
                </>
              )}
            </button>
            {progressStage && (
              <p className="text-center text-[11px] font-medium text-[var(--color-accent)]">
                {progressStage}
              </p>
            )}
          </div>
        </aside>

        {/* Right Stage: Live Preview or Export History */}
        <main className="flex flex-1 min-h-0 flex-col pb-24 lg:overflow-hidden">
          {activeTab === 'preview' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] bg-[var(--color-ivory)] px-5 py-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-ink)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                    Version v{versionNumber}
                  </span>
                  <span className="text-[var(--color-ink-subtle)]">·</span>
                  <span className="text-[var(--color-ink-muted)]">
                    {sections.length} section{sections.length === 1 ? '' : 's'}
                  </span>
                  {lastExport && (
                    <>
                      <span className="text-[var(--color-ink-subtle)]">·</span>
                      <span className="inline-flex items-center gap-1 text-[var(--color-confirmed)] font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Saved {lastExport.record.format.toUpperCase()} ({formatBytes(lastExport.record.sizeBytes)})
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="inline-flex rounded border border-[var(--color-hairline)] bg-white p-0.5 text-[11px]">
                    {(['rendered', 'markdown', 'json'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPreviewMode(pm)}
                        className={`rounded px-2 py-0.5 font-medium ${
                          previewMode === pm
                            ? 'bg-[var(--color-ink)] text-white'
                            : 'text-[var(--color-ink-muted)]'
                        }`}
                      >
                        {pm === 'rendered' ? 'Document' : pm === 'markdown' ? 'MD' : 'JSON'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={refreshPreview}
                    disabled={previewLoading}
                    title="Refresh preview"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--color-hairline)] bg-white text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${previewLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {previewError && (
                <div className="m-4 rounded-lg border border-rose-300 bg-[var(--color-missing-tint)] px-4 py-3 text-xs text-rose-950">
                  {previewError}
                </div>
              )}

              <div className="flex-1 min-h-[480px] overflow-auto bg-[#e9e4da] p-3 sm:p-5">
                {previewLoading && !previewHtml ? (
                  <div className="flex h-64 items-center justify-center gap-2 text-xs text-[var(--color-ink-muted)]">
                    <Loader2 className="h-4 w-4 animate-spin" /> Rendering preview…
                  </div>
                ) : previewMode === 'rendered' ? (
                  <iframe
                    title="Document export preview"
                    sandbox=""
                    srcDoc={previewHtml}
                    className="h-full min-h-[620px] w-full rounded-lg border border-[var(--color-hairline-strong)] bg-white shadow-sm"
                  />
                ) : (
                  <pre className="mx-auto max-w-[900px] whitespace-pre-wrap break-words rounded-lg border border-[var(--color-hairline-strong)] bg-white p-5 font-[var(--font-mono)] text-[11px] leading-relaxed text-[var(--color-ink)] shadow-sm">
                    {previewMode === 'markdown' ? previewMarkdown : previewJson}
                  </pre>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                    Immutable Export History
                  </h3>
                  <p className="text-xs text-[var(--color-ink-muted)]">
                    Every generated document is frozen with the exact version snapshot used at export time.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchHistory}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--color-ink)]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-10 text-center text-xs text-[var(--color-ink-muted)]">
                  No documents exported yet. Choose a report type and click &ldquo;Generate &amp; Download&rdquo; to create your first archived export.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--color-hairline-strong)] bg-white">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="border-b border-[var(--color-hairline)] bg-[var(--color-ivory)] font-[var(--font-mono)] text-[10px] uppercase text-[var(--color-ink-subtle)]">
                      <tr>
                        <th className="px-4 py-3">Document Name</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Version</th>
                        <th className="px-4 py-3">Exported By</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Format</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-hairline)]">
                      {history.map((exp) => (
                        <tr key={exp.id} className="hover:bg-[var(--color-ivory)]/50">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[var(--color-ink)]">{exp.documentName}</div>
                            <div className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)]">
                              {exp.id} · {formatBytes(exp.sizeBytes)}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[var(--color-ink-muted)]">
                            {exp.documentType.replace(/_/g, ' ')}
                          </td>
                          <td className="px-4 py-3 font-[var(--font-mono)]">
                            v{exp.versionNumber}
                            {exp.isHistoricalVersion && (
                              <span className="ml-1 text-[10px] text-[var(--color-unclear)]">(hist)</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[var(--color-ink-muted)]">{exp.exportedBy}</td>
                          <td className="px-4 py-3 text-[var(--color-ink-muted)] whitespace-nowrap">
                            {new Date(exp.exportedAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-[var(--font-mono)] text-[10px] font-semibold uppercase text-[var(--color-accent)]">
                            {exp.format}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={downloadingId === exp.id}
                              onClick={() => triggerAuthenticatedDownload(exp.id, exp.filename)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-white disabled:opacity-50"
                            >
                              {downloadingId === exp.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Download className="h-3 w-3" />
                              )}
                              Download
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
