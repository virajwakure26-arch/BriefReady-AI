import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  ActorRole,
  ApprovalStatus,
  AuditEventType,
  BriefItem,
  BriefLabel,
  ClientReviewStatus,
  DeveloperNotification,
  EditableBriefSections,
  ExportCoverOverrides,
  ExportDocumentType,
  ExportFormat,
  ExportSectionKey,
  FeedbackComment,
  FeedbackResolution,
  UpdateItemRequest,
  UpdateQuestionRequest,
} from './shared/types.js';
import {
  appendAuditEvent,
  buildVersionId,
  compareBriefVersions,
  computeProjectActivitySummary,
  filterAuditEvents,
  maybeCreateAutoVersion,
  restoreBriefToVersion,
} from './server/history.js';
import {
  extractBriefRuleBased,
  extractReplyUpdatesRuleBased,
} from './server/fallback.js';
import {
  analyzeScopeChangeWithGemini,
  extractBriefWithGemini,
  extractReplyUpdatesWithGemini,
  GEMINI_MODEL,
} from './server/gemini.js';
import {
  analyzeScopeChangeRuleBased,
  applyChangePatch,
  applyClientClarificationReply,
  applyClientScopeChangeDecision,
  createApprovedBakeryDemoBrief,
  createApprovedSnapshot,
  recordScopeEvent,
  verifyAndClassifyChanges,
} from './server/scopeGuard.js';
import {
  createReviewLinkRecord,
  resolvePortalToken,
  sanitizeBriefForClientPortal,
  stripTokenHashesForDeveloper,
} from './server/portal.js';
import {
  apiCorsMiddleware,
  centralErrorHandler,
  createRateLimiter,
  generateSecureToken,
  getRequestMetricsSnapshot,
  hashPassword,
  hashToken,
  parsePaginationParams,
  safeRequestLogger,
  safeSecretEqual,
  sanitizePlainText,
  securityHeadersMiddleware,
  verifyPassword,
} from './server/security.js';
import {
  addNotification,
  createBakerySampleBrief,
  createUserRecord,
  createVagueDemoBrief,
  deleteBriefById,
  exportSafeBriefsBackup,
  findUserByEmail,
  findUserById,
  getBriefById,
  getStorageHealth,
  hasAnyAdminUser,
  loadBriefs,
  loadNotifications,
  loadUsers,
  markNotificationsReadByIds,
  restoreBriefsFromBackup,
  saveBriefs,
  saveNotifications,
  summarizeBrief,
  updateUserRole,
  upsertBrief,
  withStoreWriteLock,
} from './server/store.js';
import {
  checkDatabaseHealth,
  closeDbPool,
  getStorageMode,
} from './server/db.js';
import {
  createHackathonShowcaseBrief,
  isDemoBriefRecord,
} from './server/demoData.js';
import { runTrustLabSuite } from './server/trustLab.js';
import {
  ALL_EXPORT_SECTIONS,
  buildDocumentModel,
  defaultSectionsForDocumentType,
  DOCUMENT_TYPE_LABELS,
  sanitizeSlug,
} from './server/documentBuilder.js';
import {
  renderDocumentHtml,
  renderDocumentJson,
  renderDocumentMarkdown,
} from './server/documentRenderers.js';
import { generateDocumentPdfBuffer } from './server/pdfGenerator.js';
import {
  deleteExportsForProject,
  formatExtension,
  formatMimeType,
  getExportArtifactForDownload,
  getTotalExportsCount,
  listExportsForProject,
  saveExportArtifact,
} from './server/exportStore.js';
import {
  buildQuestionsFromItems,
  buildVerifiedBrief,
  deriveEvidenceStatus,
  detectVagueTerms,
  findVerifiedQuote,
  generateDefaultBriefSections,
  mergeVerifiedReply,
  sortBriefItems,
} from './server/verifier.js';
import type {
  AdminOverviewMetrics,
  BriefRecord,
  PaginationMeta,
  SafeUserProfile,
  UserRole,
} from './shared/types.js';

dotenv.config();

const MAX_INPUT_LENGTH = 12_000;
const PORT = Number(process.env.PORT) || 3000;
const VALID_LABELS = new Set<BriefLabel>(['confirmed', 'unclear', 'missing']);
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SESSION_TTL_HOURS = Math.min(Math.max(Number(process.env.SESSION_TTL_HOURS) || 168, 1), 720);
const SESSION_TTL_MS = SESSION_TTL_HOURS * 60 * 60 * 1000;
const REVIEW_TOKEN_MAX_DAYS = Math.min(Math.max(Math.round(Number(process.env.REVIEW_TOKEN_MAX_DAYS) || 90), 1), 365);

// Server-side in-memory session store (keyed by SHA-256 hash of Bearer token)
const activeSessions = new Map<string, { userId: string; expiresAt: number }>();

const sessionCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [tokenHash, sess] of activeSessions.entries()) {
    if (sess.expiresAt <= now) activeSessions.delete(tokenHash);
  }
}, 15 * 60 * 1000);
if (typeof sessionCleanupTimer.unref === 'function') sessionCleanupTimer.unref();

function revokeAllSessionsForUser(userId: string): void {
  for (const [tokenHash, sess] of activeSessions.entries()) {
    if (sess.userId === userId) activeSessions.delete(tokenHash);
  }
}

function toSafeUserProfile(user: {
  id: string;
  name: string;
  email: string;
  role?: UserRole;
  createdAt: string;
}): SafeUserProfile {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role === 'admin' ? 'admin' : 'developer',
    createdAt: user.createdAt,
  };
}

function getSessionUser(req: Request): SafeUserProfile | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const rawToken = header.slice('Bearer '.length).trim();
  if (rawToken.length < 20 || rawToken.length > 256) return null;
  const tokenHash = hashToken(rawToken);
  const sess = activeSessions.get(tokenHash);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    activeSessions.delete(tokenHash);
    return null;
  }
  const user = findUserById(sess.userId);
  if (!user) {
    activeSessions.delete(tokenHash);
    return null;
  }
  return toSafeUserProfile(user);
}

function requireAdmin(req: Request, res: Response): SafeUserProfile | null {
  const user = getSessionUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required for administrator actions.' });
    return null;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator permission required.' });
    return null;
  }
  return user;
}

function canAccessBrief(brief: BriefRecord, user: SafeUserProfile | null): boolean {
  // Unowned legacy / sample briefs remain readable in local preview mode
  if (!brief.ownerId) return true;
  if (!user) return false;
  if (user.role === 'admin') return true;
  return brief.ownerId === user.id;
}

function isAdminSetupRequired(): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  return !hasAnyAdminUser() || Boolean(envPass && envPass.length >= 8);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';
  const isLocalHost = req.hostname === 'localhost' || req.hostname === '127.0.0.1';
  if (
    process.env.FORCE_HTTPS === 'true' &&
    !isHttps &&
    !isLocalHost &&
    req.path !== '/api/health' &&
    (req.method === 'GET' || req.method === 'HEAD')
  ) {
    res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
    return;
  }
  if (isHttps || process.env.FORCE_HTTPS === 'true') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  next();
});
app.use(securityHeadersMiddleware);
app.use(apiCorsMiddleware);
app.use(express.json({ limit: '250kb' }));
app.use(safeRequestLogger);

const apiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120, label: 'api' });
const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25, label: 'auth' });
const portalLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60, label: 'portal' });
app.use('/api', apiLimiter);

function validateId(id: string): boolean {
  return VALID_ID_REGEX.test(id);
}

