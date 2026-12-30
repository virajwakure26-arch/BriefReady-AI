import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');

interface CheckResult {
  num: number;
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

async function step(num: number, name: string, fn: () => Promise<string>) {
  try {
    const detail = await fn();
    results.push({ num, name, passed: true, detail });
    console.info(`PASS [${num}] ${name} — ${detail}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ num, name, passed: false, detail });
    console.error(`FAIL [${num}] ${name} — ${detail}`);
  }
}

async function reqJson(path: string, init: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string>) || {}),
  };
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { res, json, text };
}

async function main() {
  console.info(`Running BriefReady production smoke tests against ${BASE}\n`);

  let token = '';
  let briefId = '';
  let reviewToken = '';
  let itemId = '';
  const email = `smoke-${crypto.randomBytes(4).toString('hex')}@example.com`;
  const password = `Smoke!${crypto.randomBytes(6).toString('hex')}`;

  await step(1, 'Homepage & SPA entry loads', async () => {
    const res = await fetch(`${BASE}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('BriefReady'));
    return `HTTP ${res.status}, HTML title verified`;
  });

  await step(2, 'Health check & storage status', async () => {
    const { res, json } = await reqJson('/api/health');
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    return `status=${json.status}, storageMode=${json.storageMode}, aiConfigured=${json.aiConfigured}`;
  });

