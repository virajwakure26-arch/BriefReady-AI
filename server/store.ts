import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BriefRecord, BriefSummary, DeveloperNotification, UserRole } from '../shared/types.js';
import { normalizeBriefVersionsAndAudit } from './history.js';
import { buildVerifiedBrief, generateDefaultBriefSections } from './verifier.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'briefs.json');

export function createVagueDemoBrief(): BriefRecord {
  const now = new Date().toISOString();
  const initialMessage = {
    id: 'msg_demo_vague',
    role: 'initial' as const,
    text: 'Build a modern website quickly.',
    createdAt: now,
    label: 'Original client message',
  };

  const verified = buildVerifiedBrief(
    {
      title: 'Quick Website Request (Demo)',
      items: [
        {
          categoryKey: 'project_scope',
          category: 'Project scope',
          value: 'Build a website (exact pages & purpose not specified)',
          proposedLabel: 'confirmed',
          sourceQuote: 'Build a modern website',
          vagueTerms: [], // kept confirmed as website deliverable; style caught below
        },
        {
          categoryKey: 'visual_style',
          category: 'Design and visual style',
          value: 'Modern look (undefined reference)',
          proposedLabel: 'unclear',
          sourceQuote: 'modern',
          vagueTerms: ['modern'],
          question: 'Which two websites represent the visual style you want?',
        },
        {
          categoryKey: 'deadline',
          category: 'Deadline',
          value: 'Requested quickly (no calendar date)',
          proposedLabel: 'unclear',
          sourceQuote: 'quickly',
          vagueTerms: ['quickly'],
          question: 'What exact date must the website be live?',
        },
      ],
    },
    initialMessage,
    'sample-demo',
    'sample-demo'
  );

  // Ensure the Website scope item itself is cleanly confirmed with "website" quote
  // while keeping "modern" and "quickly" explicitly Unclear — matching Section 6 of the spec!
  const scopeIdx = verified.items.findIndex((i) => i.categoryKey === 'project_scope');
  if (scopeIdx !== -1) {
    verified.items[scopeIdx] = {
      ...verified.items[scopeIdx],
      value: 'Website deliverable',
      label: 'confirmed',
      sourceQuote: 'website',
      sourceMessageId: initialMessage.id,
      quoteVerified: true,
      downgradeReason: null,
      vagueTerms: [],
      question: null,
    };
  }
  verified.questions = verified.questions.filter(
    (q) => q.relatedItemId !== verified.items[scopeIdx]?.id
  );
  verified.briefSections = generateDefaultBriefSections(verified);

  return {
    ...verified,
    id: 'brief_demo_vague',
    isSample: true,
    versions: [
      {
        ...verified.versions[0],
        summary:
          'Demo sample: "Build a modern website quickly." — 1 confirmed (website), 2 unclear (style, deadline), 7 missing checklist items. Nothing invented.',
      },
    ],
  };
}

export function createBakerySampleBrief(): BriefRecord {
  const now = new Date().toISOString();
  const initialMessage = {
    id: 'msg_sample_bakery',
    role: 'initial' as const,
    text: 'Hi, I need a website for my bakery with a menu and contact page. Should look modern. Need it before the festival.',
    createdAt: now,
    label: 'Original client message',
  };

  const verified = buildVerifiedBrief(
    {
      title: 'Bakery Website (Sample)',
      items: [
        {
          categoryKey: 'project_scope',
          category: 'Project scope',
          value: 'Website for a bakery',
          proposedLabel: 'confirmed',
          sourceQuote: 'website for my bakery',
        },
        {
          categoryKey: 'pages_features',
          category: 'Pages and features',
          value: 'Menu page and contact page',
          proposedLabel: 'confirmed',
          sourceQuote: 'menu and contact page',
        },
        {
          categoryKey: 'visual_style',
          category: 'Design and visual style',
          value: 'Modern look (undefined reference)',
          proposedLabel: 'unclear',
          sourceQuote: 'modern',
          vagueTerms: ['modern'],
          question: 'Which two websites represent the visual style you want?',
        },
        {
          categoryKey: 'deadline',
          category: 'Deadline',
          value: 'Before the festival (no exact date)',
          proposedLabel: 'unclear',
          sourceQuote: 'before the festival',
          vagueTerms: ['before the festival'],
          question: 'What exact date must the website be live?',
        },
      ],
    },
    initialMessage,
    'sample-demo',
    'sample-demo'
  );

  const contentItem = verified.items.find((i) => i.categoryKey === 'content_assets');
  if (contentItem) {
    contentItem.question = 'Who will provide the menu text, prices, and photos?';
  }
  const contentQ = verified.questions.find((q) => q.relatedItemId === contentItem?.id);
  if (contentQ) {
    contentQ.text = 'Who will provide the menu text, prices, and photos?';
  }
  const doneItem = verified.items.find((i) => i.categoryKey === 'definition_of_done');
  if (doneItem) {
    doneItem.question = 'What must work for you to consider the website finished?';
  }
  const doneQ = verified.questions.find((q) => q.relatedItemId === doneItem?.id);
  if (doneQ) {
    doneQ.text = 'What must work for you to consider the website finished?';
  }
  verified.briefSections = generateDefaultBriefSections(verified);

  return {
    ...verified,
    id: 'brief_sample_bakery',
    isSample: true,
    versions: [
      {
        ...verified.versions[0],
        summary:
          'Pre-loaded Bakery sample — 2 confirmed, 2 unclear, 6 missing checklist items. Try pasting the client reply to see what updates.',
      },
    ],
  };
}