// ------------------------------------------------------------------
// Developer Auth (optional login; protects owned projects when signed in)
// ------------------------------------------------------------------
app.post('/api/auth/register', authLimiter, (req: Request, res: Response) => {
  const name = sanitizePlainText(req.body?.name, 80);
  const email = sanitizePlainText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    return;
  }
  if (!EMAIL_REGEX.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (findUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const now = new Date().toISOString();
  // Server-enforced least-privilege default: NEVER trust role fields sent from the client
  const user = createUserRecord({
    id: `usr_${crypto.randomUUID().slice(0, 8)}`,
    name,
    email,
    passwordHash: hashPassword(password),
    role: 'developer',
    createdAt: now,
  });

  const token = generateSecureToken(32);
  activeSessions.set(hashToken(token), {
    userId: user.id,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });

  res.status(201).json({
    token,
    user: toSafeUserProfile(user),
  });
});

app.post('/api/auth/login', authLimiter, (req: Request, res: Response) => {
  const email = sanitizePlainText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const token = generateSecureToken(32);
  activeSessions.set(hashToken(token), {
    userId: user.id,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  res.json({
    token,
    user: toSafeUserProfile(user),
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    activeSessions.delete(hashToken(header.slice('Bearer '.length).trim()));
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  res.json({
    user,
    adminSetupRequired: isAdminSetupRequired(),
  });
});

// One-time admin claim or ADMIN_PASSCODE elevation (never trusts frontend-supplied role alone)
app.post('/api/auth/claim-admin', authLimiter, (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in first before claiming administrator access.' });
    return;
  }
  if (user.role === 'admin') {
    res.json({ user, alreadyAdmin: true });
    return;
  }

  const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();
  const providedPasscode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

  if (configuredPasscode && configuredPasscode.length >= 8) {
    if (!safeSecretEqual(providedPasscode, configuredPasscode)) {
      res.status(403).json({ error: 'Invalid administrator passcode.' });
      return;
    }
  } else if (hasAnyAdminUser()) {
    res.status(403).json({
      error: 'An administrator account already exists. Configure ADMIN_PASSCODE to promote additional accounts.',
    });
    return;
  }

  const updated = updateUserRole(user.id, 'admin');
  if (!updated) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json({ user: toSafeUserProfile(updated), alreadyAdmin: false });
});

// ------------------------------------------------------------------
// Administrator RBAC Endpoints (strictly require server-verified admin role)
// ------------------------------------------------------------------
app.get('/api/admin/overview', (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const storageHealth = getStorageHealth();
  const metrics = getRequestMetricsSnapshot();
  const briefs = loadBriefs();
  const recentAuditCount = briefs.reduce((sum, b) => sum + (b.scopeEvents?.length ?? 0), 0);

  const overview: AdminOverviewMetrics = {
    uptimeSeconds: metrics.uptimeSeconds,
    nodeVersion: process.version,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    storage: {
      healthy: storageHealth.healthy,
      briefsCount: storageHealth.briefsCount,
      usersCount: storageHealth.usersCount,
      notificationsCount: storageHealth.notificationsCount,
      exportsCount: getTotalExportsCount(),
    },
    requests: {
      total: metrics.total,
      errors4xx: metrics.errors4xx,
      errors5xx: metrics.errors5xx,
      avgLatencyMs: metrics.avgLatencyMs,
      activeSessions: activeSessions.size,
    },
    recentAuditCount,
    adminSetupRequired: isAdminSetupRequired(),
  };

  res.json({ overview });
});

app.get('/api/admin/users', (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const users = loadUsers().map(toSafeUserProfile);
  res.json({ users, total: users.length });
});

app.patch('/api/admin/users/:id/role', (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const targetId = String(req.params.id ?? '');
  if (!validateId(targetId)) {
    res.status(400).json({ error: 'Invalid user identifier.' });
    return;
  }
  const nextRole = req.body?.role;
  if (nextRole !== 'developer' && nextRole !== 'admin') {
    res.status(400).json({ error: 'Role must be "developer" or "admin".' });
    return;
  }
  const target = findUserById(targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.role === 'admin' && nextRole === 'developer') {
    const adminCount = loadUsers().filter((u) => u.role === 'admin').length;
    if (adminCount <= 1) {
      res.status(400).json({ error: 'Cannot demote the last remaining administrator.' });
      return;
    }
  }
  const updated = updateUserRole(targetId, nextRole);
  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (nextRole === 'developer') {
    revokeAllSessionsForUser(targetId);
  }
  res.json({ user: toSafeUserProfile(updated) });
});

// ------------------------------------------------------------------
// Notifications & AI Trust Lab & Backup/Recovery
// ------------------------------------------------------------------
app.get('/api/notifications', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const all = loadNotifications().filter((n) => {
    const b = getBriefById(n.briefId);
    return b ? canAccessBrief(b, user) : false;
  });
  res.json({
    notifications: all,
    unreadCount: all.filter((n) => !n.read).length,
  });
});

app.post('/api/notifications/read-all', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const all = loadNotifications();
  const accessibleIds = new Set(
    all
      .filter((n) => {
        const b = getBriefById(n.briefId);
        return b ? canAccessBrief(b, user) : !user;
      })
      .map((n) => n.id)
  );
  // Only mark notifications the caller can access — never clear another user's alerts
  const updated = markNotificationsReadByIds(accessibleIds).filter((n) => accessibleIds.has(n.id));
  res.json({ notifications: updated, unreadCount: 0 });
});

app.get('/api/trust-lab/run', (_req: Request, res: Response) => {
  try {
    const report = runTrustLabSuite();
    res.json({ report });
  } catch (err) {
    console.error('[GET /api/trust-lab/run]', err instanceof Error ? err.message : 'failed');
    res.status(500).json({ error: 'Could not execute AI Trust Lab suite.' });
  }
});

// POST /api/trust-lab/export — Standalone AI Trust Report export (PDF/Markdown/JSON/HTML)
app.post('/api/trust-lab/export', async (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const formatRaw = typeof req.body?.format === 'string' ? req.body.format.toLowerCase() : 'pdf';
  const format: ExportFormat =
    formatRaw === 'markdown' || formatRaw === 'json' || formatRaw === 'html' ? formatRaw : 'pdf';

  try {
    const trustReport = runTrustLabSuite();
    const syntheticBrief: BriefRecord = {
      id: 'trust_lab_suite',
      title: 'BriefReady AI Trust Lab Report',
      createdAt: trustReport.executedAt,
      updatedAt: trustReport.executedAt,
      analysisMode: 'rule-based-fallback',
      messages: [],
      items: [],
      questions: [],
      versions: [
        {
          versionId: `ver_trust_${trustReport.executedAt.slice(0, 10).replace(/-/g, '')}`,
          versionNumber: 1,
          createdAt: trustReport.executedAt,
          trigger: 'initial',
          actor: user?.name || 'Developer',
          actorRole: 'developer',
          changes: [],
          summary: `Live deterministic verification run (${trustReport.passedCount}/${trustReport.totalTests} passed).`,
        },
      ],
      ruleTrace: [],
      modelUsed: trustReport.engine,
      approvalStatus: 'draft',
    };

    const model = buildDocumentModel(syntheticBrief, {
      documentType: 'ai_trust_report',
      sections: ['ai_trust'],
      exportedBy: user?.name || 'Developer',
      trustReport,
      cover: {
        developerName: user?.name || 'BriefReady Developer',
        companyName: typeof req.body?.companyName === 'string' ? req.body.companyName.slice(0, 120) : undefined,
      },
    });

    const buffer =
      format === 'pdf'
        ? await generateDocumentPdfBuffer(model)
        : format === 'markdown'
          ? Buffer.from(renderDocumentMarkdown(model), 'utf-8')
          : format === 'json'
            ? Buffer.from(renderDocumentJson(model), 'utf-8')
            : Buffer.from(renderDocumentHtml(model), 'utf-8');

    const filename = `briefready-ai-trust-report-${trustReport.executedAt.slice(0, 10)}.${formatExtension(format)}`;
    res.setHeader('Content-Type', formatMimeType(format));
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch (err) {
    console.error('[POST /api/trust-lab/export]', err instanceof Error ? err.message : 'failed');
    res.status(500).json({ error: 'Could not generate AI Trust Lab report.' });
  }
});

app.get('/api/backup/export', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const backup = exportSafeBriefsBackup();
  backup.briefs = backup.briefs.filter((b) => canAccessBrief(b, user));
  res.setHeader('Content-Type', 'application/json');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="briefready-backup-${new Date().toISOString().slice(0, 10)}.json"`
  );
  res.send(JSON.stringify(backup, null, 2));
});

app.post('/api/backup/restore', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const briefs = req.body?.briefs;
  if (!Array.isArray(briefs) || briefs.length === 0 || briefs.length > 200) {
    res.status(400).json({ error: 'Provide a valid backup JSON containing between 1 and 200 briefs.' });
    return;
  }
  const result = restoreBriefsFromBackup(briefs as BriefRecord[], {
    callerUserId: user?.id ?? null,
    callerIsAdmin: user?.role === 'admin',
  });
  res.json({
    ...result,
    restored: result.restoredCount,
  });
});

// Health check (safe public telemetry — zero secrets, tokens, or stack details)
app.get('/api/health', async (_req: Request, res: Response) => {
  const storage = getStorageHealth();
  const dbHealth = await checkDatabaseHealth();
  const metrics = getRequestMetricsSnapshot();
  const ok = storage.healthy && dbHealth.connected;
  res.status(ok ? 200 : 503).json({
    ok,
    status: ok ? 'healthy' : 'degraded',
    storageMode: getStorageMode(),
    databaseConnected: dbHealth.connected,
    ...(typeof dbHealth.latencyMs === 'number' ? { databaseLatencyMs: dbHealth.latencyMs } : {}),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    model: GEMINI_MODEL,
    storageHealthy: storage.healthy,
    uptimeSeconds: metrics.uptimeSeconds,
    version: '1.0.0',
  });
});

// GET /api/briefs — List saved brief summaries + dashboard aggregates (ownership-filtered, optional pagination)
app.get('/api/briefs', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const records = loadBriefs().filter((b) => canAccessBrief(b, user));
  const allBriefs = records.map(summarizeBrief);
  const activeBriefs = allBriefs.filter((b) => !b.trashedAt);
  const totals = activeBriefs.reduce(
    (acc, b) => ({
      briefs: acc.briefs + 1,
      requirements: acc.requirements + b.totalItems,
      confirmed: acc.confirmed + b.confirmedCount,
      unclear: acc.unclear + b.unclearCount,
      missing: acc.missing + b.missingCount,
      conflicts: acc.conflicts + b.conflictCount,
      clientConfirmed: acc.clientConfirmed + (b.clientConfirmedCount ?? 0),
      clarificationRequests: acc.clarificationRequests + (b.clientClarificationCount ?? 0),
      suggestedChanges: acc.suggestedChanges + (b.clientSuggestedChangeCount ?? 0),
      pendingClientFeedback: acc.pendingClientFeedback + (b.pendingClientFeedbackCount ?? 0),
    }),
    {
      briefs: 0,
      requirements: 0,
      confirmed: 0,
      unclear: 0,
      missing: 0,
      conflicts: 0,
      clientConfirmed: 0,
      clarificationRequests: 0,
      suggestedChanges: 0,
      pendingClientFeedback: 0,
    }
  );
  const paging = parsePaginationParams(req.query as Record<string, unknown>, { limit: 50, maxLimit: 200 });
  const briefs = paging.paginated ? allBriefs.slice(paging.offset, paging.offset + paging.limit) : allBriefs;
  const pagination: PaginationMeta = {
    page: paging.page,
    limit: paging.limit,
    total: allBriefs.length,
    totalPages: Math.max(1, Math.ceil(allBriefs.length / paging.limit)),
    hasMore: paging.offset + briefs.length < allBriefs.length,
  };
  res.json({ briefs, totals, total: allBriefs.length, pagination });
});

// GET /api/briefs/:id — Get full brief record (with token hashes stripped)
app.get('/api/briefs/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to access this project.' });
    return;
  }
  res.json({ brief: stripTokenHashesForDeveloper(brief) });
});

// POST /api/briefs/sample — Open clearly labelled demo sample ('vague' or 'bakery')
app.post('/api/briefs/sample', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const variant = req.body?.variant === 'vague' ? 'vague' : 'bakery';
  const base = variant === 'vague' ? createVagueDemoBrief() : createBakerySampleBrief();
  const saved = {
    ...base,
    id: `brief_demo_${variant}_${crypto.randomUUID().slice(0, 6)}`,
    ownerId: user?.id ?? null,
  };
  upsertBrief(saved);
  res.status(201).json({ brief: stripTokenHashesForDeveloper(saved) });
});

// POST /api/briefs/scope-guard-demo — Create the approved Bakery Website Scope Guard live demo
app.post('/api/briefs/scope-guard-demo', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const demo = { ...createApprovedBakeryDemoBrief(), ownerId: user?.id ?? null };
  upsertBrief(demo);
  res.status(201).json({ brief: stripTokenHashesForDeveloper(demo) });
});

// POST /api/demo/seed — Create or refresh the clearly labelled Hackathon Showcase demo brief
app.post('/api/demo/seed', async (_req: Request, res: Response) => {
  const saved = await withStoreWriteLock(() => {
    const demo = createHackathonShowcaseBrief();
    return upsertBrief(demo);
  });
  res.status(201).json({ brief: stripTokenHashesForDeveloper(saved) });
});

// POST /api/demo/reset — Reset ONLY demo/sample briefs while strictly preserving every real project
app.post('/api/demo/reset', async (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;

  const result = await withStoreWriteLock(() => {
    const allBriefs = loadBriefs();
    const demoBriefs = allBriefs.filter((b) => isDemoBriefRecord(b));
    const realBriefs = allBriefs.filter((b) => !isDemoBriefRecord(b));
    const removedIds = new Set(demoBriefs.map((b) => b.id));

    for (const demoBrief of demoBriefs) {
      deleteExportsForProject(demoBrief.id);
    }

    const freshShowcase = createHackathonShowcaseBrief();
    saveBriefs([freshShowcase, ...realBriefs]);

    const realNotifications = loadNotifications().filter((n) => !removedIds.has(n.briefId));
    saveNotifications(realNotifications);

    return {
      removedDemoCount: demoBriefs.length,
      preservedRealCount: realBriefs.length,
      demoBrief: freshShowcase,
    };
  });

  res.status(200).json({
    ok: true,
    removedDemoCount: result.removedDemoCount,
    preservedRealCount: result.preservedRealCount,
    demoBrief: stripTokenHashesForDeveloper(result.demoBrief),
  });
});

// POST /api/briefs — Extract & deterministically verify a new client request
// Supports mode: 'rule-based' when user explicitly runs offline fallback
app.post('/api/briefs', async (req: Request, res: Response) => {
  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const requestedMode = req.body?.mode === 'rule-based' ? 'rule-based' : 'gemini';

  if (!rawText) {
    res.status(400).json({ error: 'Please paste a client message before generating a brief.' });
    return;
  }
  if (rawText.length < 6) {
    res.status(400).json({ error: 'The client message is too short to analyze. Paste a full sentence or request.' });
    return;
  }
  if (rawText.length > MAX_INPUT_LENGTH) {
    res.status(400).json({
      error: `Message is too long (${rawText.length.toLocaleString()} chars). Maximum allowed length is ${MAX_INPUT_LENGTH.toLocaleString()} characters.`,
    });
    return;
  }

  try {
    const extraction =
      requestedMode === 'rule-based'
        ? extractBriefRuleBased(rawText)
        : await extractBriefWithGemini(rawText);

    const initialMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: 'initial' as const,
      text: rawText,
      createdAt: new Date().toISOString(),
      label: 'Original client message',
    };

    const brief = buildVerifiedBrief(
      extraction,
      initialMessage,
      requestedMode === 'rule-based' ? 'rule-based-fallback' : GEMINI_MODEL,
      requestedMode === 'rule-based' ? 'rule-based-fallback' : 'gemini'
    );

    if (extraction.ignoredPromptInjection) {
      brief.ruleTrace.unshift({
        id: `tr_${crypto.randomUUID().slice(0, 8)}`,
        rule: 'quote_downgraded',
        category: 'Safety check',
        summary: 'Treated instruction-like text as client data',
        detail: 'Embedded directives inside the pasted message were ignored; only verifiable project details were extracted.',
      });
    }

    const user = getSessionUser(req);
    brief.ownerId = user?.id ?? null;
    upsertBrief(brief);
    res.status(201).json({ brief: stripTokenHashesForDeveloper(brief) });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to analyze the client message right now. Please retry.';
    const status = (err as { statusCode?: number; status?: number })?.statusCode ??
      ((err as { status?: number })?.status === 429 ? 429 : 502);
    console.error('[POST /api/briefs]', message);
    res.status(status).json({ error: message, fallbackAvailable: true });
  }
});

// PATCH /api/briefs/:id/items/:itemId — Save human edits, client answers, or contradiction resolutions
app.patch('/api/briefs/:id/items/:itemId', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const itemId = String(req.params.itemId ?? '');
  if (!validateId(id) || !validateId(itemId)) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }

  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to edit this project.' });
    return;
  }

  const itemIndex = brief.items.findIndex((i) => i.id === itemId);
  if (itemIndex === -1) {
    res.status(404).json({ error: 'Brief item not found.' });
    return;
  }

  const body = (req.body ?? {}) as UpdateItemRequest;
  const prev = brief.items[itemIndex];

  const nextValue = typeof body.value === 'string' ? body.value.trim().slice(0, 500) : prev.value;
  let nextLabel: BriefLabel = prev.label;
  if (body.label !== undefined) {
    if (!VALID_LABELS.has(body.label)) {
      res.status(400).json({ error: 'Invalid label. Use confirmed, unclear, or missing.' });
      return;
    }
    nextLabel = body.label;
  }

  const nextQuoteInput =
    body.sourceQuote !== undefined
      ? (typeof body.sourceQuote === 'string' ? body.sourceQuote.trim().slice(0, 500) : null)
      : prev.sourceQuote;

  const match = findVerifiedQuote(nextQuoteInput, brief.messages);
  let downgradeReason: string | null = null;
  const vagueTerms = match.found && match.matchedText ? detectVagueTerms(match.matchedText).map((v) => v.term) : [];

  // Enforce the core BriefReady guarantee even on edits unless resolving a contradiction with a note
  let nextContradiction = prev.contradiction;
  let traceRule: 'user_edit' | 'resolved_conflict' = 'user_edit';
  let traceSummary = `Edited ${prev.category}`;

  if (body.resolveContradiction && prev.contradiction) {
    const resNote = typeof body.resolutionNote === 'string' ? body.resolutionNote.trim().slice(0, 400) : '';
    nextContradiction = {
      ...prev.contradiction,
      resolved: true,
      resolutionNote: resNote || nextValue,
    };
    traceRule = 'resolved_conflict';
    traceSummary = `Resolved conflict in ${prev.category}`;
  } else if (nextLabel === 'confirmed' && !match.found) {
    nextLabel = 'unclear';
    downgradeReason = nextQuoteInput
      ? 'Quote was not found verbatim in the client messages, so status stayed Unclear.'
      : 'No quote provided. Paste an exact quote from the client message to mark Confirmed.';
  }

  const nextQuestion =
    body.question !== undefined
      ? (typeof body.question === 'string' ? body.question.trim().slice(0, 300) || null : null)
      : nextLabel === 'confirmed'
        ? null
        : prev.question;

  const nextClientAnswer =
    body.clientAnswer !== undefined
      ? (typeof body.clientAnswer === 'string' ? body.clientAnswer.trim().slice(0, 500) || null : null)
      : prev.clientAnswer;

  const prevStatus =
    prev.evidenceStatus ??
    deriveEvidenceStatus({ label: prev.label, quoteVerified: prev.quoteVerified, contradiction: prev.contradiction });
  const nextStatus = deriveEvidenceStatus({
    label: nextLabel,
    quoteVerified: match.found,
    contradiction: nextContradiction,
  });

  const updatedItem = {
    ...prev,
    value: nextValue || (nextLabel === 'missing' ? 'To be confirmed' : prev.value),
    description: nextValue || (nextLabel === 'missing' ? 'To be confirmed' : prev.value),
    label: nextLabel,
    evidenceStatus: nextStatus,
    sourceQuote: match.found ? match.matchedText : nextQuoteInput || null,
    sourceMessageId: match.found ? match.messageId : null,
    quoteVerified: match.found,
    downgradeReason,
    vagueTerms,
    question: nextQuestion,
    clientAnswer: nextClientAnswer,
    contradiction: nextContradiction,
    editedByUser: true,
    isChecklistGap: nextLabel === 'missing' && !match.found,
  };

  const nextItems = [...brief.items];
  nextItems[itemIndex] = updatedItem;
  const sortedItems = sortBriefItems(nextItems);
  const nextQuestions = buildQuestionsFromItems(sortedItems, brief.questions);

  const traceEntry = {
    id: `tr_${crypto.randomUUID().slice(0, 8)}`,
    rule: traceRule,
    category: prev.category,
    summary: traceSummary,
    detail:
      traceRule === 'resolved_conflict'
        ? `User recorded resolution: "${nextContradiction?.resolutionNote}".`
        : body.clientAnswer !== undefined && body.label === undefined && body.value === undefined
          ? `Recorded client answer note for ${prev.category}.`
          : `Updated to ${nextLabel.toUpperCase()}${match.found ? ` with verified quote "${match.matchedText}"` : ''}.`,
  };

  const now = new Date().toISOString();
  const actorName = getSessionUser(req)?.name || 'Developer';

  let candidateBrief: BriefRecord = {
    ...brief,
    updatedAt: now,
    items: sortedItems,
    questions: nextQuestions,
    ruleTrace: [traceEntry, ...brief.ruleTrace],
  };
  candidateBrief.briefSections = {
    ...generateDefaultBriefSections(candidateBrief),
    ...(brief.briefSections ?? {}),
  };

  const statusChanged = prev.label !== nextLabel || prevStatus !== nextStatus;
  const valueChanged = prev.value !== updatedItem.value;
  const clarificationSolved =
    traceRule === 'resolved_conflict' ||
    (!prev.clientAnswer && Boolean(updatedItem.clientAnswer));

  if (statusChanged || valueChanged || clarificationSolved) {
    const evType: AuditEventType =
      clarificationSolved
        ? 'clarification_resolved'
        : statusChanged
          ? 'requirement_status_changed'
          : 'requirement_modified';
    candidateBrief = {
      ...candidateBrief,
      scopeEvents: appendAuditEvent(
        candidateBrief,
        {
          eventType: evType,
          stage: clarificationSolved ? 'client_clarification' : 'requirement_change',
          title:
            traceRule === 'resolved_conflict'
              ? `Resolved conflict in ${prev.category}`
              : statusChanged
                ? `${prev.category} status changed (${prevStatus} -> ${nextStatus})`
                : `Modified requirement: ${prev.category}`,
          description: traceEntry.detail,
          source: 'Clarity Canvas / Evidence Inspector',
          actor: actorName,
          actorRole: 'developer', // strictly server-assigned
          requirementAffected: prev.category,
          requirementId: prev.id,
          beforeText: `${prev.label}: ${prev.value}`,
          afterText: `${updatedItem.label}: ${updatedItem.value}`,
        },
        now
      ),
    };
  }

  const versionRes = maybeCreateAutoVersion(
    candidateBrief,
    {
      trigger: clarificationSolved ? 'auto_clarification' : 'auto_item_change',
      actor: actorName,
      actorRole: 'developer',
      summary:
        statusChanged
          ? `${prev.category} moved from ${prevStatus} to ${nextStatus}.`
          : `Updated ${prev.category}: ${updatedItem.value.slice(0, 120)}`,
      sourceLabel: 'Clarity Canvas Edit',
    },
    now
  );

  const saved = upsertBrief(versionRes.brief);
  res.json({
    brief: stripTokenHashesForDeveloper(saved),
    item: saved.items.find((i) => i.id === itemId) ?? updatedItem,
    versionCreated: versionRes.versionCreated,
  });
});

// POST /api/briefs/:id/items — Add a new requirement (verified quotes enforced; auto-versioned)
app.post('/api/briefs/:id/items', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to edit this project.' });
    return;
  }

  const category = sanitizePlainText(req.body?.category, 80);
  const value = sanitizePlainText(req.body?.value, 500);
  const rawQuote = sanitizePlainText(req.body?.sourceQuote, 500);
  const requestedLabel: BriefLabel = VALID_LABELS.has(req.body?.label) ? req.body.label : 'unclear';
  if (!category || !value) {
    res.status(400).json({ error: 'Requirement category and description are required.' });
    return;
  }

  const match = findVerifiedQuote(rawQuote, brief.messages);
  let nextLabel: BriefLabel = requestedLabel;
  let downgradeReason: string | null = null;
  if (nextLabel === 'confirmed' && !match.found) {
    nextLabel = 'unclear';
    downgradeReason = rawQuote
      ? 'Quote was not found verbatim in client messages, so requirement stayed Unclear.'
      : 'No exact client quote provided — held as Unclear until verified.';
  }

  const now = new Date().toISOString();
  const actorName = user?.name || 'Developer';
  const evidenceStatus = deriveEvidenceStatus({ label: nextLabel, quoteVerified: match.found, contradiction: null });
  const newItem: BriefItem = {
    id: `item_${crypto.randomUUID().slice(0, 8)}`,
    categoryKey: category.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'other',
    category,
    title: category,
    description: value,
    value,
    label: nextLabel,
    evidenceStatus,
    sourceQuote: match.found ? match.matchedText : rawQuote || null,
    sourceMessageId: match.found ? match.messageId : null,
    quoteVerified: match.found,
    downgradeReason,
    vagueTerms: match.found && match.matchedText ? detectVagueTerms(match.matchedText).map((v) => v.term) : [],
    question: nextLabel === 'confirmed' ? null : `Can you confirm "${category}" expectations with an exact reply?`,
    clientAnswer: null,
    contradiction: null,
    editedByUser: true,
    isChecklistGap: false,
    priority: 2,
    verificationExplanation: match.found
      ? `CONFIRMED: Exact supporting quote verified in source message ${match.messageId}.`
      : downgradeReason || 'Added by developer; awaiting verbatim client quote.',
  };

  const nextItems = sortBriefItems([...brief.items, newItem]);
  const nextQuestions = buildQuestionsFromItems(nextItems, brief.questions);
  let candidateBrief: BriefRecord = {
    ...brief,
    updatedAt: now,
    items: nextItems,
    questions: nextQuestions,
    ruleTrace: [
      {
        id: `tr_${crypto.randomUUID().slice(0, 8)}`,
        rule: match.found ? 'quote_verified' : 'user_edit',
        category,
        summary: `Added requirement: ${category}`,
        detail: match.found ? `Verified quote "${match.matchedText}".` : downgradeReason || 'Held as Unclear without verbatim quote.',
      },
      ...brief.ruleTrace,
    ],
  };
  candidateBrief.briefSections = {
    ...generateDefaultBriefSections(candidateBrief),
    ...(brief.briefSections ?? {}),
  };
  candidateBrief.scopeEvents = appendAuditEvent(
    candidateBrief,
    {
      eventType: 'requirement_added',
      stage: 'requirement_change',
      title: `Added requirement: ${category}`,
      description: `${value} (${evidenceStatus})`,
      source: 'Developer workspace',
      actor: actorName,
      actorRole: 'developer',
      requirementAffected: category,
      requirementId: newItem.id,
      beforeText: null,
      afterText: `${nextLabel}: ${value}`,
    },
    now
  );

  const versionRes = maybeCreateAutoVersion(
    candidateBrief,
    {
      trigger: 'auto_item_change',
      actor: actorName,
      actorRole: 'developer',
      summary: `Added requirement "${category}" (${evidenceStatus}).`,
      sourceLabel: 'Requirement Added',
    },
    now
  );

  const saved = upsertBrief(versionRes.brief);
  res.status(201).json({
    brief: stripTokenHashesForDeveloper(saved),
    item: newItem,
    versionCreated: versionRes.versionCreated,
  });
});

// DELETE /api/briefs/:id/items/:itemId — Remove a requirement (auto-versioned & audited)
app.delete('/api/briefs/:id/items/:itemId', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const itemId = String(req.params.itemId ?? '');
  if (!validateId(id) || !validateId(itemId)) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to edit this project.' });
    return;
  }
  const target = brief.items.find((i) => i.id === itemId);
  if (!target) {
    res.status(404).json({ error: 'Requirement not found.' });
    return;
  }
  if (brief.items.length <= 1) {
    res.status(400).json({ error: 'A project brief must keep at least one requirement item.' });
    return;
  }

  const now = new Date().toISOString();
  const actorName = user?.name || 'Developer';
  const nextItems = sortBriefItems(brief.items.filter((i) => i.id !== itemId));
  const nextQuestions = buildQuestionsFromItems(nextItems, brief.questions);

  let candidateBrief: BriefRecord = {
    ...brief,
    updatedAt: now,
    items: nextItems,
    questions: nextQuestions,
    ruleTrace: [
      {
        id: `tr_${crypto.randomUUID().slice(0, 8)}`,
        rule: 'user_edit',
        category: target.category,
        summary: `Removed requirement: ${target.category}`,
        detail: `Removed "${target.value}" from active brief requirements.`,
      },
      ...brief.ruleTrace,
    ],
  };
  candidateBrief.briefSections = generateDefaultBriefSections(candidateBrief);
  candidateBrief.scopeEvents = appendAuditEvent(
    candidateBrief,
    {
      eventType: 'requirement_removed',
      stage: 'requirement_change',
      title: `Removed requirement: ${target.category}`,
      description: `Removed "${target.value}".`,
      source: 'Developer workspace',
      actor: actorName,
      actorRole: 'developer',
      requirementAffected: target.category,
      requirementId: target.id,
      beforeText: `${target.label}: ${target.value}`,
      afterText: 'Removed',
    },
    now
  );

  const versionRes = maybeCreateAutoVersion(
    candidateBrief,
    {
      trigger: 'auto_item_change',
      actor: actorName,
      actorRole: 'developer',
      summary: `Removed requirement "${target.category}".`,
      sourceLabel: 'Requirement Removed',
    },
    now
  );

  const saved = upsertBrief(versionRes.brief);
  res.json({ brief: stripTokenHashesForDeveloper(saved), removedId: itemId });
});

// PATCH /api/briefs/:id/sections — Save edits to the full structured Project Brief
app.patch('/api/briefs/:id/sections', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to edit this project.' });
    return;
  }

  const incoming = (req.body?.sections ?? {}) as Partial<EditableBriefSections>;
  const allowedKeys: Array<keyof EditableBriefSections> = [
    'projectOverview',
    'confirmedScope',
    'pagesAndFeatures',
    'designRequirements',
    'contentAndAssets',
    'timeline',
    'clientResponsibilities',
    'deliverables',
    'definitionOfDone',
    'openQuestions',
    'toBeConfirmed',
  ];

  const base = {
    ...generateDefaultBriefSections(brief),
    ...(brief.briefSections ?? {}),
  };
  for (const key of allowedKeys) {
    if (typeof incoming[key] === 'string') {
      base[key] = incoming[key]!.slice(0, 4000);
    }
  }

  const now = new Date().toISOString();
  const actorName = user?.name || 'Developer';
  const candidateBrief = {
    ...brief,
    updatedAt: now,
    briefSections: base,
  };
  const versionRes = maybeCreateAutoVersion(
    candidateBrief,
    {
      trigger: 'auto_item_change',
      actor: actorName,
      actorRole: 'developer',
      summary: 'Updated structured brief document sections.',
      sourceLabel: 'Project Brief Editor',
    },
    now
  );
  const saved = upsertBrief(versionRes.brief);
  res.json({ brief: stripTokenHashesForDeveloper(saved), versionCreated: versionRes.versionCreated });
});

// PATCH /api/briefs/:id/questions/:questionId — Toggle answered or edit question text
app.patch('/api/briefs/:id/questions/:questionId', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const questionId = String(req.params.questionId ?? '');
  if (!validateId(id) || !validateId(questionId)) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }

  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to edit this project.' });
    return;
  }

  const qIdx = brief.questions.findIndex((q) => q.id === questionId);
  if (qIdx === -1) {
    res.status(404).json({ error: 'Question not found.' });
    return;
  }

  const body = (req.body ?? {}) as UpdateQuestionRequest;
  const prevQ = brief.questions[qIdx];
  const nextQ = {
    ...prevQ,
    answered: typeof body.answered === 'boolean' ? body.answered : prevQ.answered,
    text: typeof body.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 300) : prevQ.text,
  };

  const nextQuestions = [...brief.questions];
  nextQuestions[qIdx] = nextQ;

  const now = new Date().toISOString();
  const actorName = user?.name || 'Developer';
  let updatedBrief: BriefRecord = {
    ...brief,
    updatedAt: now,
    questions: nextQuestions,
  };

  if (!prevQ.answered && nextQ.answered) {
    updatedBrief = {
      ...updatedBrief,
      scopeEvents: appendAuditEvent(
        updatedBrief,
        {
          eventType: 'clarification_resolved',
          stage: 'client_clarification',
          title: `Clarification question marked answered: ${nextQ.category}`,
          description: nextQ.text,
          source: 'Clarification Engine',
          actor: actorName,
          actorRole: 'developer',
          requirementAffected: nextQ.category,
          requirementId: nextQ.relatedItemId,
          beforeText: 'Open question',
          afterText: `Answered: ${nextQ.text}`,
        },
        now
      ),
    };
  }

  const saved = upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(saved) });
});

// PATCH /api/briefs/:id/deliverables — Persist interactive deliverables checklist edits
app.patch('/api/briefs/:id/deliverables', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to edit this project.' });
    return;
  }
  const incoming = req.body?.deliverables;
  if (!Array.isArray(incoming)) {
    res.status(400).json({ error: 'Deliverables must be an array.' });
    return;
  }
  const sanitized = incoming.slice(0, 60).map((d) => ({
    id: typeof d?.id === 'string' && d.id.trim() ? d.id.trim().slice(0, 64) : `del_${crypto.randomUUID().slice(0, 8)}`,
    name: typeof d?.name === 'string' ? d.name.trim().slice(0, 120) : 'Deliverable',
    description: typeof d?.description === 'string' ? d.description.trim().slice(0, 400) : '',
    sourceItemId: typeof d?.sourceItemId === 'string' ? d.sourceItemId : null,
    sourceCategory: typeof d?.sourceCategory === 'string' ? d.sourceCategory.slice(0, 80) : 'Manual',
    completed: Boolean(d?.completed),
    clientDependency: typeof d?.clientDependency === 'string' ? d.clientDependency.trim().slice(0, 160) : '',
    notes: typeof d?.notes === 'string' ? d.notes.trim().slice(0, 400) : '',
    isUnresolved: Boolean(d?.isUnresolved),
    isManual: Boolean(d?.isManual),
  }));

  const now = new Date().toISOString();
  const actorName = user?.name || 'Developer';
  const candidateBrief = {
    ...brief,
    updatedAt: now,
    deliverables: sanitized,
  };
  const versionRes = maybeCreateAutoVersion(
    candidateBrief,
    {
      trigger: 'auto_item_change',
      actor: actorName,
      actorRole: 'developer',
      summary: `Updated deliverables checklist (${sanitized.filter((d) => !d.isUnresolved).length} active).`,
      sourceLabel: 'Deliverables Checklist',
    },
    now
  );
  const saved = upsertBrief(versionRes.brief);
  res.json({ brief: stripTokenHashesForDeveloper(saved), versionCreated: versionRes.versionCreated });
});

// POST /api/briefs/:id/versions — Save an explicit human-reviewed brief version snapshot (dedup-checked)
app.post('/api/briefs/:id/versions', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to save a version for this project.' });
    return;
  }
  const note = typeof req.body?.summary === 'string' && req.body.summary.trim()
    ? req.body.summary.trim().slice(0, 240)
    : `Saved reviewed brief snapshot (${brief.items.filter((i) => i.label === 'confirmed').length} confirmed).`;
  const now = new Date().toISOString();
  const actor = user?.name || 'Developer';
  const versionRes = maybeCreateAutoVersion(
    brief,
    {
      trigger: 'edit',
      actor,
      actorRole: 'developer', // server-enforced actor role
      summary: note,
      sourceLabel: 'Developer Workspace',
    },
    now
  );
  const saved = versionRes.versionCreated ? upsertBrief(versionRes.brief) : brief;
  res.status(versionRes.versionCreated ? 201 : 200).json({
    brief: stripTokenHashesForDeveloper(saved),
    version: versionRes.version,
    duplicatePrevented: !versionRes.versionCreated,
  });
});

// GET /api/briefs/:id/versions/compare?vA=1&vB=2 — Side-by-side comparison of any two versions
app.get('/api/briefs/:id/versions/compare', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to compare versions for this project.' });
    return;
  }

  const latestNum = brief.versions[brief.versions.length - 1]?.versionNumber ?? 1;
  const prevNum = brief.versions.length >= 2 ? brief.versions[brief.versions.length - 2].versionNumber : latestNum;
  const vA = req.query.vA ? Number(req.query.vA) : prevNum;
  const vB = req.query.vB ? Number(req.query.vB) : latestNum;

  if (!Number.isFinite(vA) || !Number.isFinite(vB)) {
    res.status(400).json({ error: 'Version numbers vA and vB must be valid numbers.' });
    return;
  }

  try {
    const comparison = compareBriefVersions(brief, vA, vB);
    res.json({ comparison });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Versions not found.' });
  }
});

// POST /api/briefs/:id/versions/:versionNumber/restore — Safely restore historical version as a NEW version
app.post('/api/briefs/:id/versions/:versionNumber/restore', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const versionNumber = Number(req.params.versionNumber);
  if (!validateId(id) || !Number.isInteger(versionNumber) || versionNumber < 1) {
    res.status(400).json({ error: 'Invalid brief or version identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to restore versions for this project.' });
    return;
  }
  if (!req.body?.confirmed) {
    res.status(400).json({ error: 'Explicit restore confirmation is required before creating a restored version.' });
    return;
  }

  try {
    const result = restoreBriefToVersion({
      brief,
      targetVersionNumber: versionNumber,
      actorName: user?.name || 'Developer',
      actorRole: 'developer', // server-enforced actor role
    });
    const saved = upsertBrief(result.brief);
    res.status(201).json({
      brief: stripTokenHashesForDeveloper(saved),
      restoredVersion: result.restoredVersion,
      requiresClientReapproval: result.requiresClientReapproval,
      revertedSummary: result.revertedSummary,
    });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Could not restore version.' });
  }
});

// GET /api/briefs/:id/audit — Filtered immutable audit timeline & live Project Activity Summary
app.get('/api/briefs/:id/audit', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to view audit logs for this project.' });
    return;
  }

  const events = brief.scopeEvents ?? [];
  const filtered = filterAuditEvents(events, {
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    actor: typeof req.query.actor === 'string' ? req.query.actor : undefined,
    actorRole: typeof req.query.actorRole === 'string' ? (req.query.actorRole as ActorRole) : undefined,
    eventType: typeof req.query.eventType === 'string' ? (req.query.eventType as AuditEventType) : undefined,
    requirementId: typeof req.query.requirementId === 'string' ? req.query.requirementId : undefined,
    changeRequestId: typeof req.query.changeRequestId === 'string' ? req.query.changeRequestId : undefined,
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
  });

  const sorted = [...filtered].sort((a, b) =>
    req.query.order === 'asc'
      ? new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      : new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const paging = parsePaginationParams(req.query as Record<string, unknown>, { limit: 100, maxLimit: 500 });
  const pagedEvents = paging.paginated ? sorted.slice(paging.offset, paging.offset + paging.limit) : sorted;
  const pagination: PaginationMeta = {
    page: paging.page,
    limit: paging.limit,
    total: sorted.length,
    totalPages: Math.max(1, Math.ceil(sorted.length / paging.limit)),
    hasMore: paging.offset + pagedEvents.length < sorted.length,
  };

  res.json({
    events: pagedEvents,
    totalEvents: events.length,
    filteredCount: sorted.length,
    pagination,
    activitySummary: computeProjectActivitySummary(brief),
  });
});

// Explicit append-only immutability guard — reject PUT/PATCH/DELETE on audit logs
app.all(['/api/briefs/:id/audit', '/api/briefs/:id/audit/:eventId'], (req: Request, res: Response, next) => {
  if (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    res.status(405).json({
      error: 'Audit records are append-only and immutable. Historical events cannot be edited or deleted.',
    });
    return;
  }
  next();
});

// GET /api/audit — Cross-project audit timeline search & activity filtering (optional pagination)
app.get('/api/audit', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  const accessibleBriefs = loadBriefs().filter((b) => canAccessBrief(b, user));
  const projectFilter = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const allEvents = accessibleBriefs.flatMap((b) =>
    (b.scopeEvents ?? []).map((ev) => ({ ...ev, projectTitle: b.title }))
  );

  const filtered = filterAuditEvents(allEvents, {
    projectId: projectFilter,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    actor: typeof req.query.actor === 'string' ? req.query.actor : undefined,
    actorRole: typeof req.query.actorRole === 'string' ? (req.query.actorRole as ActorRole) : undefined,
    eventType: typeof req.query.eventType === 'string' ? (req.query.eventType as AuditEventType) : undefined,
    requirementId: typeof req.query.requirementId === 'string' ? req.query.requirementId : undefined,
    changeRequestId: typeof req.query.changeRequestId === 'string' ? req.query.changeRequestId : undefined,
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
  });

  const sorted = [...filtered].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const paging = parsePaginationParams(req.query as Record<string, unknown>, { limit: 100, maxLimit: 500 });
  const pagedEvents = paging.paginated ? sorted.slice(paging.offset, paging.offset + paging.limit) : sorted;
  const pagination: PaginationMeta = {
    page: paging.page,
    limit: paging.limit,
    total: sorted.length,
    totalPages: Math.max(1, Math.ceil(sorted.length / paging.limit)),
    hasMore: paging.offset + pagedEvents.length < sorted.length,
  };

  res.json({
    events: pagedEvents,
    totalEvents: sorted.length,
    pagination,
    projectsSummary: accessibleBriefs.map(computeProjectActivitySummary),
  });
});

const VALID_EXPORT_DOC_TYPES = new Set<ExportDocumentType>([
  'complete_brief',
  'requirements_only',
  'approval_report',
  'scope_change_report',
  'evidence_verification_report',
  'ai_trust_report',
]);
const VALID_EXPORT_FORMATS = new Set<ExportFormat>(['pdf', 'markdown', 'json', 'html']);

function parseExportPayload(body: Record<string, unknown> | undefined) {
  const docTypeRaw = typeof body?.documentType === 'string' ? body.documentType : 'complete_brief';
  const documentType: ExportDocumentType = VALID_EXPORT_DOC_TYPES.has(docTypeRaw as ExportDocumentType)
    ? (docTypeRaw as ExportDocumentType)
    : 'complete_brief';
  const formatRaw = typeof body?.format === 'string' ? body.format.toLowerCase() : 'pdf';
  if (!VALID_EXPORT_FORMATS.has(formatRaw as ExportFormat)) {
    throw new Error(`Unsupported export format "${formatRaw}". Use pdf, markdown, json, or html.`);
  }
  const format = formatRaw as ExportFormat;

  const versionNumber =
    body?.versionNumber !== undefined && body?.versionNumber !== null && body?.versionNumber !== ''
      ? Number(body.versionNumber)
      : undefined;
  if (versionNumber !== undefined && (!Number.isInteger(versionNumber) || versionNumber < 1)) {
    throw new Error('versionNumber must be a positive integer.');
  }

  const rawSections = Array.isArray(body?.sections) ? body.sections : undefined;
  const sections: ExportSectionKey[] = rawSections
    ? rawSections.filter(
        (s): s is ExportSectionKey => typeof s === 'string' && ALL_EXPORT_SECTIONS.includes(s as ExportSectionKey)
      )
    : defaultSectionsForDocumentType(documentType);

  const coverRaw = body?.cover && typeof body.cover === 'object' ? (body.cover as Record<string, unknown>) : {};
  const cleanOpt = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? sanitizePlainText(v, max) : undefined;
  const cover: ExportCoverOverrides = {
    clientName: cleanOpt(coverRaw.clientName, 140),
    companyName: cleanOpt(coverRaw.companyName, 140),
    developerName: cleanOpt(coverRaw.developerName, 140),
    projectDescription: cleanOpt(coverRaw.projectDescription, 2000),
    businessObjectives: cleanOpt(coverRaw.businessObjectives, 1200),
    targetAudience: cleanOpt(coverRaw.targetAudience, 800),
    projectGoals: cleanOpt(coverRaw.projectGoals, 1200),
  };

  return {
    documentType,
    format,
    versionNumber,
    sections: sections.length > 0 ? sections : defaultSectionsForDocumentType(documentType),
    cover,
  };
}

// GET /api/briefs/:id/exports — List saved immutable export history for this project
app.get('/api/briefs/:id/exports', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to view export history for this project.' });
    return;
  }
  const exportsList = listExportsForProject(brief.id);
  res.json({ exports: exportsList, count: exportsList.length });
});

// POST /api/briefs/:id/exports/preview — Generate live non-persisted document preview from exact saved version
app.post('/api/briefs/:id/exports/preview', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to preview exports for this project.' });
    return;
  }

  try {
    const parsed = parseExportPayload(req.body);
    const model = buildDocumentModel(brief, {
      documentType: parsed.documentType,
      versionNumber: parsed.versionNumber,
      sections: parsed.sections,
      cover: parsed.cover,
      exportedBy: user?.name || 'Developer',
    });
    res.json({
      model,
      previewHtml: renderDocumentHtml(model),
      previewMarkdown: renderDocumentMarkdown(model),
      previewJson: renderDocumentJson(model),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid export preview request.';
    res.status(msg.includes('not found') ? 404 : 400).json({ error: msg });
  }
});

// POST /api/briefs/:id/exports/generate — Generate real PDF/MD/JSON/HTML document, persist immutable artifact & log audit event
app.post('/api/briefs/:id/exports/generate', async (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to export documents for this project.' });
    return;
  }

  let parsed: ReturnType<typeof parseExportPayload>;
  try {
    parsed = parseExportPayload(req.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid export options.' });
    return;
  }

  try {
    const now = new Date().toISOString();
    const actor = user?.name || 'Developer';
    const model = buildDocumentModel(brief, {
      documentType: parsed.documentType,
      versionNumber: parsed.versionNumber,
      sections: parsed.sections,
      cover: parsed.cover,
      exportedBy: actor,
      nowIso: now,
    });

    const buffer =
      parsed.format === 'pdf'
        ? await generateDocumentPdfBuffer(model)
        : parsed.format === 'markdown'
          ? Buffer.from(renderDocumentMarkdown(model), 'utf-8')
          : parsed.format === 'json'
            ? Buffer.from(renderDocumentJson(model), 'utf-8')
            : Buffer.from(renderDocumentHtml(model), 'utf-8');

    const slug = sanitizeSlug(brief.title);
    const typeSlug = parsed.documentType.replace(/_/g, '-');
    const filename = `${slug}-${typeSlug}-v${model.versionNumber}.${formatExtension(parsed.format)}`;
    const documentName = `${DOCUMENT_TYPE_LABELS[parsed.documentType]} — v${model.versionNumber}`;

    const exportRecord = saveExportArtifact({
      projectId: brief.id,
      projectTitle: brief.title,
      versionNumber: model.versionNumber,
      versionId: model.versionId,
      documentType: model.documentType,
      documentName,
      format: parsed.format,
      sections: model.sections,
      exportedBy: actor,
      exportedByRole: 'developer',
      exportedByUserId: user?.id ?? null,
      exportedAt: now,
      filename,
      approvalStatusAtExport: model.approval.approvalStatus,
      approvedVersionAtExport: model.approval.approvedVersionNumber,
      isHistoricalVersion: model.isHistoricalVersion,
      buffer,
    });

    const nextEvents = appendAuditEvent(
      brief,
      {
        eventType: 'document_exported',
        stage: 'document_exported',
        title: `Exported ${DOCUMENT_TYPE_LABELS[parsed.documentType]} (${parsed.format.toUpperCase()})`,
        description: `Generated immutable ${parsed.format.toUpperCase()} export (${exportRecord.id}) from Version ${model.versionNumber} (${model.versionId}).`,
        source: 'BriefReady Export Center',
        actor,
        actorRole: 'developer',
        requirementAffected: documentName,
        beforeText: null,
        afterText: `${filename} (${Math.max(1, Math.round(exportRecord.sizeBytes / 1024))} KB)`,
        versionNumber: model.versionNumber,
        versionId: model.versionId,
      },
      now
    );

    const saved = upsertBrief({ ...brief, updatedAt: now, scopeEvents: nextEvents });

    res.status(201).json({
      exportRecord,
      downloadUrl: `/api/briefs/${encodeURIComponent(brief.id)}/exports/${encodeURIComponent(exportRecord.id)}/download`,
      brief: stripTokenHashesForDeveloper(saved),
      warnings: model.warnings,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Document generation failed.';
    console.error('[POST /api/briefs/:id/exports/generate]', msg);
    res.status(msg.includes('not found') ? 404 : 500).json({
      error: msg.includes('not found') ? msg : 'Failed to generate document export. Please try again.',
    });
  }
});

// GET /api/briefs/:id/exports/:exportId/download — Download exact frozen historical export file
app.get('/api/briefs/:id/exports/:exportId/download', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const exportId = String(req.params.exportId ?? '');
  if (!validateId(id) || !validateId(exportId)) {
    res.status(400).json({ error: 'Invalid project or export identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to download this export.' });
    return;
  }

  const found = getExportArtifactForDownload(brief.id, exportId);
  if (!found) {
    res.status(404).json({ error: 'Export artifact not found.' });
    return;
  }

  res.setHeader('Content-Type', found.record.mimeType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${found.record.filename.replace(/["\r\n]/g, '')}"`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-BriefReady-Version', `v${found.record.versionNumber}`);
  res.setHeader('X-BriefReady-Export-Id', found.record.id);
  res.send(found.buffer);
});

// Enforce immutability on saved historical exports
app.all('/api/briefs/:id/exports/:exportId', (req: Request, res: Response, next) => {
  if (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    res.status(405).json({
      error: 'Saved document exports are immutable and cannot be overwritten or deleted.',
    });
    return;
  }
  next();
});

// POST /api/briefs/:id/exports — Record document export (PDF or Markdown) in immutable audit timeline
app.post('/api/briefs/:id/exports', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to export this project.' });
    return;
  }
  const format = req.body?.format === 'pdf' ? 'pdf' : 'markdown';
  const now = new Date().toISOString();
  const actor = user?.name || 'Developer';
  const latestVer = brief.versions[brief.versions.length - 1];
  const nextEvents = appendAuditEvent(
    brief,
    {
      eventType: 'document_exported',
      stage: 'document_exported',
      title: `Exported brief document (${format.toUpperCase()})`,
      description: `Generated ${format.toUpperCase()} document for Version ${latestVer?.versionNumber ?? brief.versions.length}.`,
      source: 'Brief Document Exporter',
      actor,
      actorRole: 'developer',
      requirementAffected: 'Full project brief',
      beforeText: null,
      afterText: `${format.toUpperCase()} export (v${latestVer?.versionNumber ?? brief.versions.length})`,
      versionNumber: latestVer?.versionNumber ?? brief.versions.length,
      versionId: latestVer?.versionId ?? buildVersionId(brief.id, latestVer?.versionNumber ?? 1),
    },
    now
  );
  const saved = upsertBrief({ ...brief, updatedAt: now, scopeEvents: nextEvents });
  res.status(201).json({ brief: stripTokenHashesForDeveloper(saved) });
});

