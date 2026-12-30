import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, after } from 'node:test';
import {
  analyzeScopeChangeRuleBased,
  createApprovedBakeryDemoBrief,
  verifyAndClassifyChanges,
} from '../server/scopeGuard.js';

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

describe('Phase 3 Scope Change Intelligence — Deterministic Unit Checks', () => {
  it('1. Approved baseline leaves timeline and budget null unless explicitly confirmed', () => {
    const demo = createApprovedBakeryDemoBrief();
    assert.ok(demo.approvedHistory && demo.approvedHistory.length === 1);
    const baseline = demo.approvedHistory![0];
    assert.equal(baseline.immutable, true);
    assert.equal(baseline.versionNumber, 1);
    assert.equal(baseline.versionId, 'v1');
    assert.equal(baseline.timeline, null);
    assert.equal(baseline.budget, null);
  });

  it('2. Classifies in-scope, out-of-scope, unclear, and conflicting items with 9-point impact and zero invented estimates', () => {
    const demo = createApprovedBakeryDemoBrief();
    const outPayload = analyzeScopeChangeRuleBased(
      demo,
      'Can we also add online ordering, payment integration, customer accounts, and keep the menu page updated?'
    );
    const outVerified = verifyAndClassifyChanges(demo, 'msg_test_1', 'Can we also add online ordering, payment integration, customer accounts, and keep the menu page updated?', outPayload);
    const byFeature = new Map(outVerified.requests.map((r) => [r.requestedFeature, r]));

    assert.equal(byFeature.get('Online ordering')?.classification, 'out_of_scope');
    assert.equal(byFeature.get('Payment integration')?.classification, 'out_of_scope');
    assert.equal(byFeature.get('Customer accounts')?.classification, 'out_of_scope');
    assert.equal(byFeature.get('Menu page')?.classification, 'in_scope');

    const ordering = byFeature.get('Online ordering')!;
    assert.equal(ordering.impact.developmentEffort, null);
    assert.equal(ordering.impact.estimatedHours, null);
    assert.equal(ordering.impact.estimatedCost, null);
    assert.equal(ordering.impact.timelineAdjustment, null);
    assert.equal(ordering.impact.estimateApprovedByDeveloper, false);
    assert.ok((ordering.impact.potentialRisks ?? []).length > 0);
    assert.ok((ordering.impact.backendImpact ?? []).length > 0);
    assert.ok((ordering.impact.databaseImpact ?? []).length > 0);
    assert.ok(ordering.impact.testingImplications.length > 0);
    assert.ok(ordering.impact.designImplications.length > 0);

    const conflictPayload = analyzeScopeChangeRuleBased(
      demo,
      'Actually, let us make it a single-page website instead with small tweaks.'
    );
    const conflictVerified = verifyAndClassifyChanges(
      demo,
      'msg_test_2',
      'Actually, let us make it a single-page website instead with small tweaks.',
      conflictPayload
    );
    assert.ok(conflictVerified.requests.some((r) => r.classification === 'possible_conflict'));
    assert.ok(conflictVerified.requests.some((r) => r.classification === 'needs_clarification'));
  });
});