function normalizeLegacyBrief(raw: BriefRecord): BriefRecord {
  const normalizedBase: BriefRecord = {
    ...raw,
    analysisMode: raw.analysisMode ?? (raw.isSample ? 'sample-demo' : 'gemini'),
    items: (raw.items ?? []).map((it) => ({
      ...it,
      clientAnswer: it.clientAnswer ?? null,
    })),
    briefSections: raw.briefSections ?? generateDefaultBriefSections(raw),
    approvalStatus: raw.approvalStatus ?? 'draft',
    approvedVersionNumber: raw.approvedVersionNumber ?? null,
    approvedHistory: raw.approvedHistory ?? [],
    changeRequests: raw.changeRequests ?? [],
    clientReviews: raw.clientReviews ?? {},
    scopeEvents: raw.scopeEvents ?? [],
    ownerId: raw.ownerId ?? null,
    reviewLinks: raw.reviewLinks ?? [],
    verifiedApprovals: raw.verifiedApprovals ?? [],
    lastClientFeedbackAt: raw.lastClientFeedbackAt ?? null,
  };
  return normalizeBriefVersionsAndAudit(normalizedBase);
}

function ensureStoreDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadBriefs(): BriefRecord[] {
  ensureStoreDir();
  if (!fs.existsSync(STORE_PATH)) {
    const seeded = [createBakerySampleBrief(), createVagueDemoBrief()];
    saveBriefs(seeded);
    return seeded;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return (parsed as BriefRecord[]).map(normalizeLegacyBrief);
    }
    return [createBakerySampleBrief(), createVagueDemoBrief()];
  } catch {
    return [createBakerySampleBrief(), createVagueDemoBrief()];
  }
}