// POST /api/briefs/:id/reply — Merge a client reply and return version diff
app.post('/api/briefs/:id/reply', async (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }

  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to update this project.' });
    return;
  }

  const replyText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const requestedMode = req.body?.mode === 'rule-based' ? 'rule-based' : 'gemini';

  if (!replyText) {
    res.status(400).json({ error: 'Please paste the client reply before merging.' });
    return;
  }
  if (replyText.length > MAX_INPUT_LENGTH) {
    res.status(400).json({
      error: `Reply is too long. Maximum allowed length is ${MAX_INPUT_LENGTH.toLocaleString()} characters.`,
    });
    return;
  }

  try {
    const mergePayload =
      requestedMode === 'rule-based'
        ? extractReplyUpdatesRuleBased(brief.items, brief.messages, replyText)
        : await extractReplyUpdatesWithGemini(brief.items, brief.messages, replyText);

    const replyNumber = brief.messages.filter((m) => m.role === 'reply').length + 1;
    const replyMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: 'reply' as const,
      text: replyText,
      createdAt: new Date().toISOString(),
      label: `Client reply #${replyNumber}`,
    };

    const updatedBrief = mergeVerifiedReply(brief, replyMessage, mergePayload);
    upsertBrief(updatedBrief);
    const latestVersion = updatedBrief.versions[updatedBrief.versions.length - 1];
    res.json({ brief: stripTokenHashesForDeveloper(updatedBrief), latestVersion });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to merge client reply right now. Please retry.';
    const status = (err as { statusCode?: number; status?: number })?.statusCode ??
      ((err as { status?: number })?.status === 429 ? 429 : 502);
    console.error('[POST /api/briefs/:id/reply]', message);
    res.status(status).json({ error: message, fallbackAvailable: true });
  }
});