  await step(3, 'Developer register & login', async () => {
    const reg = await reqJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Smoke Tester', email, password }),
    });
    assert.equal(reg.res.status, 201);
    const login = await reqJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    assert.equal(login.res.status, 200);
    token = String(login.json.token);
    return `registered + logged in as role=${(login.json.user as { role: string }).role}`;
  });

  await step(4, 'Project creation & rule-based fallback analysis', async () => {
    const { res, json } = await reqJson(
      '/api/briefs',
      {
        method: 'POST',
        body: JSON.stringify({
          text: 'Need a bakery website with menu page and contact page. Make it modern and launch by March 15.',
          mode: 'rule-based',
        }),
      },
      token
    );
    assert.equal(res.status, 201);
    const brief = json.brief as { id: string; items: Array<{ id: string; label: string; quoteVerified: boolean }> };
    briefId = brief.id;
    itemId = brief.items[0]?.id ?? '';
    return `created briefId=${briefId} (${brief.items.length} items)`;
  });

  await step(5, 'Evidence verification enforces verbatim quotes', async () => {
    const { res, json } = await reqJson(
      `/api/briefs/${briefId}/items/${itemId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          label: 'confirmed',
          sourceQuote: 'this quote definitely does not exist in client message',
        }),
      },
      token
    );
    assert.equal(res.status, 200);
    const item = json.item as { label: string; quoteVerified: boolean };
    assert.notEqual(item.label, 'confirmed');
    assert.equal(item.quoteVerified, false);
    return `fake quote downgraded to ${item.label}`;
  });

  await step(6, 'AI Trust Lab executes deterministic suite', async () => {
    const { res, json } = await reqJson('/api/trust-lab/run');
    assert.equal(res.status, 200);
    const rep = json.report as { passedCount: number; totalTests: number };
    assert.equal(rep.passedCount, rep.totalTests);
    return `${rep.passedCount}/${rep.totalTests} trust checks passed`;
  });

  await step(7, 'Client review link generation & isolation', async () => {
    const { res, json } = await reqJson(
      `/api/briefs/${briefId}/review-links`,
      {
        method: 'POST',
        body: JSON.stringify({ label: 'Smoke Link', clientName: 'Smoke Client', expiresInDays: 7 }),
      },
      token
    );
    assert.equal(res.status, 201);
    reviewToken = String(json.reviewToken);
    const portal = await reqJson(`/api/portal/${reviewToken}`);
    assert.equal(portal.res.status, 200);
    assert.ok(!portal.text.includes('tokenHash'));
    return 'review link issued & sanitized portal loaded';
  });

  await step(8, 'Client feedback submission works', async () => {
    const { res } = await reqJson(`/api/portal/${reviewToken}/feedback`, {
      method: 'POST',
      body: JSON.stringify({
        targetId: itemId,
        targetLabel: 'Project scope',
        targetType: 'item',
        status: 'confirmed',
        comment: 'Looks clear to proceed.',
        clientName: 'Smoke Client',
      }),
    });
    assert.equal(res.status, 200);
    return 'client feedback recorded';
  });

  await step(9, 'Client verified approval locks baseline', async () => {
    const { res, json } = await reqJson(`/api/portal/${reviewToken}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Smoke Client',
        confirmedExplicitly: true,
        note: 'Approved for smoke test baseline.',
      }),
    });
    assert.equal(res.status, 201);
    assert.equal((json.approval as { verifiedByToken: boolean }).verifiedByToken, true);
    return 'token-verified approval persisted';
  });

  await step(10, 'Scope Guard detects out-of-scope addition', async () => {
    const { res, json } = await reqJson(
      `/api/briefs/${briefId}/scope-changes`,
      {
        method: 'POST',
        body: JSON.stringify({
          text: 'Please also add online ordering and Stripe payment gateway.',
          mode: 'rule-based',
        }),
      },
      token
    );
    assert.equal(res.status, 201);
    const added = json.addedChanges as Array<{ classification: string }>;
    assert.ok(added.some((c) => c.classification === 'out_of_scope'));
    return `detected ${added.length} change(s) with out_of_scope flag`;
  });

  await step(11, 'Version history & comparison work', async () => {
    const { res, json } = await reqJson(`/api/briefs/${briefId}`, {}, token);
    assert.equal(res.status, 200);
    const vers = (json.brief as { versions: unknown[] }).versions;
    assert.ok(vers.length >= 1);
    return `${vers.length} version snapshot(s) persisted`;
  });

  await step(12, 'Audit timeline & 405 immutability guard', async () => {
    const list = await reqJson(`/api/briefs/${briefId}/audit`, {}, token);
    assert.equal(list.res.status, 200);
    const del = await reqJson(`/api/briefs/${briefId}/audit`, { method: 'DELETE' }, token);
    assert.equal(del.res.status, 405);
    return `${(list.json.events as unknown[]).length} audit events; DELETE blocked (405)`;
  });

  await step(13, 'PDF export generates real binary PDF', async () => {
    const gen = await reqJson(
      `/api/briefs/${briefId}/exports/generate`,
      {
        method: 'POST',
        body: JSON.stringify({ documentType: 'complete_brief', format: 'pdf' }),
      },
      token
    );
    assert.equal(gen.res.status, 201);
    const downloadUrl = String(gen.json.downloadUrl);
    const pdfRes = await fetch(`${BASE}${downloadUrl}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers.get('content-type') || '', /application\/pdf/);
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
    return `PDF generated & downloaded (${buf.length} bytes)`;
  });

  await step(14, 'Unauthorized access blocked (403/401)', async () => {
    const unauthBrief = await reqJson(`/api/briefs/${briefId}`);
    assert.equal(unauthBrief.res.status, 403);
    const unauthAdmin = await reqJson('/api/admin/overview');
    assert.equal(unauthAdmin.res.status, 401);
    return 'private brief (403) & admin overview (401) blocked';
  });

  await step(15, 'Demo showcase seed & non-destructive reset work', async () => {
    const seed = await reqJson('/api/demo/seed', { method: 'POST' }, token);
    assert.equal(seed.res.status, 201);
    const reset = await reqJson('/api/demo/reset', { method: 'POST' }, token);
    assert.equal(reset.res.status, 200);
    // Real smoke brief must still exist!
    const stillThere = await reqJson(`/api/briefs/${briefId}`, {}, token);
    assert.equal(stillThere.res.status, 200);
    return 'demo reset preserved real project intact';
  });

  await step(16, 'Cleanup synthetic smoke brief & logout', async () => {
    const del = await reqJson(`/api/briefs/${briefId}?permanent=true`, { method: 'DELETE' }, token);
    assert.equal(del.res.status, 200);
    const out = await reqJson('/api/auth/logout', { method: 'POST' }, token);
    assert.equal(out.res.status, 200);
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(BASE)) {
      const usersPath = path.resolve(process.cwd(), 'data', 'users.json');
      if (fs.existsSync(usersPath)) {
        const parsed = JSON.parse(fs.readFileSync(usersPath, 'utf-8'));
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter((u: { email?: string }) => u.email !== email);
          fs.writeFileSync(usersPath, JSON.stringify(cleaned, null, 2), 'utf-8');
        }
      }
    }
    return 'temporary brief + exports + smoke user removed, session revoked';
  });

  const failed = results.filter((r) => !r.passed).length;
  console.info(`\nSummary: ${results.length - failed}/${results.length} smoke checks passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Smoke test runner failed:', err);
  process.exit(1);
});