function writeAtomicJson(targetPath: string, data: unknown): void {
  ensureStoreDir();
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

export function saveBriefs(briefs: BriefRecord[]): void {
  writeAtomicJson(STORE_PATH, briefs);
}

export function summarizeBrief(b: BriefRecord): BriefSummary {
  const now = Date.now();
  const links = b.reviewLinks ?? [];
  const activeReviewLinkCount = links.filter(
    (l) => !l.revokedAt && new Date(l.expiresAt).getTime() > now
  ).length;
  const hasExpired = links.some((l) => !l.revokedAt && new Date(l.expiresAt).getTime() <= now);
  const hasRevoked = links.some((l) => Boolean(l.revokedAt));
  const reviewLinkStatus: 'none' | 'active' | 'expired' | 'revoked' =
    activeReviewLinkCount > 0
      ? 'active'
      : hasExpired
        ? 'expired'
        : hasRevoked
          ? 'revoked'
          : 'none';

  const reviews = Object.values(b.clientReviews ?? {});
  const clientConfirmedCount = reviews.filter((r) => r.status === 'confirmed').length;
  const clientClarificationCount = reviews.filter(
    (r) => r.status === 'clarification_requested'
  ).length;
  const clientSuggestedChangeCount = reviews.filter(
    (r) => r.status === 'change_suggested'
  ).length;
  const pendingClientFeedbackCount = reviews.filter(
    (r) =>
      (r.status === 'clarification_requested' || r.status === 'change_suggested' || r.status === 'rejected') &&
      (!r.developerResolution || r.developerResolution === 'pending')
  ).length;

  const latestVerified = (b.verifiedApprovals ?? [])[0] ?? null;
  const lastFeedbackMs = [
    b.lastClientFeedbackAt ? new Date(b.lastClientFeedbackAt).getTime() : 0,
    ...links.map((l) => (l.lastAccessedAt ? new Date(l.lastAccessedAt).getTime() : 0)),
  ].reduce((max, t) => Math.max(max, t), 0);

  return {
    id: b.id,
    title: b.title,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    trashedAt: b.trashedAt ?? null,
    isSample: b.isSample,
    analysisMode: b.analysisMode ?? 'gemini',
    totalItems: b.items.length,
    confirmedCount: b.items.filter((i) => i.label === 'confirmed').length,
    unclearCount: b.items.filter((i) => i.label === 'unclear').length,
    missingCount: b.items.filter((i) => i.label === 'missing').length,
    conflictCount: b.items.filter((i) => Boolean(i.contradiction) && !i.contradiction?.resolved).length,
    replyCount: b.messages.filter((m) => m.role === 'reply').length,
    approvalStatus: b.approvalStatus ?? 'draft',
    pendingChangeCount: (b.changeRequests ?? []).filter((c) => c.decision === 'pending').length,
    activeReviewLinkCount,
    reviewLinkStatus,
    hasVerifiedClientApproval: Boolean(latestVerified),
    verifiedApprovalVersion: latestVerified?.versionNumber ?? null,
    clientConfirmedCount,
    clientClarificationCount,
    clientSuggestedChangeCount,
    pendingClientFeedbackCount,
    lastClientFeedbackAt: lastFeedbackMs > 0 ? new Date(lastFeedbackMs).toISOString() : null,
    totalVersions: (b.versions ?? []).length,
    totalAuditEvents: (b.scopeEvents ?? []).length,
    approvedBaselineVersion: b.approvedVersionNumber ?? null,
  };
}

export function getBriefById(id: string): BriefRecord | undefined {
  return loadBriefs().find((b) => b.id === id);
}

export function upsertBrief(brief: BriefRecord): BriefRecord {
  const normalized = normalizeLegacyBrief(brief);
  const briefs = loadBriefs();
  const idx = briefs.findIndex((b) => b.id === normalized.id);
  if (idx !== -1) {
    briefs[idx] = normalized;
  } else {
    briefs.unshift(normalized);
  }
  saveBriefs(briefs);
  return normalized;
}

export function deleteBriefById(id: string): boolean {
  const briefs = loadBriefs();
  const next = briefs.filter((b) => b.id !== id);
  if (next.length === briefs.length) return false;
  saveBriefs(next);
  return true;
}

// ------------------------------------------------------------------
// Users & Developer Notifications (atomic local JSON collections)
// ------------------------------------------------------------------
export interface StoredUserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role?: UserRole;
  createdAt: string;
}