// PATCH /api/briefs/:id — Rename brief title
app.patch('/api/briefs/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to rename this project.' });
    return;
  }
  const nextTitle = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
  if (!nextTitle) {
    res.status(400).json({ error: 'Project title cannot be empty.' });
    return;
  }
  const updatedBrief = {
    ...brief,
    title: nextTitle,
    updatedAt: new Date().toISOString(),
  };
  upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(updatedBrief) });
});

// POST /api/briefs/:id/restore — Restore a brief from Trash
app.post('/api/briefs/:id/restore', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to restore this project.' });
    return;
  }
  const updatedBrief = {
    ...brief,
    trashedAt: null,
    updatedAt: new Date().toISOString(),
  };
  upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(updatedBrief) });
});

// DELETE /api/briefs/:id — Soft-delete to Trash, or permanently remove with ?permanent=true
app.delete('/api/briefs/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to delete this project.' });
    return;
  }
  const permanent = req.query.permanent === 'true';
  if (permanent) {
    deleteBriefById(id);
    deleteExportsForProject(id);
    res.json({ deleted: true, permanent: true, id });
    return;
  }
  const updatedBrief = {
    ...brief,
    trashedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  upsertBrief(updatedBrief);
  res.json({ trashed: true, id, brief: stripTokenHashesForDeveloper(updatedBrief) });
});

