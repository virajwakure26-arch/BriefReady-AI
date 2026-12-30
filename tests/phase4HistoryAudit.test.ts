import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  appendAuditEvent,
  compareBriefVersions,
  computeBriefContentHash,
  maybeCreateAutoVersion,
  restoreBriefToVersion,
} from '../server/history.js';
import { buildVerifiedBrief } from '../server/verifier.js';

const BASE_URL = 'http://127.0.0.1:3000';
const BRIEFS_FILE = path.resolve(process.cwd(), 'data', 'briefs.json');
const USERS_FILE = path.resolve(process.cwd(), 'data', 'users.json');
const NOTIFS_FILE = path.resolve(process.cwd(), 'data', 'notifications.json');

const createdBriefIds: string[] = [];
const createdUserIds: string[] = [];

async function jsonRequest(endpoint: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

describe('Phase 4: Automatic Versioning, Side-by-Side Comparison, Restore & Immutable Audit Timeline', () => {
  let devToken = '';
  let briefId = '';
  let addedItemId = '';
  let firstItemId = '';
  let reviewToken = '';

  before(async () => {
    const email = `phase4_test_${Date.now()}@briefready.test`;
    const reg = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Phase4 Tester',
        email,
        password: 'TestPassword123!',
      }),
    });
    assert.equal(reg.status, 201);
    devToken = reg.body.token;
    createdUserIds.push(reg.body.user.id);
  });

  after(() => {
    // Remove synthetic test briefs, users, and notifications so local storage remains spotless
    if (fs.existsSync(BRIEFS_FILE)) {
      const briefs = JSON.parse(fs.readFileSync(BRIEFS_FILE, 'utf8'));
      const filtered = briefs.filter((b: { id: string }) => !createdBriefIds.includes(b.id));
      fs.writeFileSync(BRIEFS_FILE, JSON.stringify(filtered, null, 2), 'utf8');
    }
    if (fs.existsSync(USERS_FILE)) {
      const users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
      const filtered = users.filter((u: { id: string }) => !createdUserIds.includes(u.id));
      fs.writeFileSync(USERS_FILE, JSON.stringify(filtered, null, 2), 'utf8');
    }
    if (fs.existsSync(NOTIFS_FILE)) {
      const notifs = JSON.parse(fs.readFileSync(NOTIFS_FILE, 'utf8'));
      const filtered = notifs.filter((n: { briefId: string }) => !createdBriefIds.includes(n.briefId));
      fs.writeFileSync(NOTIFS_FILE, JSON.stringify(filtered, null, 2), 'utf8');
    }
  });

  it('Unit: maybeCreateAutoVersion deduplicates unchanged hashes and restore creates non-destructive version', () => {
    const msg = {
      id: 'msg_unit_p4',
      role: 'initial' as const,
      text: 'I need a five-page bakery website with a menu page and contact page. Must go live by May 20.',
      createdAt: '2026-01-01T10:00:00.000Z',
      label: 'Initial client message',
    };
    const b1 = buildVerifiedBrief(
      {
        title: 'Unit Bakery Brief',
        items: [
          {
            categoryKey: 'project_scope',
            category: 'Project scope',
            value: 'Five-page bakery website',
            proposedLabel: 'confirmed',
            sourceQuote: 'five-page bakery website',
          },
          {
            categoryKey: 'deadline',
            category: 'Deadline',
            value: 'Go live by May 20',
            proposedLabel: 'confirmed',
            sourceQuote: 'Must go live by May 20',
          },
        ],
      },
      msg,
      'unit-test',
      'rule-based-fallback'
    );

    assert.equal(b1.versions.length, 1);
    assert.ok(b1.versions[0].versionId);
    assert.ok(b1.versions[0].itemsSnapshot && b1.versions[0].itemsSnapshot.length >= 2);
    assert.equal(computeBriefContentHash(b1), b1.versions[0].contentHash);

    // Unchanged state should NOT create duplicate version
    const dup = maybeCreateAutoVersion(b1, {
      trigger: 'edit',
      actor: 'Tester',
      actorRole: 'developer',
      summary: 'No changes made.',
    });
    assert.equal(dup.versionCreated, false);
    assert.equal(dup.brief.versions.length, 1);

    // Modify item description -> should create v2
    const modified = {
      ...b1,
      items: b1.items.map((it) =>
        it.categoryKey === 'project_scope'
          ? { ...it, value: 'Six-page bakery website with gallery' }
          : it
      ),
    };
    const v2Res = maybeCreateAutoVersion(modified, {
      trigger: 'auto_item_change',
      actor: 'Tester',
      actorRole: 'developer',
      summary: 'Updated project scope description.',
    });
    assert.equal(v2Res.versionCreated, true);
    assert.equal(v2Res.brief.versions.length, 2);
    assert.equal(v2Res.brief.versions[1].previousVersionNumber, 1);

    // Side-by-side comparison should classify modified requirement
    const cmp = compareBriefVersions(v2Res.brief, 1, 2);
    assert.equal(cmp.summaryCounts.modified, 1);
    assert.equal(cmp.modified[0].valueChanged, true);

    // Safe restore v1 -> creates v3, never deletes v2
    const restored = restoreBriefToVersion({
      brief: v2Res.brief,
      targetVersionNumber: 1,
      actorName: 'Tester',
      actorRole: 'developer',
    });
    assert.equal(restored.restoredVersion.versionNumber, 3);
    assert.equal(restored.restoredVersion.restoredFromVersionNumber, 1);
    assert.equal(restored.brief.versions.length, 3);
    assert.equal(
      restored.brief.items.find((i) => i.categoryKey === 'project_scope')?.value,
      'Five-page bakery website'
    );

    // Audit append assigns server-side actorRole & immutable flag
    const eventsAfter = appendAuditEvent(restored.brief, {
      eventType: 'document_exported',
      stage: 'document_exported',
      title: 'Exported brief as PDF',
      source: 'Export',
      actor: 'Tester',
      actorRole: 'developer',
    });
    const lastEv = eventsAfter[eventsAfter.length - 1];
    assert.equal(lastEv.immutable, true);
    assert.equal(lastEv.actorRole, 'developer');
    assert.equal(lastEv.eventType, 'document_exported');
  });

  it('1. Creating brief initializes v1 snapshot & initial audit trail', async () => {
    const res = await jsonRequest('/api/briefs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        text: 'We need a five-page bakery website with a menu page and contact page. Launch by June 15. Budget is $4000.',
        mode: 'rule-based',
      }),
    });
    assert.equal(res.status, 201);
    briefId = res.body.brief.id;
    createdBriefIds.push(briefId);
    firstItemId = res.body.brief.items[0].id;

    assert.equal(res.body.brief.versions.length, 1);
    assert.ok(res.body.brief.versions[0].versionId);
    assert.ok(res.body.brief.scopeEvents.length >= 3);
    assert.ok(res.body.brief.scopeEvents.some((e: { eventType: string }) => e.eventType === 'project_created'));
  });

  it('2. Adding, modifying, and removing requirements auto-creates versions; duplicate manual snapshot is prevented', async () => {
    // Add requirement (without matching quote -> must stay unclear)
    const addRes = await jsonRequest(`/api/briefs/${briefId}/items`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        category: 'SEO Setup',
        value: 'Local Google Business metadata and sitemap',
      }),
    });
    assert.equal(addRes.status, 201);
    assert.equal(addRes.body.versionCreated, true);
    assert.equal(addRes.body.item.label, 'unclear');
    addedItemId = addRes.body.item.id;
    assert.equal(addRes.body.brief.versions.length, 2);

    // Duplicate manual version snapshot right after -> HTTP 200 duplicatePrevented: true
    const dupRes = await jsonRequest(`/api/briefs/${briefId}/versions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ summary: 'Should be deduplicated' }),
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.body.duplicatePrevented, true);
    assert.equal(dupRes.body.brief.versions.length, 2);

    // Modify first requirement description -> creates v3
    const patchRes = await jsonRequest(`/api/briefs/${briefId}/items/${firstItemId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        value: 'Five-page artisan bakery website with gallery',
        label: 'unclear',
        actorRole: 'client', // Attempted spoof must be ignored server-side
      }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.brief.versions.length, 3);

    // Remove added requirement -> creates v4
    const delRes = await jsonRequest(`/api/briefs/${briefId}/items/${addedItemId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.brief.versions.length, 4);
  });

  it('3. Side-by-side comparison endpoint returns structured Added, Removed, Modified, Unchanged counts', async () => {
    const cmp1to2 = await jsonRequest(`/api/briefs/${briefId}/versions/compare?vA=1&vB=2`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(cmp1to2.status, 200);
    assert.equal(cmp1to2.body.comparison.summaryCounts.added, 1);
    assert.equal(cmp1to2.body.comparison.added[0].category, 'SEO Setup');

    const cmp2to4 = await jsonRequest(`/api/briefs/${briefId}/versions/compare?vA=2&vB=4`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(cmp2to4.status, 200);
    assert.equal(cmp2to4.body.comparison.summaryCounts.removed, 1);
    assert.equal(cmp2to4.body.comparison.summaryCounts.modified >= 1, true);
  });

  it('4. Client approval locks baseline v4; restoring v1 creates v5, keeps v1-v4 & baseline intact, and flags re-approval', async () => {
    // Issue review link & approve baseline v4 via client portal
    const linkRes = await jsonRequest(`/api/briefs/${briefId}/review-links`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ clientName: 'Bakery Owner', expiresInDays: 7 }),
    });
    assert.equal(linkRes.status, 201);
    reviewToken = linkRes.body.reviewToken;

    const aprRes = await jsonRequest(`/api/portal/${reviewToken}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Bakery Owner',
        note: 'Locked v4',
        confirmedExplicitly: true,
      }),
    });
    assert.equal(aprRes.status, 201);

    // Restore without confirmation must fail (400)
    const unconfirmed = await jsonRequest(`/api/briefs/${briefId}/versions/1/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ confirmed: false }),
    });
    assert.equal(unconfirmed.status, 400);

    // Confirmed restore of v1 creates v5
    const restoreRes = await jsonRequest(`/api/briefs/${briefId}/versions/1/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ confirmed: true }),
    });
    assert.equal(restoreRes.status, 201);
    assert.equal(restoreRes.body.restoredVersion.versionNumber, 5);
    assert.equal(restoreRes.body.requiresClientReapproval, true);
    assert.equal(restoreRes.body.brief.versions.length, 5);
    assert.equal(restoreRes.body.brief.approvedHistory.length, 1);
    assert.equal(restoreRes.body.brief.approvedVersionNumber, 4);
    assert.equal(restoreRes.body.brief.approvalStatus, 'ready_for_review');
  });

  it('5. Export audit tracking, append-only HTTP 405 enforcement, server actor enforcement & multi-filter audit search', async () => {
    const expRes = await jsonRequest(`/api/briefs/${briefId}/exports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ format: 'pdf' }),
    });
    assert.equal(expRes.status, 201);

    // Audit immutability guard rejects PUT, PATCH, DELETE with 405
    const putGuard = await jsonRequest(`/api/briefs/${briefId}/audit`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ title: 'Tamper attempt' }),
    });
    assert.equal(putGuard.status, 405);

    const delGuard = await jsonRequest(`/api/briefs/${briefId}/audit/aud_fake`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(delGuard.status, 405);

    // Fetch filtered project audit & verify Activity Summary + server-enforced actorRoles
    const auditRes = await jsonRequest(`/api/briefs/${briefId}/audit`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.activitySummary.totalProjectEvents >= 8);
    assert.equal(auditRes.body.activitySummary.totalBriefVersions, 5);
    assert.equal(auditRes.body.activitySummary.currentApprovedBaselineVersion, 4);
    assert.ok(auditRes.body.activitySummary.totalClientInteractions >= 1);

    // Filter by eventType=version_restored
    const restoredOnly = await jsonRequest(`/api/briefs/${briefId}/audit?eventType=version_restored`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(restoredOnly.status, 200);
    assert.equal(restoredOnly.body.filteredCount, 1);
    assert.equal(restoredOnly.body.events[0].actorRole, 'developer');

    // Cross-project /api/audit search
    const crossRes = await jsonRequest(`/api/audit?projectId=${encodeURIComponent(briefId)}&eventType=document_exported`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(crossRes.status, 200);
    assert.equal(crossRes.body.totalEvents, 1);
    assert.equal(crossRes.body.events[0].projectId, briefId);
  });
});