const USERS_PATH = path.join(DATA_DIR, 'users.json');
const NOTIFICATIONS_PATH = path.join(DATA_DIR, 'notifications.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const VALID_ID_CHECK = /^[a-zA-Z0-9_-]{3,64}$/;

// In-process serialized write queue to prevent lost updates across async handlers
let writeChain: Promise<unknown> = Promise.resolve();
export function withStoreWriteLock<T>(task: () => T | Promise<T>): Promise<T> {
  const next = writeChain.then(task, task);
  writeChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function loadUsers(): StoredUserRecord[] {
  ensureStoreDir();
  if (!fs.existsSync(USERS_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(USERS_PATH, 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    return (parsed as StoredUserRecord[]).map((u) => ({
      ...u,
      role: u.role === 'admin' ? 'admin' : 'developer',
    }));
  } catch {
    return [];
  }
}

export function saveUsers(users: StoredUserRecord[]): void {
  writeAtomicJson(USERS_PATH, users);
}

export function hasAnyAdminUser(): boolean {
  return loadUsers().some((u) => u.role === 'admin');
}

export function updateUserRole(userId: string, role: UserRole): StoredUserRecord | null {
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  users[idx] = { ...users[idx], role };
  saveUsers(users);
  return users[idx];
}

export function findUserByEmail(email: string): StoredUserRecord | undefined {
  const normalized = email.trim().toLowerCase();
  return loadUsers().find((u) => u.email.toLowerCase() === normalized);
}

export function findUserById(id: string): StoredUserRecord | undefined {
  return loadUsers().find((u) => u.id === id);
}

export function createUserRecord(user: StoredUserRecord): StoredUserRecord {
  const normalized: StoredUserRecord = {
    ...user,
    role: user.role === 'admin' ? 'admin' : 'developer',
  };
  const users = loadUsers();
  users.push(normalized);
  saveUsers(users);
  return normalized;
}

export function loadNotifications(): DeveloperNotification[] {
  ensureStoreDir();
  if (!fs.existsSync(NOTIFICATIONS_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(NOTIFICATIONS_PATH, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as DeveloperNotification[]) : [];
  } catch {
    return [];
  }
}

export function saveNotifications(items: DeveloperNotification[]): void {
  writeAtomicJson(NOTIFICATIONS_PATH, items.slice(0, 200));
}

export function addNotification(
  entry: Omit<DeveloperNotification, 'id' | 'createdAt' | 'read'>
): DeveloperNotification {
  const list = loadNotifications();
  const record: DeveloperNotification = {
    ...entry,
    id: `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    createdAt: new Date().toISOString(),
    read: false,
  };
  saveNotifications([record, ...list]);
  return record;
}

export function markAllNotificationsRead(): DeveloperNotification[] {
  const next = loadNotifications().map((n) => ({ ...n, read: true }));
  saveNotifications(next);
  return next;
}

/**
 * Marks ONLY the specified notification IDs as read so one user cannot clear another user's alerts.
 */
export function markNotificationsReadByIds(ids: Set<string>): DeveloperNotification[] {
  const next = loadNotifications().map((n) => (ids.has(n.id) ? { ...n, read: true } : n));
  saveNotifications(next);
  return next;
}

export function createBackupSnapshot(): { filename: string; count: number; createdAt: string } {
  ensureStoreDir();
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
  const briefs = loadBriefs().map((b) => ({
    ...b,
    // Never write hashed review tokens into export backups
    reviewLinks: [],
  }));
  const createdAt = new Date().toISOString();
  const safeStamp = createdAt.replace(/[:.]/g, '-');
  const filename = `briefready-backup-${safeStamp}.json`;
  const target = path.join(BACKUPS_DIR, filename);
  writeAtomicJson(target, { createdAt, version: 2, briefs });
  return { filename, count: briefs.length, createdAt };
}

export function exportSafeBriefsBackup(): { createdAt: string; version: number; briefs: BriefRecord[] } {
  const briefs = loadBriefs().map((b) => ({
    ...b,
    reviewLinks: [],
  }));
  return { createdAt: new Date().toISOString(), version: 2, briefs };
}

export function isValidBackupBriefShape(raw: unknown): raw is BriefRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !VALID_ID_CHECK.test(r.id)) return false;
  if (typeof r.title !== 'string' || !r.title.trim() || r.title.length > 200) return false;
  if (!Array.isArray(r.items) || !Array.isArray(r.messages) || !Array.isArray(r.questions)) {
    return false;
  }
  return true;
}

export function restoreBriefsFromBackup(
  incoming: BriefRecord[],
  options?: { callerUserId?: string | null; callerIsAdmin?: boolean }
): { restoredCount: number; skippedUnauthorized: number; skippedInvalid: number } {
  // Always snapshot current data before mutating
  createBackupSnapshot();
  const existing = loadBriefs();
  const byId = new Map(existing.map((b) => [b.id, b]));
  let restoredCount = 0;
  let skippedUnauthorized = 0;
  let skippedInvalid = 0;

  for (const raw of incoming) {
    if (!isValidBackupBriefShape(raw)) {
      skippedInvalid += 1;
      continue;
    }
    const existingRec = byId.get(raw.id);
    // Prevent overwriting another user's owned brief unless caller is admin
    if (existingRec?.ownerId && !options?.callerIsAdmin) {
      if (!options?.callerUserId || existingRec.ownerId !== options.callerUserId) {
        skippedUnauthorized += 1;
        continue;
      }
    }
    const normalized = normalizeLegacyBrief({
      ...raw,
      // Preserve ownership of existing records; assign caller ID for new unowned records when signed in
      ownerId: existingRec?.ownerId ?? (options?.callerUserId ?? null),
      // Never accept raw tokenHashes from uploaded backups; preserve existing active links
      reviewLinks: existingRec?.reviewLinks ?? [],
      // Never trust uploaded verifiedApprovals if creating a brand-new record from scratch
      verifiedApprovals: existingRec?.verifiedApprovals ?? [],
    });
    byId.set(normalized.id, normalized);
    restoredCount += 1;
  }
  saveBriefs(Array.from(byId.values()));
  return { restoredCount, skippedUnauthorized, skippedInvalid };
}

export function getStorageHealth(): {
  healthy: boolean;
  briefsCount: number;
  usersCount: number;
  notificationsCount: number;
} {
  try {
    ensureStoreDir();
    fs.accessSync(DATA_DIR, fs.constants.R_OK | fs.constants.W_OK);
    return {
      healthy: true,
      briefsCount: loadBriefs().length,
      usersCount: loadUsers().length,
      notificationsCount: loadNotifications().length,
    };
  } catch {
    return {
      healthy: false,
      briefsCount: 0,
      usersCount: 0,
      notificationsCount: 0,
    };
  }
}