const VALID_APPROVAL_STATUSES = new Set<ApprovalStatus>([
  'draft',
  'ready_for_review',
  'changes_requested',
  'approved',
]);

const VALID_CLIENT_REVIEW_STATUSES = new Set<ClientReviewStatus>([
  'pending',
  'confirmed',
  'rejected',
  'clarification_requested',
  'change_suggested',
]);

// PATCH /api/briefs/:id/approval — Update explicit approval workflow status (never auto-approved)
app.patch('/api/briefs/:id/approval', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to update approval for this project.' });
    return;
  }
  const nextStatus = req.body?.status as ApprovalStatus;
  if (!VALID_APPROVAL_STATUSES.has(nextStatus)) {
    res.status(400).json({
      error: 'Invalid approval status. Use draft, ready_for_review, changes_requested, or approved.',
    });
    return;
  }
  const now = new Date().toISOString();
  const prevStatus = brief.approvalStatus ?? 'draft';
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

  let nextApprovedHistory = [...(brief.approvedHistory ?? [])];
  let nextApprovedVersionNumber = brief.approvedVersionNumber ?? null;

  const currentVersionNumber = brief.versions[brief.versions.length - 1]?.versionNumber ?? brief.versions.length;
  if (nextStatus === 'approved') {
    nextApprovedHistory = [
      ...nextApprovedHistory,
      createApprovedSnapshot(
        brief,
        note || `Baseline v${currentVersionNumber} (developer status update — not token-verified client approval)`,
        currentVersionNumber
      ),
    ];
    nextApprovedVersionNumber = currentVersionNumber;
  }

  // IMPORTANT SECURITY RULE: Developer-side status updates NEVER write to verifiedApprovals.
  const actorName = getSessionUser(req)?.name || 'Developer';
  const nextScopeEvents = appendAuditEvent(
    brief,
    {
      eventType: nextStatus === 'approved' ? 'brief_version_created' : 'developer_responded',
      stage: nextStatus === 'approved' ? 'scope_approved' : 'client_review',
      title:
        nextStatus === 'approved'
          ? `Baseline v${currentVersionNumber} marked approved by developer`
          : `Status updated to ${nextStatus.replace(/_/g, ' ')} (developer-side)`,
      source: 'Developer workspace',
      actor: actorName,
      actorRole: 'developer',
      requirementAffected: 'Full project brief',
      beforeText: prevStatus.replace(/_/g, ' '),
      afterText: note || `${nextStatus.replace(/_/g, ' ')} (not client-token verified)`,
      approvalStatus: nextStatus.replace(/_/g, ' '),
      versionNumber: currentVersionNumber,
    },
    now
  );

  let updatedBrief: BriefRecord = {
    ...brief,
    updatedAt: now,
    approvalStatus: nextStatus,
    approvedVersionNumber: nextApprovedVersionNumber,
    approvedHistory: nextApprovedHistory,
    scopeEvents: nextScopeEvents,
  };

  if (nextStatus === 'approved') {
    const versionRes = maybeCreateAutoVersion(
      updatedBrief,
      {
        trigger: 'auto_baseline',
        actor: actorName,
        actorRole: 'developer',
        summary: note || `Approved project baseline changed to v${currentVersionNumber}.`,
        sourceLabel: 'Baseline Update',
      },
      now
    );
    updatedBrief = versionRes.brief;
  }

  const saved = upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(saved) });
});

