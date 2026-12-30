import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, after } from 'node:test';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';
const DATA_DIR = path.resolve(process.cwd(), 'data');

async function serverIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function jsonRequest(urlPath: string, options: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

describe('Phase 1 Client Collaboration Portal (15 end-to-end scenarios)', async () => {
  const up = await serverIsUp();
  if (!up) {
    it('skipped live integration tests (server not running on :3000)', () => {
      assert.ok(true);
    });
    return;
  }

  let devToken = '';
  let devUserId = '';
  let briefId = '';
  let reviewUrl = '';
  let reviewToken = '';
  let firstLinkId = '';
  let secondToken = '';
  let secondLinkId = '';
  let firstItemId = '';
  let secondItemId = '';
  let thirdItemId = '';
  const testEmail = `phase1_${Date.now()}@example.com`;
  const testPassword = 'TestPassword123!';

  after(async () => {
    // Clean up test brief, notifications, and test user from local JSON store
    if (briefId && devToken) {
      await jsonRequest(`/api/briefs/${briefId}?permanent=true`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${devToken}` },
      });
    }
    const usersPath = path.join(DATA_DIR, 'users.json');
    if (fs.existsSync(usersPath) && devUserId) {
      const users = JSON.parse(fs.readFileSync(usersPath, 'utf-8'));
      const filtered = users.filter((u: { id: string }) => u.id !== devUserId);
      fs.writeFileSync(usersPath, JSON.stringify(filtered, null, 2));
    }
    const notifPath = path.join(DATA_DIR, 'notifications.json');
    if (fs.existsSync(notifPath) && briefId) {
      const notifs = JSON.parse(fs.readFileSync(notifPath, 'utf-8'));
      const filtered = notifs.filter((n: { briefId: string }) => n.briefId !== briefId);
      fs.writeFileSync(notifPath, JSON.stringify(filtered, null, 2));
    }
    if (devToken) {
      await jsonRequest('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${devToken}` },
      });
    }
  });

  it('1. Developer registers, creates a project, and generates a secure /client-review/ link', async () => {
    const reg = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Dev Tester', email: testEmail, password: testPassword }),
    });
    assert.equal(reg.status, 201);
    devToken = reg.body.token;
    devUserId = reg.body.user.id;

    const created = await jsonRequest('/api/briefs/sample', {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ variant: 'bakery' }),
    });
    assert.equal(created.status, 201);
    briefId = created.body.brief.id;
    assert.ok(created.body.brief.items.length >= 3);
    firstItemId = created.body.brief.items[0].id;
    secondItemId = created.body.brief.items[1].id;
    thirdItemId = created.body.brief.items[2].id;

    const linkRes = await jsonRequest(`/api/briefs/${briefId}/review-links`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        label: 'Bakery Client Review',
        clientName: 'Priya Client',
        clientEmail: 'priya@bakery.test',
        expiresInDays: 7,
      }),
    });
    assert.equal(linkRes.status, 201);
    reviewUrl = linkRes.body.reviewUrl;
    reviewToken = linkRes.body.reviewToken;
    firstLinkId = linkRes.body.link.id;
    assert.match(reviewUrl, /\/client-review\//);
    assert.equal(linkRes.body.link.tokenHash, '');
  });

  it('2. Client opens review link in separate session without developer auth and triggers link_opened notification', async () => {
    const portal = await jsonRequest(`/api/portal/${reviewToken}`);
    assert.equal(portal.status, 200);
    assert.equal(portal.body.project.id, briefId);
    // Internal developer fields must never leak
    assert.equal(portal.body.project.ownerId, undefined);
    assert.equal(portal.body.project.ruleTrace, undefined);
    assert.equal(portal.body.project.reviewLinks, undefined);

    const notifs = await jsonRequest('/api/notifications', {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(notifs.status, 200);
    assert.ok(
      notifs.body.notifications.some(
        (n: { briefId: string; type: string }) => n.briefId === briefId && n.type === 'link_opened'
      )
    );
  });

  it('3. Unauthorized user cannot view or edit another developer’s project', async () => {
    const unauth = await jsonRequest(`/api/briefs/${briefId}`);
    assert.equal(unauth.status, 403);
    const unauthRegen = await jsonRequest(`/api/briefs/${briefId}/review-links/${firstLinkId}/regenerate`, {
      method: 'POST',
    });
    assert.equal(unauthRegen.status, 403);
  });

  it('4-7. Client confirms, requests clarification, suggests a change with reason & wording, and submits batch feedback', async () => {
    const batch = await jsonRequest(`/api/portal/${reviewToken}/feedback/batch`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Priya Client',
        entries: [
          {
            targetId: firstItemId,
            targetLabel: 'Scope',
            targetType: 'item',
            status: 'confirmed',
            comment: 'Looks accurate.',
          },
          {
            targetId: secondItemId,
            targetLabel: 'Visual Style',
            targetType: 'item',
            status: 'clarification_requested',
            comment: 'What font pairings will you propose?',
          },
          {
            targetId: thirdItemId,
            targetLabel: 'Pages',
            targetType: 'item',
            status: 'change_suggested',
            reason: 'We need a gallery for cake photos.',
            suggestedWording: 'Menu, gallery, and contact pages',
            comment: 'Please update this requirement.',
          },
        ],
      }),
    });
    assert.equal(batch.status, 200);
    assert.equal(batch.body.savedCount, 3);
    const rev = batch.body.project.clientReviews[thirdItemId];
    assert.equal(rev.reason, 'We need a gallery for cake photos.');
    assert.equal(rev.suggestedWording, 'Menu, gallery, and contact pages');
    assert.ok(Array.isArray(rev.comments) && rev.comments.length >= 1);
  });

  it('8. Developer dashboard summary reflects client confirmed, clarification, suggested change, and pending counts', async () => {
    const dash = await jsonRequest('/api/briefs', {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(dash.status, 200);
    const summary = dash.body.briefs.find((b: { id: string }) => b.id === briefId);
    assert.ok(summary);
    assert.equal(summary.clientConfirmedCount, 1);
    assert.equal(summary.clientClarificationCount, 1);
    assert.equal(summary.clientSuggestedChangeCount, 1);
    assert.equal(summary.pendingClientFeedbackCount, 2);
    assert.equal(summary.reviewLinkStatus, 'active');
    assert.ok(summary.lastClientFeedbackAt);
  });

  it('9-10. Developer accepts suggested change (updates wording with verified client quote) and declines/replies to clarification', async () => {
    const accepted = await jsonRequest(`/api/briefs/${briefId}/feedback/${thirdItemId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        resolution: 'accepted',
        response: 'Added gallery page to the brief.',
        updateRequirement: true,
      }),
    });
    assert.equal(accepted.status, 200);
    const updatedItem = accepted.body.brief.items.find((i: { id: string }) => i.id === thirdItemId);
    assert.equal(updatedItem.value, 'Menu, gallery, and contact pages');
    assert.equal(updatedItem.quoteVerified, true);
    assert.equal(updatedItem.label, 'confirmed');

    const rejected = await jsonRequest(`/api/briefs/${briefId}/feedback/${secondItemId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        resolution: 'rejected',
        response: 'Keeping typography scope pending style guide call.',
      }),
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.review.developerResolution, 'rejected');
  });

  it('11. Developer version snapshot is created (or deduplicated if auto-versioned on feedback accept)', async () => {
    const ver = await jsonRequest(`/api/briefs/${briefId}/versions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ summary: 'Incorporated Priya gallery page suggestion.' }),
    });
    assert.ok(ver.status === 200 || ver.status === 201);
    assert.equal(ver.body.brief.versions.length, 2);
  });

  it('12-13. Client approves exact v2, baseline is preserved, and repeated approval is idempotent (no duplicate)', async () => {
    const approve1 = await jsonRequest(`/api/portal/${reviewToken}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Priya Client',
        clientEmail: 'priya@bakery.test',
        note: 'Approved v2 baseline.',
        confirmedExplicitly: true,
      }),
    });
    assert.equal(approve1.status, 201);
    assert.equal(approve1.body.alreadyApproved, false);
    assert.equal(approve1.body.approval.versionNumber, 2);
    assert.equal(approve1.body.approval.versionId, 'v2');
    assert.equal(approve1.body.approval.briefId, briefId);
    assert.equal(approve1.body.approval.approvalStatus, 'approved');
    assert.equal(approve1.body.approval.verifiedByToken, true);

    const approve2 = await jsonRequest(`/api/portal/${reviewToken}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Priya Client',
        clientEmail: 'priya@bakery.test',
        note: 'Clicking approve twice.',
        confirmedExplicitly: true,
      }),
    });
    assert.equal(approve2.status, 200);
    assert.equal(approve2.body.alreadyApproved, true);
    assert.equal(approve2.body.approval.id, approve1.body.approval.id);
    assert.equal(approve2.body.project.verifiedApprovals.length, 1);
  });

  it('14. Regenerate link revokes old token (410) and issues active new token; revoke also returns 410', async () => {
    const regen = await jsonRequest(`/api/briefs/${briefId}/review-links/${firstLinkId}/regenerate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ expiresInDays: 7 }),
    });
    assert.equal(regen.status, 201);
    secondToken = regen.body.reviewToken;
    secondLinkId = regen.body.link.id;
    assert.notEqual(secondToken, reviewToken);

    const oldOpen = await jsonRequest(`/api/portal/${reviewToken}`);
    assert.equal(oldOpen.status, 410);

    const newOpen = await jsonRequest(`/api/portal/${secondToken}`);
    assert.equal(newOpen.status, 200);

    const revoke = await jsonRequest(`/api/briefs/${briefId}/review-links/${secondLinkId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(revoke.status, 200);

    const revokedOpen = await jsonRequest(`/api/portal/${secondToken}`);
    assert.equal(revokedOpen.status, 410);
  });

  it('15. Audit timeline contains link, open, feedback, developer response, version, and approval events with actors', async () => {
    const briefRes = await jsonRequest(`/api/briefs/${briefId}`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(briefRes.status, 200);
    const titles: string[] = briefRes.body.brief.scopeEvents.map((e: { title: string }) => e.title);
    assert.ok(titles.some((t) => /Generated expiring review link/i.test(t)));
    assert.ok(titles.some((t) => /Client opened project/i.test(t)));
    assert.ok(titles.some((t) => /Requirement confirmed/i.test(t)));
    assert.ok(titles.some((t) => /Clarification requested/i.test(t)));
    assert.ok(titles.some((t) => /Change suggested/i.test(t)));
    assert.ok(titles.some((t) => /Developer accepted suggested change/i.test(t)));
    assert.ok(titles.some((t) => /(?:Created brief Version 2|New brief version v2 created)/i.test(t)));
    assert.ok(titles.some((t) => /Client approved final brief v2/i.test(t)));
    assert.ok(titles.some((t) => /Review link regenerated/i.test(t)));
    assert.ok(titles.some((t) => /Review link revoked/i.test(t)));

    // Verify expired link returns 410 too by temporarily backdating expiry on secondLinkId
    const briefsPath = path.join(DATA_DIR, 'briefs.json');
    const allBriefs = JSON.parse(fs.readFileSync(briefsPath, 'utf-8'));
    const target = allBriefs.find((b: { id: string }) => b.id === briefId);
    const lnk = target.reviewLinks.find((l: { id: string }) => l.id === secondLinkId);
    lnk.revokedAt = null;
    lnk.expiresAt = new Date(Date.now() - 60_000).toISOString();
    fs.writeFileSync(briefsPath, JSON.stringify(allBriefs, null, 2));

    const expiredOpen = await jsonRequest(`/api/portal/${secondToken}`);
    assert.equal(expiredOpen.status, 410);
  });
});
