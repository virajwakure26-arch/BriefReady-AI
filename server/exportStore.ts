import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActorRole,
  ApprovalStatus,
  ExportDocumentType,
  ExportFormat,
  ExportHistoryRecord,
  ExportSectionKey,
} from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const EXPORTS_INDEX_PATH = path.join(DATA_DIR, 'exports.json');
const EXPORTS_FILES_DIR = path.join(DATA_DIR, 'exports');

interface StoredExportEntry extends ExportHistoryRecord {
  storageFilename: string;
}

function ensureExportDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(EXPORTS_FILES_DIR)) {
    fs.mkdirSync(EXPORTS_FILES_DIR, { recursive: true });
  }
}

export function formatExtension(format: ExportFormat): string {
  switch (format) {
    case 'pdf':
      return 'pdf';
    case 'markdown':
      return 'md';
    case 'json':
      return 'json';
    case 'html':
      return 'html';
  }
}

export function formatMimeType(format: ExportFormat): string {
  switch (format) {
    case 'pdf':
      return 'application/pdf';
    case 'markdown':
      return 'text/markdown; charset=utf-8';
    case 'json':
      return 'application/json; charset=utf-8';
    case 'html':
      return 'text/html; charset=utf-8';
  }
}

function loadRawExports(): StoredExportEntry[] {
  ensureExportDirs();
  if (!fs.existsSync(EXPORTS_INDEX_PATH)) return [];
  try {
    const raw = fs.readFileSync(EXPORTS_INDEX_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredExportEntry[]) : [];
  } catch {
    return [];
  }
}

function saveRawExports(entries: StoredExportEntry[]): void {
  ensureExportDirs();
  const tmpPath = `${EXPORTS_INDEX_PATH}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(entries, null, 2), 'utf-8');
  fs.renameSync(tmpPath, EXPORTS_INDEX_PATH);
}

function stripStorageField(entry: StoredExportEntry): ExportHistoryRecord {
  const { storageFilename: _storageFilename, ...publicRecord } = entry;
  return publicRecord;
}

export function listExportsForProject(projectId: string): ExportHistoryRecord[] {
  return loadRawExports()
    .filter((e) => e.projectId === projectId)
    .sort((a, b) => new Date(b.exportedAt).getTime() - new Date(a.exportedAt).getTime())
    .map(stripStorageField);
}

export interface SaveExportParams {
  projectId: string;
  projectTitle: string;
  versionNumber: number;
  versionId: string;
  documentType: ExportDocumentType;
  documentName: string;
  format: ExportFormat;
  sections: ExportSectionKey[];
  exportedBy: string;
  exportedByRole: ActorRole;
  exportedByUserId?: string | null;
  exportedAt: string;
  filename: string;
  approvalStatusAtExport: ApprovalStatus;
  approvedVersionAtExport: number | null;
  isHistoricalVersion: boolean;
  buffer: Buffer;
}

/**
 * Persists an immutable exported document artifact on disk and appends metadata
 * to data/exports.json. Never regenerates or mutates historical exports.
 */
export function saveExportArtifact(params: SaveExportParams): ExportHistoryRecord {
  ensureExportDirs();
  const id = `exp_${crypto.randomUUID().slice(0, 12)}`;
  const ext = formatExtension(params.format);
  const storageFilename = `${id}.${ext}`;
  const targetPath = path.resolve(EXPORTS_FILES_DIR, storageFilename);

  if (!targetPath.startsWith(EXPORTS_FILES_DIR + path.sep)) {
    throw new Error('Invalid export storage path.');
  }

  // Atomic file write for exported bytes
  const tmpFile = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, params.buffer);
  fs.renameSync(tmpFile, targetPath);

  const contentHash = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const record: StoredExportEntry = {
    id,
    projectId: params.projectId,
    projectTitle: params.projectTitle,
    versionNumber: params.versionNumber,
    versionId: params.versionId,
    documentType: params.documentType,
    documentName: params.documentName,
    format: params.format,
    sections: params.sections,
    exportedBy: params.exportedBy,
    exportedByRole: params.exportedByRole,
    exportedByUserId: params.exportedByUserId ?? null,
    exportedAt: params.exportedAt,
    mimeType: formatMimeType(params.format),
    filename: params.filename,
    sizeBytes: params.buffer.length,
    contentHash,
    approvalStatusAtExport: params.approvalStatusAtExport,
    approvedVersionAtExport: params.approvedVersionAtExport,
    isHistoricalVersion: params.isHistoricalVersion,
    storageFilename,
  };

  const all = loadRawExports();
  all.unshift(record);
  saveRawExports(all);
  return stripStorageField(record);
}

export function getTotalExportsCount(): number {
  return loadRawExports().length;
}

export function getExportArtifactForDownload(
  projectId: string,
  exportId: string
): { record: ExportHistoryRecord; buffer: Buffer } | null {
  if (!/^exp_[a-zA-Z0-9_-]{6,32}$/.test(exportId)) return null;
  const entry = loadRawExports().find((e) => e.id === exportId && e.projectId === projectId);
  if (!entry) return null;

  const targetPath = path.resolve(EXPORTS_FILES_DIR, entry.storageFilename);
  if (!targetPath.startsWith(EXPORTS_FILES_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;

  const buffer = fs.readFileSync(targetPath);
  return { record: stripStorageField(entry), buffer };
}

export function deleteExportsForProject(projectId: string): number {
  const all = loadRawExports();
  const keep: StoredExportEntry[] = [];
  let removed = 0;
  for (const entry of all) {
    if (entry.projectId === projectId) {
      removed += 1;
      const targetPath = path.resolve(EXPORTS_FILES_DIR, entry.storageFilename);
      if (targetPath.startsWith(EXPORTS_FILES_DIR + path.sep) && fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // ignore cleanup failure
        }
      }
    } else {
      keep.push(entry);
    }
  }
  if (removed > 0) saveRawExports(keep);
  return removed;
}