// POST /api/briefs/:id/client-review — Save per-requirement feedback in local Client Alignment Mode
app.post('/api/briefs/:id/client-review', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to review this project.' });
    return;
  }
  const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim().slice(0, 80) : '';
  const targetLabel = typeof req.body?.targetLabel === 'string' ? req.body.targetLabel.trim().slice(0, 120) : targetId;
  const targetType =
    req.body?.targetType === 'deliverable' || req.body?.targetType === 'change'
      ? req.body.targetType
      : 'item';
  const status = req.body?.status as ClientReviewStatus;
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 600) : '';

  if (!targetId || !VALID_CLIENT_REVIEW_STATUSES.has(status)) {
    res.status(400).json({ error: 'Valid targetId and review status are required.' });
    return;
  }

  const now = new Date().toISOString();
  const prevReviews = brief.clientReviews ?? {};
  const nextReviews = {
    ...prevReviews,
    [targetId]: {
      targetId,
      targetType,
      status,
      comment,
      updatedAt: now,
    },
  };

  const nextScopeEvents = recordScopeEvent(brief, {
    stage: 'client_review',
    title: `Client feedback on ${targetLabel}`,
    source: 'Client Alignment Mode',
    requirementAffected: targetLabel,
    beforeText: prevReviews[targetId]?.status?.replace(/_/g, ' ') ?? 'pending',
    afterText: comment ? `${status.replace(/_/g, ' ')}: "${comment}"` : status.replace(/_/g, ' '),
    approvalStatus: status.replace(/_/g, ' '),
  });

  const updatedBrief = {
    ...brief,
    updatedAt: now,
    clientReviews: nextReviews,
    scopeEvents: nextScopeEvents,
  };
  upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(updatedBrief) });
});

// POST /api/briefs/:id/feedback/:targetId/respond — Developer triage for client feedback & suggested changes
const VALID_FEEDBACK_RESOLUTIONS = new Set<FeedbackResolution>(['accepted', 'rejected', 'responded']);

app.post('/api/briefs/:id/feedback/:targetId/respond', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const targetId = sanitizePlainText(req.params.targetId, 80);
  if (!validateId(id) || !targetId) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to respond to feedback on this project.' });
    return;
  }

  const existingReview = brief.clientReviews?.[targetId];
  if (!existingReview) {
    res.status(404).json({ error: 'No client feedback found for this requirement.' });
    return;
  }

  const resolution = req.body?.resolution as FeedbackResolution;
  if (!VALID_FEEDBACK_RESOLUTIONS.has(resolution)) {
    res.status(400).json({ error: 'Use resolution: accepted, rejected, or responded.' });
    return;
  }

  const responseText = sanitizePlainText(req.body?.response, 600);
  const applyWording = Boolean(req.body?.updateRequirement) && resolution === 'accepted';
  const overrideWording = sanitizePlainText(req.body?.updatedWording, 500);
  const now = new Date().toISOString();
  const actorName = user?.name || 'Developer';

  const prevComments: FeedbackComment[] = Array.isArray(existingReview.comments)
    ? existingReview.comments
    : [];
  const nextComments: FeedbackComment[] = responseText
    ? [
        ...prevComments,
        {
          id: `cmt_${crypto.randomUUID().slice(0, 8)}`,
          authorRole: 'developer',
          authorName: actorName,
          text: responseText,
          createdAt: now,
        },
      ]
    : prevComments;

  const updatedReview = {
    ...existingReview,
    developerResolution: resolution,
    developerResponse: responseText || existingReview.developerResponse || '',
    developerResolvedAt: now,
    comments: nextComments,
    updatedAt: now,
  };

  let nextMessages = brief.messages;
  let nextItems = brief.items;
  let nextQuestions = brief.questions;
  let nextRuleTrace = brief.ruleTrace;
  let targetLabel = targetId;

  const itemIdx = brief.items.findIndex((it) => it.id === targetId);
  if (itemIdx !== -1) {
    const prevItem = brief.items[itemIdx];
    targetLabel = prevItem.category;
    const acceptedText = (overrideWording || existingReview.suggestedWording || '').trim();
    if (applyWording && acceptedText) {
      // Strictly honor "No exact quote from the client, no Confirmed label":
      // Only confirm when accepting verbatim client-authored wording (or keep unverified as unclear).
      const isClientAuthored = Boolean(
        existingReview.suggestedWording &&
          existingReview.suggestedWording.trim() === acceptedText
      );
      const clientMsgId = `msg_cli_${crypto.randomUUID().slice(0, 8)}`;
      if (isClientAuthored) {
        nextMessages = [
          ...brief.messages,
          {
            id: clientMsgId,
            role: 'reply',
            text: acceptedText,
            createdAt: now,
            label: `Client suggested change (${existingReview.clientName || 'Client'})`,
          },
        ];
      }
      const match = findVerifiedQuote(acceptedText, nextMessages);
      const nextLabel: BriefLabel = match.found ? 'confirmed' : 'unclear';
      nextItems = [...brief.items];
      nextItems[itemIdx] = {
        ...prevItem,
        value: acceptedText,
        label: nextLabel,
        sourceQuote: match.found ? match.matchedText : prevItem.sourceQuote,
        sourceMessageId: match.found ? match.messageId : prevItem.sourceMessageId,
        quoteVerified: match.found,
        downgradeReason: match.found
          ? null
          : 'Accepted edit was modified by developer — paste verbatim client text to verify quote.',
        question: nextLabel === 'confirmed' ? null : prevItem.question,
        editedByUser: true,
        isChecklistGap: false,
      };
      nextItems = sortBriefItems(nextItems);
      nextQuestions = buildQuestionsFromItems(nextItems, brief.questions);
      nextRuleTrace = [
        {
          id: `tr_${crypto.randomUUID().slice(0, 8)}`,
          rule: match.found ? 'quote_verified' : 'user_edit',
          category: prevItem.category,
          summary: `Accepted client suggestion on ${prevItem.category}`,
          detail: match.found
            ? `Saved client-authored wording as verified source quote.`
            : `Updated text without verbatim client quote; kept as Unclear.`,
        },
        ...brief.ruleTrace,
      ];
    }
  } else {
    const chg = (brief.changeRequests ?? []).find((c) => c.id === targetId);
    if (chg) targetLabel = chg.requestedFeature;
  }

  const actionTitle =
    resolution === 'accepted'
      ? `Developer accepted suggested change on ${targetLabel}`
      : resolution === 'rejected'
        ? `Developer declined suggested change on ${targetLabel}`
        : `Developer responded to ${targetLabel}`;

  const nextScopeEvents = appendAuditEvent(
    brief,
    {
      eventType: 'developer_responded',
      stage: 'client_review',
      title: actionTitle,
      source: 'Developer Feedback Triage',
      actor: actorName,
      actorRole: 'developer',
      requirementAffected: targetLabel,
      requirementId: itemIdx !== -1 ? targetId : null,
      beforeText: existingReview.suggestedWording || existingReview.status.replace(/_/g, ' '),
      afterText:
        responseText ||
        (applyWording && existingReview.suggestedWording
          ? `Applied wording: "${existingReview.suggestedWording}"`
          : `Marked ${resolution}`),
      approvalStatus: resolution,
    },
    now
  );

  let updatedBrief: BriefRecord = {
    ...brief,
    updatedAt: now,
    messages: nextMessages,
    items: nextItems,
    questions: nextQuestions,
    ruleTrace: nextRuleTrace,
    clientReviews: {
      ...(brief.clientReviews ?? {}),
      [targetId]: updatedReview,
    },
    scopeEvents: nextScopeEvents,
  };
  updatedBrief.briefSections = {
    ...generateDefaultBriefSections(updatedBrief),
    ...(brief.briefSections ?? {}),
  };

  if (resolution === 'accepted') {
    const versionRes = maybeCreateAutoVersion(
      updatedBrief,
      {
        trigger: 'auto_feedback',
        actor: actorName,
        actorRole: 'developer',
        summary: `Accepted client feedback on ${targetLabel}.`,
        sourceLabel: 'Client Feedback Accepted',
      },
      now
    );
    updatedBrief = versionRes.brief;
  }

  const saved = upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(saved), review: updatedReview });
});

// POST /api/briefs/:id/scope-changes — Analyze a pasted client change request against approved brief
app.post('/api/briefs/:id/scope-changes', async (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  if (!canAccessBrief(brief, getSessionUser(req))) {
    res.status(403).json({ error: 'You do not have permission to analyze changes for this project.' });
    return;
  }

  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const requestedMode = req.body?.mode === 'rule-based' ? 'rule-based' : 'gemini';

  if (!rawText || rawText.length < 5) {
    res.status(400).json({ error: 'Please paste a client change request before analyzing scope.' });
    return;
  }
  if (rawText.length > MAX_INPUT_LENGTH) {
    res.status(400).json({
      error: `Change request is too long. Maximum allowed length is ${MAX_INPUT_LENGTH.toLocaleString()} characters.`,
    });
    return;
  }

  try {
    const analysis =
      requestedMode === 'rule-based'
        ? analyzeScopeChangeRuleBased(brief, rawText)
        : await analyzeScopeChangeWithGemini(brief, rawText);

    const changeMessageId = `msg_chg_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const { requests, summary } = verifyAndClassifyChanges(brief, changeMessageId, rawText, analysis);

    const outCount = requests.filter((r) => r.classification === 'out_of_scope').length;
    const conflictCount = requests.filter((r) => r.classification === 'possible_conflict').length;
    const inCount = requests.filter((r) => r.classification === 'in_scope').length;
    const unclearCount = requests.filter((r) => r.classification === 'needs_clarification').length;

    const actorName = getSessionUser(req)?.name || 'Developer';
    const baselineRef = brief.approvedVersionNumber ? `v${brief.approvedVersionNumber}` : `v${brief.versions.length}`;
    const eventsAfterRequest = recordScopeEvent(brief, {
      eventType: 'scope_change_requested',
      stage: 'change_requested',
      title: `New change request received (${requests.length} ${requests.length === 1 ? 'item' : 'items'})`,
      source: requestedMode === 'rule-based' ? 'Scope Guard (rule-based)' : 'Scope Guard (Gemini verified)',
      actor: actorName,
      actorRole: 'developer',
      actorVerified: true,
      requirementAffected: requests.map((r) => r.requestedFeature).slice(0, 4).join(', '),
      beforeText: `Approved baseline (${baselineRef})`,
      afterText: rawText.slice(0, 220),
      approvalStatus: 'Pending developer review',
      changeRequestId: requests[0]?.id,
    });
    const nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: eventsAfterRequest }, {
      eventType: 'scope_change_requested',
      stage: 'scope_analyzed',
      title: `Classified against baseline ${baselineRef}`,
      source: 'Scope Change Intelligence',
      actor: 'Verification Engine',
      actorRole: 'verification_system',
      actorVerified: true,
      requirementAffected: requests.map((r) => r.requestedFeature).slice(0, 4).join(', '),
      beforeText: `Baseline ${baselineRef}`,
      afterText: `${outCount} out of scope · ${inCount} in scope · ${unclearCount} unclear · ${conflictCount} conflict`,
      approvalStatus: conflictCount > 0 ? 'Conflict detected' : outCount > 0 ? 'Out of scope detected' : 'Classified',
      changeRequestId: requests[0]?.id,
    });

    const changeMessage = {
      id: changeMessageId,
      role: 'reply' as const,
      text: rawText,
      createdAt: now,
      label: `Scope change request`,
    };

    const updatedBrief = {
      ...brief,
      updatedAt: now,
      messages: [...brief.messages, changeMessage],
      changeRequests: [...requests, ...(brief.changeRequests ?? [])],
      scopeEvents: nextScopeEvents,
    };

    upsertBrief(updatedBrief);
    res.status(201).json({ brief: stripTokenHashesForDeveloper(updatedBrief), addedChanges: requests, summary });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to analyze scope change right now. Please retry.';
    const status =
      (err as { statusCode?: number; status?: number })?.statusCode ??
      ((err as { status?: number })?.status === 429 ? 429 : 502);
    console.error('[POST /api/briefs/:id/scope-changes]', message);
    res.status(status).json({ error: message, fallbackAvailable: true });
  }
});

// PATCH /api/briefs/:id/scope-changes/:changeId — Save impact estimates, decisions, alternatives, or client sign-off
app.patch('/api/briefs/:id/scope-changes/:changeId', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const changeId = String(req.params.changeId ?? '');
  if (!validateId(id) || !validateId(changeId)) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to update scope changes for this project.' });
    return;
  }

  const prevChange = (brief.changeRequests ?? []).find((c) => c.id === changeId);
  const patchBody = { ...(req.body ?? {}), decidedBy: user?.name || 'Developer' };

  try {
    const updatedBrief = applyChangePatch(brief, changeId, patchBody);
    upsertBrief(updatedBrief);
    const updatedChange = (updatedBrief.changeRequests ?? []).find((c) => c.id === changeId);

    if (prevChange && updatedChange && prevChange.decision !== updatedChange.decision) {
      const actor = user?.name || 'Developer';
      if (updatedChange.decision === 'accepted' && updatedChange.proposalStatus === 'awaiting_client_approval') {
        addNotification({
          briefId: brief.id,
          briefTitle: brief.title,
          type: 'scope_change_proposed',
          actorName: actor,
          message: `Proposed scope change v${updatedChange.proposedVersionNumber ?? updatedBrief.versions.length} for "${updatedChange.requestedFeature}" — awaiting client approval in Client Portal.`,
        });
      } else if (updatedChange.decision === 'rejected') {
        addNotification({
          briefId: brief.id,
          briefTitle: brief.title,
          type: 'scope_change_rejected',
          actorName: actor,
          message: `Rejected "${updatedChange.requestedFeature}" (baseline preserved): ${updatedChange.decisionNote}`,
        });
      } else if (updatedChange.decision === 'clarification_requested') {
        addNotification({
          briefId: brief.id,
          briefTitle: brief.title,
          type: 'clarification_requested',
          actorName: actor,
          message: `Sent clarification question to client for "${updatedChange.requestedFeature}": ${updatedChange.clarificationQuestion}`,
        });
      }
    }

    res.json({ brief: stripTokenHashesForDeveloper(updatedBrief), change: updatedChange });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update change request.';
    const status = /reason is required/i.test(message) ? 400 : 404;
    res.status(status).json({ error: message });
  }
});

// ------------------------------------------------------------------
// Client Collaboration Portal Link Management (Developer side)
// ------------------------------------------------------------------
app.post('/api/briefs/:id/review-links', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!validateId(id)) {
    res.status(400).json({ error: 'Invalid brief identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'You do not have permission to manage review links for this project.' });
    return;
  }

  const label = sanitizePlainText(req.body?.label, 80) || 'Client Review Link';
  const clientName = sanitizePlainText(req.body?.clientName, 80);
  const clientEmail = sanitizePlainText(req.body?.clientEmail, 120);
  const expiresInDays = Math.min(Math.max(Math.round(Number(req.body?.expiresInDays) || 7), 1), REVIEW_TOKEN_MAX_DAYS);

  const { record, rawToken } = createReviewLinkRecord({
    label,
    clientName,
    clientEmail,
    expiresInDays,
  });

  const nextScopeEvents = recordScopeEvent(brief, {
    eventType: 'review_link_generated',
    stage: 'client_review',
    title: `Generated expiring review link (${expiresInDays}d)`,
    source: 'Client Portal Security',
    actor: user?.name || 'Developer',
    actorRole: 'developer',
    actorVerified: true,
    requirementAffected: clientName || 'External client',
    beforeText: null,
    afterText: `Expires ${record.expiresAt.slice(0, 10)}`,
    approvalStatus: 'Link active',
  });

  const updatedBrief = {
    ...brief,
    updatedAt: new Date().toISOString(),
    reviewLinks: [record, ...(brief.reviewLinks ?? [])],
    scopeEvents: nextScopeEvents,
  };
  upsertBrief(updatedBrief);

  // Use APP_URL if configured, otherwise request origin
  const baseUrl =
    process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${req.protocol}://${req.get('host')}`;

  res.status(201).json({
    brief: stripTokenHashesForDeveloper(updatedBrief),
    reviewUrl: `${baseUrl}/client-review/${rawToken}`,
    reviewToken: rawToken,
    link: { ...record, tokenHash: '' },
  });
});

app.post('/api/briefs/:id/review-links/:linkId/regenerate', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const linkId = String(req.params.linkId ?? '');
  if (!validateId(id) || !validateId(linkId)) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'Permission denied.' });
    return;
  }
  const prevLink = (brief.reviewLinks ?? []).find((l) => l.id === linkId);
  if (!prevLink) {
    res.status(404).json({ error: 'Review link not found.' });
    return;
  }

  const now = new Date().toISOString();
  const expiresInDays = Math.min(Math.max(Math.round(Number(req.body?.expiresInDays) || 7), 1), REVIEW_TOKEN_MAX_DAYS);
  const { record, rawToken } = createReviewLinkRecord({
    label: prevLink.label,
    clientName: prevLink.clientName,
    clientEmail: prevLink.clientEmail,
    expiresInDays,
  });

  const nextLinks = [
    record,
    ...(brief.reviewLinks ?? []).map((l) =>
      l.id === linkId ? { ...l, revokedAt: l.revokedAt ?? now } : l
    ),
  ];

  const nextScopeEvents = recordScopeEvent(brief, {
    eventType: 'review_link_generated',
    stage: 'client_review',
    title: `Review link regenerated (${expiresInDays}d)`,
    source: 'Client Portal Security',
    actor: user?.name || 'Developer',
    actorRole: 'developer',
    actorVerified: true,
    requirementAffected: prevLink.clientName || prevLink.label,
    beforeText: `Revoked ···${prevLink.tokenPreview}`,
    afterText: `Issued ···${record.tokenPreview}, expires ${record.expiresAt.slice(0, 10)}`,
    approvalStatus: 'Link active',
  });

  const updatedBrief = {
    ...brief,
    updatedAt: now,
    reviewLinks: nextLinks,
    scopeEvents: nextScopeEvents,
  };
  upsertBrief(updatedBrief);

  const baseUrl =
    process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${req.protocol}://${req.get('host')}`;

  res.status(201).json({
    brief: stripTokenHashesForDeveloper(updatedBrief),
    reviewUrl: `${baseUrl}/client-review/${rawToken}`,
    reviewToken: rawToken,
    link: { ...record, tokenHash: '' },
  });
});