describe('Phase 3 Advanced Scope Guard End-to-End Workflows', async () => {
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
  let reviewToken = '';
  let orderingChangeId = '';
  let paymentChangeId = '';
  let unclearChangeId = '';
  const testEmail = `phase3_${Date.now()}@example.com`;
  const testPassword = 'TestPassword123!';

  after(async () => {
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

  it('1. Setup: register developer, create bakery brief, issue link, and lock immutable client baseline', async () => {
    const reg = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Scope Dev', email: testEmail, password: testPassword }),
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

    const linkRes = await jsonRequest(`/api/briefs/${briefId}/review-links`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        label: 'Phase 3 Portal Link',
        clientName: 'Priya Client',
        clientEmail: 'priya@bakery.test',
        expiresInDays: 7,
      }),
    });
    assert.equal(linkRes.status, 201);
    reviewToken = linkRes.body.reviewToken;

    const approved = await jsonRequest(`/api/portal/${reviewToken}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Priya Client',
        clientEmail: 'priya@bakery.test',
        note: 'Approving initial v1 baseline.',
        confirmedExplicitly: true,
      }),
    });
    assert.equal(approved.status, 201);
    assert.ok(approved.body.project.approvedBaseline);
    assert.equal(approved.body.project.approvedBaseline.versionNumber, 1);
    assert.equal(approved.body.project.approvedBaseline.versionId, 'v1');
    assert.equal(approved.body.project.approvedBaseline.timeline, null);
    assert.equal(approved.body.project.approvedBaseline.budget, null);
  });

  it('2. Analyze out-of-scope + unclear requests against baseline and verify zero invented cost/hours', async () => {
    const res = await jsonRequest(`/api/briefs/${briefId}/scope-changes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        mode: 'rule-based',
        text: 'Can we also add online ordering, payment integration, and maybe a few improvements?',
      }),
    });
    assert.equal(res.status, 201);
    const changes = res.body.addedChanges;
    assert.ok(changes.length >= 3);

    const ordering = changes.find((c: { requestedFeature: string }) => /online ordering/i.test(c.requestedFeature));
    const payment = changes.find((c: { requestedFeature: string }) => /payment/i.test(c.requestedFeature));
    const unclear = changes.find((c: { classification: string }) => c.classification === 'needs_clarification');

    assert.ok(ordering && payment && unclear);
    orderingChangeId = ordering.id;
    paymentChangeId = payment.id;
    unclearChangeId = unclear.id;

    assert.equal(ordering.classification, 'out_of_scope');
    assert.equal(ordering.impact.estimatedHours, null);
    assert.equal(ordering.impact.estimatedCost, null);
    assert.equal(ordering.impact.developmentEffort, null);
    assert.equal(ordering.impact.estimateApprovedByDeveloper, false);
  });

  it('3. Portal masks developer cost/time estimates until developer sets estimateApprovedByDeveloper=true', async () => {
    // Save private draft estimate first (estimateApprovedByDeveloper=false)
    const draftSave = await jsonRequest(`/api/briefs/${briefId}/scope-changes/${orderingChangeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        impact: {
          developmentEffort: 'High',
          estimatedHours: '28 hrs',
          estimatedCost: '+$1,800',
          timelineAdjustment: '+2 weeks',
          estimateApprovedByDeveloper: false,
        },
      }),
    });
    assert.equal(draftSave.status, 200);

    const portalBefore = await jsonRequest(`/api/portal/${reviewToken}`);
    assert.equal(portalBefore.status, 200);
    const portalOrdBefore = portalBefore.body.project.changeRequests.find((c: { id: string }) => c.id === orderingChangeId);
    assert.equal(portalOrdBefore.impact.estimateApprovedByDeveloper, false);
    assert.equal(portalOrdBefore.impact.estimatedHours, null);
    assert.equal(portalOrdBefore.impact.estimatedCost, null);
    assert.equal(portalOrdBefore.impact.timelineAdjustment, null);
    assert.equal(portalOrdBefore.impact.developmentEffort, null);

    // Approve estimate to share with client
    const approveEst = await jsonRequest(`/api/briefs/${briefId}/scope-changes/${orderingChangeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        impact: { estimateApprovedByDeveloper: true },
      }),
    });
    assert.equal(approveEst.status, 200);

    const portalAfter = await jsonRequest(`/api/portal/${reviewToken}`);
    const portalOrdAfter = portalAfter.body.project.changeRequests.find((c: { id: string }) => c.id === orderingChangeId);
    assert.equal(portalOrdAfter.impact.estimateApprovedByDeveloper, true);
    assert.equal(portalOrdAfter.impact.estimatedHours, '28 hrs');
    assert.equal(portalOrdAfter.impact.estimatedCost, '+$1,800');
    assert.equal(portalOrdAfter.impact.timelineAdjustment, '+2 weeks');
    assert.equal(portalOrdAfter.impact.developmentEffort, 'High');
  });

  it('4. Rejecting a change requires a reason (400 if empty), succeeds with reason, and preserves baseline', async () => {
    const missingReason = await jsonRequest(`/api/briefs/${briefId}/scope-changes/${paymentChangeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({ decision: 'rejected' }),
    });
    assert.equal(missingReason.status, 400);

    const rejected = await jsonRequest(`/api/briefs/${briefId}/scope-changes/${paymentChangeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        decision: 'rejected',
        decisionNote: 'Out of Phase 1 budget; defer to Phase 2.',
      }),
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.change.decision, 'rejected');
    assert.equal(rejected.body.change.proposalStatus, 'rejected');
    assert.equal(rejected.body.brief.approvedVersionNumber, 1);
  });

  it('5. Developer sends clarification question and client replies via Client Portal', async () => {
    const clarifyReq = await jsonRequest(`/api/briefs/${briefId}/scope-changes/${unclearChangeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        decision: 'clarification_requested',
        clarificationQuestion: 'Which specific improvements do you need on the menu or home page?',
      }),
    });
    assert.equal(clarifyReq.status, 200);
    assert.equal(clarifyReq.body.change.proposalStatus, 'clarification_pending');

    const reply = await jsonRequest(`/api/portal/${reviewToken}/scope-changes/${unclearChangeId}/clarify`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Priya Client',
        response: 'Just larger headings on mobile for the menu sections.',
      }),
    });
    assert.equal(reply.status, 200);
    const updatedClarify = reply.body.project.changeRequests.find((c: { id: string }) => c.id === unclearChangeId);
    assert.equal(updatedClarify.clarificationResponse, 'Just larger headings on mobile for the menu sections.');
    assert.ok(updatedClarify.clarificationHistory.length >= 2);
  });

  it('6. Developer accepts ordering change -> creates PROPOSED v2 without mutating approved baseline v1 until client approves', async () => {
    const proposed = await jsonRequest(`/api/briefs/${briefId}/scope-changes/${orderingChangeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${devToken}` },
      body: JSON.stringify({
        decision: 'accepted',
        decisionNote: 'Scoped and estimated with client-ready pricing.',
      }),
    });
    assert.equal(proposed.status, 200);
    assert.equal(proposed.body.change.decision, 'accepted');
    assert.equal(proposed.body.change.proposalStatus, 'awaiting_client_approval');
    assert.equal(proposed.body.change.proposedVersionNumber, 2);
    // Critical: Baseline must STILL be v1 until client signs off
    assert.equal(proposed.body.brief.approvedVersionNumber, 1);
    assert.equal(proposed.body.brief.approvedHistory.length, 1);

    // Client approves proposed change via portal token
    const clientApprove = await jsonRequest(`/api/portal/${reviewToken}/scope-changes/${orderingChangeId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision: 'approved',
        clientName: 'Priya Client',
        clientEmail: 'priya@bakery.test',
        note: 'Approved online ordering scope addition for +$1,800.',
      }),
    });
    assert.equal(clientApprove.status, 200);
    assert.equal(clientApprove.body.change.clientApprovalStatus, 'approved');
    assert.equal(clientApprove.body.change.clientVerifiedByToken, true);
    assert.equal(clientApprove.body.change.proposalStatus, 'approved_into_baseline');
    assert.equal(clientApprove.body.project.approvedVersionNumber, 3);
    assert.equal(clientApprove.body.project.approvedBaseline.versionNumber, 3);

    // Verify full brief preserves BOTH immutable snapshots (v1 & v3) + all timeline stages
    const fullBrief = await jsonRequest(`/api/briefs/${briefId}`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    assert.equal(fullBrief.status, 200);
    assert.equal(fullBrief.body.brief.approvedHistory.length, 2);
    assert.equal(fullBrief.body.brief.approvedHistory[0].versionNumber, 1);
    assert.equal(fullBrief.body.brief.approvedHistory[1].versionNumber, 3);

    const stages: string[] = fullBrief.body.brief.scopeEvents.map((e: { stage: string }) => e.stage);
    assert.ok(stages.includes('change_requested'));
    assert.ok(stages.includes('scope_analyzed'));
    assert.ok(stages.includes('impact_reviewed'));
    assert.ok(stages.includes('change_proposed'));
    assert.ok(stages.includes('change_rejected'));
    assert.ok(stages.includes('change_clarification'));
    assert.ok(stages.includes('client_clarification'));
    assert.ok(stages.includes('client_change_approved'));
    assert.ok(stages.includes('baseline_updated'));
  });
});
