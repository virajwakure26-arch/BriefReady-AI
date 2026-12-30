import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  parseAndValidateExtraction,
  parseAndValidateReplyMerge,
  parseAndValidateScopeAnalysis,
  runWithTimeoutAndRetry,
} from '../server/gemini.js';
import {
  hashPassword,
  safeSecretEqual,
  timingSafeHexEquals,
  verifyPassword,
  verifyTokenHash,
} from '../server/security.js';
import {
  isValidBackupBriefShape,
  loadBriefs,
  loadNotifications,
  loadUsers,
  saveBriefs,
  saveNotifications,
  saveUsers,
  withStoreWriteLock,
} from '../server/store.js';

const BASE = 'http://127.0.0.1:3000';
const DATA_DIR = path.resolve(process.cwd(), 'data');

async function req(
  urlPath: string,
  options: RequestInit & { token?: string; extraHeaders?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.extraHeaders ?? {}),
  };
  const res = await fetch(`${BASE}${urlPath}`, { ...options, headers });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { raw: text };
  }
  return { status: res.status, headers: res.headers, body, raw: text };
}

describe('Phase 6: Security, RBAC, AI Reliability & Storage Tests', () => {
  const createdBriefIds = new Set<string>();
  const createdUserEmails = new Set<string>();
  const initialBriefIds = new Set(loadBriefs().map((b) => b.id));
  const initialNotifIds = new Set(loadNotifications().map((n) => n.id));
  const initialUserIds = new Set(loadUsers().map((u) => u.id));
  const backupsDir = path.join(DATA_DIR, 'backups');
  const initialBackups = new Set(fs.existsSync(backupsDir) ? fs.readdirSync(backupsDir) : []);

  after(() => {
    // Restore clean data/ state after integration tests
    saveBriefs(loadBriefs().filter((b) => initialBriefIds.has(b.id) || !createdBriefIds.has(b.id)));
    saveNotifications(loadNotifications().filter((n) => initialNotifIds.has(n.id)));
    saveUsers(
      loadUsers().filter((u) => initialUserIds.has(u.id) && !createdUserEmails.has(u.email.toLowerCase()))
    );
    if (fs.existsSync(backupsDir)) {
      for (const file of fs.readdirSync(backupsDir)) {
        if (!initialBackups.has(file)) {
          try {
            fs.unlinkSync(path.join(backupsDir, file));
          } catch {
            // ignore cleanup errors
          }
        }
      }
    }
  });

  // ------------------------------------------------------------------
  // Unit tests: Crypto, Password Safety, AI Timeouts/Retries/Validation
  // ------------------------------------------------------------------
  it('validates scrypt passwords strictly and rejects malformed hashes safely', () => {
    const hash = hashPassword('StrongPass!2026');
    assert.equal(verifyPassword('StrongPass!2026', hash), true);
    assert.equal(verifyPassword('WrongPass!2026', hash), false);
    assert.equal(verifyPassword('anything', 'malformed-hash'), false);
    assert.equal(verifyPassword('anything', 'zz:nothex'), false);
    assert.equal(verifyPassword('', hash), false);
    assert.equal(timingSafeHexEquals('a'.repeat(64), 'a'.repeat(64)), true);
    assert.equal(timingSafeHexEquals('a'.repeat(64), 'b'.repeat(64)), false);
    assert.equal(timingSafeHexEquals('invalid', 'a'.repeat(64)), false);
    assert.equal(verifyTokenHash('sample-token-value', 'not-a-hash'), false);
    assert.equal(safeSecretEqual('secret123', 'secret123'), true);
    assert.equal(safeSecretEqual('secret123', 'secret124'), false);
  });

  it('enforces AI timeouts, retries transient 503 errors, and aborts non-retryable 400 errors', async () => {
    // 1. Retries transient 503 and succeeds
    let attempts = 0;
    const recovered = await runWithTimeoutAndRetry(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          const err = new Error('temporary outage') as Error & { status?: number };
          err.status = 503;
          throw err;
        }
        return 'ok';
      },
      { timeoutMs: 2000, retries: 2, baseDelayMs: 20 }
    );
    assert.equal(recovered, 'ok');
    assert.equal(attempts, 2);

    // 2. Does not retry non-retryable 400 error
    let badAttempts = 0;
    await assert.rejects(
      () =>
        runWithTimeoutAndRetry(
          async () => {
            badAttempts += 1;
            const err = new Error('bad request') as Error & { status?: number };
            err.status = 400;
            throw err;
          },
          { timeoutMs: 2000, retries: 2, baseDelayMs: 10 }
        ),
      /bad request/
    );
    assert.equal(badAttempts, 1);

    // 3. Times out cleanly when upstream hangs
    await assert.rejects(
      () =>
        runWithTimeoutAndRetry(() => new Promise<string>(() => {}), {
          timeoutMs: 60,
          retries: 0,
        }),
      /timed out/i
    );
  });

  it('parses fenced JSON, rejects malformed/empty AI output, and clamps invalid fields', () => {
    const fenced = '```json\n{"title":"Bakery Site","items":[{"categoryKey":"pages","category":"Pages","value":"Menu page","proposedLabel":"confirmed","sourceQuote":"menu page"}]}\n```';
    const parsed = parseAndValidateExtraction(fenced);
    assert.equal(parsed.title, 'Bakery Site');
    assert.equal(parsed.items.length, 1);
    assert.equal(parsed.items[0].proposedLabel, 'confirmed');

    assert.throws(() => parseAndValidateExtraction(''), /empty response/i);
    assert.throws(() => parseAndValidateExtraction('{not valid json'), /parsed as structured JSON/i);
    assert.throws(() => parseAndValidateExtraction('{"title":"No items"}'), /required brief schema/i);

    const merge = parseAndValidateReplyMerge(
      JSON.stringify({
        summary: 'Added launch date',
        updates: [{ category: 'Deadline', value: 'Jan 10', proposedLabel: 'bogus_label', sourceQuote: 'Jan 10' }],
      })
    );
    assert.equal(merge.updates[0].proposedLabel, 'unclear');

    const scope = parseAndValidateScopeAnalysis(
      JSON.stringify({
        summary: 'Checked request',
        changes: [
          {
            requestedFeature: 'Payment gateway',
            sourceQuote: 'add Stripe',
            proposedClassification: 'totally_invalid_class',
            reason: 'Not in baseline',
            suggestedAction: 'Confirm with client',
          },
        ],
      })
    );
    assert.equal(scope.changes[0].proposedClassification, 'needs_clarification');
  });

  it('validates backup brief shapes and serializes concurrent writes cleanly', async () => {
    assert.equal(isValidBackupBriefShape(null), false);
    assert.equal(isValidBackupBriefShape({ id: '../evil', title: 'Bad', items: [], messages: [], questions: [] }), false);
    assert.equal(isValidBackupBriefShape({ id: 'brief_ok_1', title: 'Valid Brief', items: [], messages: [], questions: [] }), true);

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        withStoreWriteLock(async () => {
          await new Promise((r) => setTimeout(r, 5));
          return idx;
        })
      )
    );
    assert.deepEqual(results, [0, 1, 2, 3, 4]);
  });

  // ------------------------------------------------------------------
  // Integration tests: Headers, CORS, Health, Safe Errors, RBAC, Isolation
  // ------------------------------------------------------------------
  it('returns hardened security headers, no X-Frame-Options, safe /api/health, and JSON 404/400 errors', async () => {
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.storageHealthy, true);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(health.headers.get('x-frame-options'), null); // iframe-compatible
    assert.match(health.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.ok(health.headers.get('x-request-id'));
    assert.ok(!health.raw.includes('GEMINI_API_KEY'));

    // Untrusted cross-origin state-changing request is blocked
    const corsDenied = await req('/api/auth/login', {
      method: 'POST',
      extraHeaders: { Origin: 'https://evil-attacker.example' },
      body: JSON.stringify({ email: 'a@b.com', password: 'password123' }),
    });
    assert.equal(corsDenied.status, 403);

    // Unknown API route returns JSON 404 (not SPA HTML)
    const missing = await req('/api/does-not-exist-phase6');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, 'API endpoint not found.');

    // Malformed JSON returns safe JSON 400 without stack traces
    const badJson = await fetch(`${BASE}/api/briefs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"text": ',
    });
    assert.equal(badJson.status, 400);
    const badJsonText = await badJson.text();
    assert.ok(!badJsonText.includes('node_modules'));
    assert.ok(!badJsonText.includes('at JSON.parse'));
  });

  it('enforces server-assigned RBAC, ignores spoofed role, protects admin APIs, isolates notifications/backups, and revokes sessions on logout', async () => {
    const suffix = crypto.randomBytes(4).toString('hex');
    const emailA = `dev-a-${suffix}@example.com`;
    const emailB = `dev-b-${suffix}@example.com`;
    createdUserEmails.add(emailA);
    createdUserEmails.add(emailB);

    // Register User A attempting to spoof role: 'admin'
    const regA = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Alice Dev',
        email: emailA,
        password: 'AlicePassword!2026',
        role: 'admin',
      }),
    });
    assert.equal(regA.status, 201);
    const tokenA = String(regA.body.token);
    const userA = regA.body.user as { id: string; role: string };
    assert.equal(userA.role, 'developer'); // spoof ignored!

    // Register User B
    const regB = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Bob Dev',
        email: emailB,
        password: 'BobPassword!2026',
      }),
    });
    assert.equal(regB.status, 201);
    const tokenB = String(regB.body.token);
    const userB = regB.body.user as { id: string; role: string };
    assert.equal(userB.role, 'developer');

    // Admin overview strictly blocked for unauthenticated and developer users
    assert.equal((await req('/api/admin/overview')).status, 401);
    assert.equal((await req('/api/admin/overview', { token: tokenA })).status, 403);
    assert.equal((await req('/api/admin/users', { token: tokenA })).status, 403);
    // Demo reset is restricted to authenticated administrators
assert.equal(
  (await req('/api/demo/reset', { method: 'POST' })).status,
  401,
);
assert.equal(
  (await req('/api/demo/reset', { method: 'POST', token: tokenA })).status,
  403,
);

    // User A creates a private brief & an export, User B cannot access or overwrite via backup restore
    const briefA = await req('/api/briefs', {
      method: 'POST',
      token: tokenA,
      body: JSON.stringify({
        text: 'Need a website with a pricing page and contact form by February 20.',
        mode: 'rule-based',
      }),
    });
    assert.equal(briefA.status, 201);
    const briefAId = String((briefA.body.brief as { id: string }).id);
    createdBriefIds.add(briefAId);

    // Verify User B cannot read User A's brief
    assert.equal((await req(`/api/briefs/${briefAId}`, { token: tokenB })).status, 403);

    // Verify User B cannot overwrite User A's brief via backup restore
    const spoofRestore = await req('/api/backup/restore', {
      method: 'POST',
      token: tokenB,
      body: JSON.stringify({
        briefs: [
          {
            id: briefAId,
            title: 'Hacked Title',
            items: [],
            messages: [],
            questions: [],
            versions: [],
            ruleTrace: [],
          },
          {
            id: '../bad-id',
            title: 'Bad Shape',
            items: [],
            messages: [],
            questions: [],
          },
        ],
      }),
    });
    assert.equal(spoofRestore.status, 200);
    assert.equal(spoofRestore.body.restoredCount, 0);
    assert.equal(spoofRestore.body.skippedUnauthorized, 1);
    assert.equal(spoofRestore.body.skippedInvalid, 1);

    const checkA = await req(`/api/briefs/${briefAId}`, { token: tokenA });
    assert.equal(checkA.status, 200);
    assert.notEqual((checkA.body.brief as { title: string }).title, 'Hacked Title');

    // Pagination works accurately on /api/briefs and /api/audit
    const pagedBriefs = await req('/api/briefs?page=1&limit=1', { token: tokenA });
    assert.equal(pagedBriefs.status, 200);
    assert.equal((pagedBriefs.body.briefs as unknown[]).length, 1);
    assert.ok((pagedBriefs.body.pagination as { total: number }).total >= 1);

    const pagedAudit = await req(`/api/briefs/${briefAId}/audit?page=1&limit=1`, { token: tokenA });
    assert.equal(pagedAudit.status, 200);
    assert.ok((pagedAudit.body.pagination as { limit: number }).limit === 1);

    // Generate an export then permanently delete the brief and verify cleanup
    const genExp = await req(`/api/briefs/${briefAId}/exports/generate`, {
      method: 'POST',
      token: tokenA,
      body: JSON.stringify({ documentType: 'requirements_only', format: 'markdown' }),
    });
    assert.equal(genExp.status, 201);
    const delPerm = await req(`/api/briefs/${briefAId}?permanent=true`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.equal(delPerm.status, 200);
    assert.equal(delPerm.body.permanent, true);
    createdBriefIds.delete(briefAId);

    // First-run admin claim (succeeds only when no admin exists yet and ADMIN_PASSCODE unset)
    const claimA = await req('/api/auth/claim-admin', {
      method: 'POST',
      token: tokenA,
      body: JSON.stringify({}),
    });
    if (claimA.status === 200) {
      assert.equal((claimA.body.user as { role: string }).role, 'admin');
      // Second user is blocked from claiming admin once an admin exists
      const claimB = await req('/api/auth/claim-admin', {
        method: 'POST',
        token: tokenB,
        body: JSON.stringify({}),
      });
      assert.equal(claimB.status, 403);

      // Admin overview & user list return safe metadata with zero password hashes
      const overview = await req('/api/admin/overview', { token: tokenA });
      assert.equal(overview.status, 200);
      assert.equal((overview.body.overview as { storage: { healthy: boolean } }).storage.healthy, true);

      const adminUsers = await req('/api/admin/users', { token: tokenA });
      assert.equal(adminUsers.status, 200);
      assert.ok(!adminUsers.raw.includes('passwordHash'));

      // Demoting the last remaining admin is rejected
      const demoteSelf = await req(`/api/admin/users/${userA.id}/role`, {
        method: 'PATCH',
        token: tokenA,
        body: JSON.stringify({ role: 'developer' }),
      });
      assert.equal(demoteSelf.status, 400);
    }

    // Logout revokes session immediately
    const logoutRes = await req('/api/auth/logout', { method: 'POST', token: tokenA });
    assert.equal(logoutRes.status, 200);
    const meAfterLogout = await req('/api/auth/me', { token: tokenA });
    assert.equal(meAfterLogout.body.user, null);
  });
});