app.delete('/api/briefs/:id/review-links/:linkId', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const linkId = String(req.params.linkId ?? '');
  if (!validateId(id) || !validateId(linkId)) {
    res.status(400).json({ error: 'Invalid identifier.' });
    return;
  }
  const brief = getBriefById(id);
  if (!brief) {
    res.status(404).json({ error: 'Brief not found.' });
    return;
  }
  const user = getSessionUser(req);
  if (!canAccessBrief(brief, user)) {
    res.status(403).json({ error: 'Permission denied.' });
    return;
  }
  const target = (brief.reviewLinks ?? []).find((l) => l.id === linkId);
  if (!target) {
    res.status(404).json({ error: 'Review link not found.' });
    return;
  }
  const now = new Date().toISOString();
  const nextLinks = (brief.reviewLinks ?? []).map((l) =>
    l.id === linkId ? { ...l, revokedAt: l.revokedAt ?? now } : l
  );
  const nextScopeEvents = recordScopeEvent(brief, {
    stage: 'client_review',
    title: `Review link revoked`,
    source: 'Client Portal Security',
    actor: user?.name || 'Developer',
    requirementAffected: target.clientName || target.label,
    beforeText: `Active ···${target.tokenPreview}`,
    afterText: 'Revoked',
    approvalStatus: 'Link revoked',
  });
  const updatedBrief = { ...brief, updatedAt: now, reviewLinks: nextLinks, scopeEvents: nextScopeEvents };
  upsertBrief(updatedBrief);
  res.json({ brief: stripTokenHashesForDeveloper(updatedBrief) });
});

// ------------------------------------------------------------------
// Public Token-Verified Client Collaboration Portal Endpoints
// ------------------------------------------------------------------
app.get('/api/portal/:token', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const { brief, link } = resolved.data;
  const now = new Date().toISOString();
  const lastOpenedMs = link.lastAccessedAt ? new Date(link.lastAccessedAt).getTime() : 0;
  const shouldNotifyOpen = !lastOpenedMs || Date.now() - lastOpenedMs > 15 * 60 * 1000;

  const nextLinks = (brief.reviewLinks ?? []).map((l) =>
    l.id === link.id ? { ...l, lastAccessedAt: now } : l
  );
  const updatedLink = { ...link, lastAccessedAt: now };

  const actorLabel = link.clientName || 'Client';
  const nextScopeEvents = shouldNotifyOpen
    ? recordScopeEvent(brief, {
        eventType: 'review_link_opened',
        stage: 'client_review',
        title: `Client opened project`,
        source: 'Verified Client Portal',
        actor: `Client: ${actorLabel}`,
        actorRole: 'client',
        actorVerified: true,
        requirementAffected: 'Project review link',
        beforeText: null,
        afterText: `Opened link ···${link.tokenPreview}`,
        approvalStatus: 'Opened',
        versionNumber: brief.versions.length,
      })
    : brief.scopeEvents;

  const nextBrief = {
    ...brief,
    reviewLinks: nextLinks,
    scopeEvents: nextScopeEvents,
  };
  upsertBrief(nextBrief);

  if (shouldNotifyOpen) {
    addNotification({
      briefId: brief.id,
      briefTitle: brief.title,
      type: 'link_opened',
      actorName: actorLabel,
      message: `${actorLabel} opened the secure review link for Version ${brief.versions.length}.`,
    });
  }

  res.json({ project: sanitizeBriefForClientPortal(nextBrief, updatedLink) });
});

function applyPortalFeedbackEntry(
  brief: BriefRecord,
  entry: {
    targetId: string;
    targetLabel: string;
    targetType: 'item' | 'deliverable' | 'change';
    status: ClientReviewStatus;
    comment: string;
    reason: string;
    suggestedWording: string;
    clientName: string;
  },
  now: string
) {
  const prevReviews = brief.clientReviews ?? {};
  const existing = prevReviews[entry.targetId];
  const prevComments: FeedbackComment[] = Array.isArray(existing?.comments) ? existing.comments : [];
  const commentParts = [
    entry.comment,
    entry.reason && entry.reason !== entry.comment ? `Reason: ${entry.reason}` : '',
    entry.suggestedWording ? `Suggested wording: "${entry.suggestedWording}"` : '',
  ].filter(Boolean);
  const combinedThreadText = commentParts.join(' · ');

  const nextComments: FeedbackComment[] = combinedThreadText
    ? [
        ...prevComments,
        {
          id: `cmt_${crypto.randomUUID().slice(0, 8)}`,
          authorRole: 'client',
          authorName: entry.clientName,
          text: combinedThreadText,
          createdAt: now,
        },
      ]
    : prevComments;

  const nextReview = {
    targetId: entry.targetId,
    targetType: entry.targetType,
    status: entry.status,
    comment: entry.comment,
    reason: entry.reason || existing?.reason || '',
    suggestedWording: entry.suggestedWording || existing?.suggestedWording || '',
    clientName: entry.clientName,
    developerResolution: 'pending' as FeedbackResolution,
    developerResponse: existing?.developerResponse ?? '',
    developerResolvedAt: null,
    comments: nextComments,
    updatedAt: now,
  };

  const titleByStatus: Record<ClientReviewStatus, string> = {
    confirmed: `Requirement confirmed: ${entry.targetLabel}`,
    clarification_requested: `Clarification requested: ${entry.targetLabel}`,
    change_suggested: `Change suggested: ${entry.targetLabel}`,
    rejected: `Requirement rejected: ${entry.targetLabel}`,
    pending: `Comment added: ${entry.targetLabel}`,
  };

  const nextScopeEvents = recordScopeEvent(brief, {
    eventType: 'client_feedback_submitted',
    stage: 'client_review',
    title: titleByStatus[entry.status],
    source: 'Verified Client Portal',
    actor: `Client: ${entry.clientName}`,
    actorRole: 'client',
    actorVerified: true,
    requirementAffected: entry.targetLabel,
    requirementId: entry.targetType === 'item' ? entry.targetId : null,
    changeRequestId: entry.targetType === 'change' ? entry.targetId : undefined,
    beforeText: existing?.status?.replace(/_/g, ' ') ?? 'pending',
    afterText: combinedThreadText
      ? `${entry.status.replace(/_/g, ' ')}: "${combinedThreadText}"`
      : entry.status.replace(/_/g, ' '),
    approvalStatus: entry.status.replace(/_/g, ' '),
  });

  const nextApprovalStatus: ApprovalStatus =
    entry.status === 'change_suggested' || entry.status === 'rejected'
      ? 'changes_requested'
      : brief.approvalStatus ?? 'ready_for_review';

  return {
    ...brief,
    updatedAt: now,
    lastClientFeedbackAt: now,
    approvalStatus: nextApprovalStatus,
    clientReviews: {
      ...prevReviews,
      [entry.targetId]: nextReview,
    },
    scopeEvents: nextScopeEvents,
  };
}

function notificationTypeForFeedback(status: ClientReviewStatus): DeveloperNotification['type'] {
  if (status === 'clarification_requested') return 'clarification_requested';
  if (status === 'change_suggested' || status === 'rejected') return 'change_suggested';
  return 'client_feedback';
}

app.post('/api/portal/:token/feedback', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const { brief, link } = resolved.data;

  const targetId = sanitizePlainText(req.body?.targetId, 80);
  const targetLabel = sanitizePlainText(req.body?.targetLabel, 120) || targetId;
  const targetType =
    req.body?.targetType === 'deliverable' || req.body?.targetType === 'change'
      ? req.body.targetType
      : 'item';
  const status = req.body?.status as ClientReviewStatus;
  const comment = sanitizePlainText(req.body?.comment, 600);
  const reason = sanitizePlainText(req.body?.reason, 500);
  const suggestedWording = sanitizePlainText(req.body?.suggestedWording, 500);
  const clientName = sanitizePlainText(req.body?.clientName, 80) || link.clientName || 'Client';

  if (!targetId || !VALID_CLIENT_REVIEW_STATUSES.has(status)) {
    res.status(400).json({ error: 'Valid targetId and feedback status are required.' });
    return;
  }

  const now = new Date().toISOString();
  const updatedBrief = applyPortalFeedbackEntry(
    brief,
    { targetId, targetLabel, targetType, status, comment, reason, suggestedWording, clientName },
    now
  );
  upsertBrief(updatedBrief);

  addNotification({
    briefId: brief.id,
    briefTitle: brief.title,
    type: notificationTypeForFeedback(status),
    actorName: clientName,
    message: `${clientName} marked "${targetLabel}" as ${status.replace(/_/g, ' ')}${
      suggestedWording ? ` — suggested: "${suggestedWording}"` : comment ? `: "${comment}"` : ''
    }`,
  });

  res.json({ project: sanitizeBriefForClientPortal(updatedBrief, link) });
});

app.post('/api/portal/:token/feedback/batch', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const { brief, link } = resolved.data;
  const entries = req.body?.entries;
  const clientName = sanitizePlainText(req.body?.clientName, 80) || link.clientName || 'Client';

  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 50) {
    res.status(400).json({ error: 'Provide between 1 and 50 feedback entries to submit.' });
    return;
  }

  const now = new Date().toISOString();
  let updatedBrief = brief;
  let savedCount = 0;
  let clarificationCount = 0;
  let suggestedCount = 0;

  for (const raw of entries) {
    const targetId = sanitizePlainText(raw?.targetId, 80);
    const targetLabel = sanitizePlainText(raw?.targetLabel, 120) || targetId;
    const targetType =
      raw?.targetType === 'deliverable' || raw?.targetType === 'change' ? raw.targetType : 'item';
    const status = raw?.status as ClientReviewStatus;
    if (!targetId || !VALID_CLIENT_REVIEW_STATUSES.has(status)) {
      res.status(400).json({ error: 'Each feedback entry must include a valid targetId and status.' });
      return;
    }
    const entryClientName = sanitizePlainText(raw?.clientName, 80) || clientName;
    updatedBrief = applyPortalFeedbackEntry(
      updatedBrief,
      {
        targetId,
        targetLabel,
        targetType,
        status,
        comment: sanitizePlainText(raw?.comment, 600),
        reason: sanitizePlainText(raw?.reason, 500),
        suggestedWording: sanitizePlainText(raw?.suggestedWording, 500),
        clientName: entryClientName,
      },
      now
    );
    savedCount += 1;
    if (status === 'clarification_requested') clarificationCount += 1;
    if (status === 'change_suggested' || status === 'rejected') suggestedCount += 1;
  }

  upsertBrief(updatedBrief);

  addNotification({
    briefId: brief.id,
    briefTitle: brief.title,
    type:
      suggestedCount > 0
        ? 'change_suggested'
        : clarificationCount > 0
          ? 'clarification_requested'
          : 'client_feedback',
    actorName: clientName,
    message: `${clientName} submitted ${savedCount} review ${savedCount === 1 ? 'item' : 'items'}${
      clarificationCount || suggestedCount
        ? ` (${clarificationCount} clarification, ${suggestedCount} change suggestion)`
        : ''
    }.`,
  });

  res.json({
    project: sanitizeBriefForClientPortal(updatedBrief, link),
    savedCount,
  });
});

app.post('/api/portal/:token/change-request', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const { brief, link } = resolved.data;
  const text = sanitizePlainText(req.body?.text, 4000);
  const clientName = sanitizePlainText(req.body?.clientName, 80) || link.clientName || 'Client';
  if (!text || text.length < 5) {
    res.status(400).json({ error: 'Please describe the requested change clearly.' });
    return;
  }

  const analysis = analyzeScopeChangeRuleBased(brief, text);
  const msgId = `msg_pcr_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const { requests } = verifyAndClassifyChanges(brief, msgId, text, analysis);

  const nextScopeEvents = recordScopeEvent(brief, {
    eventType: 'scope_change_requested',
    stage: 'change_requested',
    title: `${clientName} submitted a scope change request (${requests.length} ${requests.length === 1 ? 'item' : 'items'})`,
    source: 'Verified Client Portal',
    actor: `Client: ${clientName}`,
    actorRole: 'client',
    actorVerified: true,
    requirementAffected: requests.map((r) => r.requestedFeature).slice(0, 4).join(', '),
    beforeText: `Approved baseline (${brief.approvedVersionNumber ? `v${brief.approvedVersionNumber}` : `v${brief.versions.length}`})`,
    afterText: `Pending developer review`,
    approvalStatus: 'Pending review',
    changeRequestId: requests[0]?.id,
  });

  const updatedBrief = {
    ...brief,
    updatedAt: now,
    lastClientFeedbackAt: now,
    messages: [
      ...brief.messages,
      { id: msgId, role: 'reply' as const, text, createdAt: now, label: `Client portal request (${clientName})` },
    ],
    changeRequests: [...requests, ...(brief.changeRequests ?? [])],
    scopeEvents: nextScopeEvents,
  };
  upsertBrief(updatedBrief);

  addNotification({
    briefId: brief.id,
    briefTitle: brief.title,
    type: requests.some((r) => r.classification === 'possible_conflict') ? 'scope_conflict' : 'client_change_request',
    actorName: clientName,
    message: `${clientName} requested: "${text.slice(0, 120)}${text.length > 120 ? '…' : ''}"`,
  });

  res.status(201).json({
    project: sanitizeBriefForClientPortal(updatedBrief, link),
    addedCount: requests.length,
  });
});

app.post('/api/portal/:token/approve', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  const { brief, link } = resolved.data;
  const clientName = sanitizePlainText(req.body?.clientName, 80) || link.clientName;
  const clientEmail = sanitizePlainText(req.body?.clientEmail, 120) || link.clientEmail;
  const note = sanitizePlainText(req.body?.note, 400);

  if (!clientName || clientName.length < 2) {
    res.status(400).json({ error: 'Please enter your full name to confirm approval.' });
    return;
  }
  if (!req.body?.confirmedExplicitly) {
    res.status(400).json({ error: 'Please check the confirmation box before submitting final approval.' });
    return;
  }

  const versionNum = brief.versions[brief.versions.length - 1]?.versionNumber ?? brief.versions.length;
  // Idempotent repeated approval: same review link + same version returns existing approval without duplicating.
  const existingApproval = (brief.verifiedApprovals ?? []).find(
    (a) => a.reviewLinkId === link.id && a.versionNumber === versionNum
  );
  if (existingApproval) {
    res.status(200).json({
      project: sanitizeBriefForClientPortal(brief, link),
      approval: existingApproval,
      alreadyApproved: true,
    });
    return;
  }

  const now = new Date().toISOString();
  const unresolvedCountAtApproval = brief.items.filter((i) => i.label !== 'confirmed').length;
  const approvalRecord = {
    id: `apr_${crypto.randomUUID().slice(0, 8)}`,
    briefId: brief.id,
    clientName,
    clientEmail,
    note,
    versionNumber: versionNum,
    versionId: `v${versionNum}`,
    reviewLinkId: link.id,
    reviewTokenPreview: link.tokenPreview,
    unresolvedCountAtApproval,
    verifiedByToken: true as const,
    approvalStatus: 'approved' as const,
    approvedAt: now,
  };

  const nextLinks = (brief.reviewLinks ?? []).map((l) =>
    l.id === link.id ? { ...l, usedForApprovalAt: now } : l
  );

  const nextApprovedHistory = [
    ...(brief.approvedHistory ?? []),
    createApprovedSnapshot(
      brief,
      `Approved Baseline v${versionNum} by ${clientName}`,
      versionNum,
      undefined,
      { approvedBy: clientName, approvedByRole: 'client', approvedAt: now }
    ),
  ];

  const nextScopeEvents = appendAuditEvent(
    brief,
    {
      eventType: 'client_brief_approved',
      stage: 'scope_approved',
      title: `Client approved final brief v${versionNum} (token-verified)`,
      source: 'Verified Client Portal',
      actor: `Client: ${clientName}`,
      actorRole: 'client',
      actorVerified: true,
      requirementAffected: `Full project brief (${unresolvedCountAtApproval} unresolved not silently approved)`,
      beforeText: (brief.approvalStatus ?? 'ready_for_review').replace(/_/g, ' '),
      afterText: note ? `Approved by ${clientName}: "${note}"` : `Approved by ${clientName}`,
      approvalStatus: 'Verified client approval',
      versionNumber: versionNum,
    },
    now
  );

  const updatedBrief = {
    ...brief,
    updatedAt: now,
    lastClientFeedbackAt: now,
    approvalStatus: 'approved' as const,
    approvedVersionNumber: versionNum,
    approvedHistory: nextApprovedHistory,
    verifiedApprovals: [approvalRecord, ...(brief.verifiedApprovals ?? [])],
    reviewLinks: nextLinks,
    scopeEvents: nextScopeEvents,
  };
  upsertBrief(updatedBrief);

  addNotification({
    briefId: brief.id,
    briefTitle: brief.title,
    type: 'client_approval',
    actorName: clientName,
    message: `${clientName} submitted verified approval for Version ${versionNum}.`,
  });

  res.status(201).json({
    project: sanitizeBriefForClientPortal(updatedBrief, { ...link, usedForApprovalAt: now }),
    approval: approvalRecord,
    alreadyApproved: false,
  });
});

// Client approves or rejects a proposed scope change via verified portal token
app.post('/api/portal/:token/scope-changes/:changeId/decision', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const changeId = String(req.params.changeId ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!validateId(changeId)) {
    res.status(400).json({ error: 'Invalid change identifier.' });
    return;
  }

  const { brief, link } = resolved.data;
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const clientName = sanitizePlainText(req.body?.clientName, 80) || link.clientName;
  const clientEmail = sanitizePlainText(req.body?.clientEmail, 120) || link.clientEmail;
  const note = sanitizePlainText(req.body?.note, 400);

  if (!decision) {
    res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
    return;
  }
  if (!clientName || clientName.length < 2) {
    res.status(400).json({ error: 'Please enter your name before submitting your decision.' });
    return;
  }

  try {
    const updatedBrief = applyClientScopeChangeDecision({
      brief,
      changeId,
      decision,
      clientName,
      clientEmail,
      note,
    });
    upsertBrief(updatedBrief);
    const updatedChange = (updatedBrief.changeRequests ?? []).find((c) => c.id === changeId);

    addNotification({
      briefId: brief.id,
      briefTitle: brief.title,
      type: decision === 'approved' ? 'scope_change_approved' : 'scope_change_rejected',
      actorName: clientName,
      message:
        decision === 'approved'
          ? `${clientName} approved proposed scope change "${updatedChange?.requestedFeature ?? changeId}".`
          : `${clientName} rejected proposed scope change "${updatedChange?.requestedFeature ?? changeId}"${note ? `: "${note}"` : '.'}`,
    });

    res.json({
      project: sanitizeBriefForClientPortal(updatedBrief, link),
      change: updatedChange,
    });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Change request not found.' });
  }
});

// Client replies to a developer's scope clarification question via verified portal token
app.post('/api/portal/:token/scope-changes/:changeId/clarify', portalLimiter, (req: Request, res: Response) => {
  const rawToken = String(req.params.token ?? '');
  const changeId = String(req.params.changeId ?? '');
  const resolved = resolvePortalToken(rawToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }
  if (!validateId(changeId)) {
    res.status(400).json({ error: 'Invalid change identifier.' });
    return;
  }

  const { brief, link } = resolved.data;
  const responseText = sanitizePlainText(req.body?.response, 1500);
  const clientName = sanitizePlainText(req.body?.clientName, 80) || link.clientName || 'Client';
  if (!responseText || responseText.length < 3) {
    res.status(400).json({ error: 'Please write a response to the clarification question.' });
    return;
  }

  try {
    const updatedBrief = applyClientClarificationReply({
      brief,
      changeId,
      responseText,
      clientName,
    });
    upsertBrief(updatedBrief);
    const updatedChange = (updatedBrief.changeRequests ?? []).find((c) => c.id === changeId);

    addNotification({
      briefId: brief.id,
      briefTitle: brief.title,
      type: 'scope_change_clarification_reply',
      actorName: clientName,
      message: `${clientName} replied to scope clarification for "${updatedChange?.requestedFeature ?? changeId}": "${responseText.slice(0, 120)}"`,
    });

    res.json({ project: sanitizeBriefForClientPortal(updatedBrief, link) });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Change request not found.' });
  }
});

// JSON 404 for unknown API paths (never fall through to SPA HTML)
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Centralized API error handler (handles malformed JSON, payload caps, and hides stack traces)
app.use(centralErrorHandler);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8.3 still opens a WebSocket on port 24678 in middleware mode even with hmr/ws disabled,
    // which rejects at @vite/client:234:39 behind this proxy. Keep all exports intact while skipping
    // the unused HMR socket connection.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const mod = await vite.transformRequest('/@vite/client');
        if (!mod?.code) {
          next();
          return;
        }
        const patched = mod.code.replace(
          'await wsTransport.connect(handlers);',
          '/* HMR disabled in middleware mode — skip WebSocket connect */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1d',
        immutable: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.use(centralErrorHandler);

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'info',
        event: 'server_started',
        port: PORT,
        mode: isProd ? 'production' : 'development',
        storageMode: getStorageMode(),
        aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      })
    );
  });

  // Bounded HTTP server timeouts for production reliability
  server.requestTimeout = 45_000;
  server.headersTimeout = 50_000;
  server.keepAliveTimeout = 65_000;

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(sessionCleanupTimer);
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'info',
        event: 'server_shutdown_start',
        signal,
      })
    );
    const forceExit = setTimeout(() => {
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'error',
          event: 'server_shutdown_timeout',
        })
      );
      process.exit(1);
    }, 10_000);
    if (typeof forceExit.unref === 'function') forceExit.unref();

    server.close(async () => {
      try {
        await closeDbPool();
      } catch (err) {
        console.error(
          JSON.stringify({
            ts: new Date().toISOString(),
            level: 'error',
            event: 'pg_pool_close_error',
            reason: err instanceof Error ? err.message : 'unknown',
          })
        );
      } finally {
        clearTimeout(forceExit);
        process.exit(0);
      }
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      event: 'server_start_failed',
      reason: err instanceof Error ? err.message : 'unknown',
    })
  );
  process.exit(1);
});
