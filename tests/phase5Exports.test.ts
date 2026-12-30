import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { BriefRecord } from '../shared/types.js';
import { buildDocumentModel } from '../server/documentBuilder.js';
import {
  renderDocumentHtml,
  renderDocumentJson,
  renderDocumentMarkdown,
} from '../server/documentRenderers.js';
import { deleteExportsForProject } from '../server/exportStore.js';
import { generateDocumentPdfBuffer } from '../server/pdfGenerator.js';
import { runTrustLabSuite } from '../server/trustLab.js';
import { buildVerifiedBrief } from '../server/verifier.js';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const DATA_DIR = path.resolve(process.cwd(), 'data');

async function jsonRequest(route: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${route}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body: any = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { status: res.status, headers: res.headers, body };
}

function readJsonArray(filename: string): any[] {
  const target = path.join(DATA_DIR, filename);
  if (!fs.existsSync(target)) return [];
  const parsed = JSON.parse(fs.readFileSync(target, 'utf-8'));
  return Array.isArray(parsed) ? parsed : [];
}

function writeJsonArray(filename: string, arr: any[]) {
  const target = path.join(DATA_DIR, filename);
  fs.writeFileSync(target, JSON.stringify(arr, null, 2), 'utf-8');
}

describe('Phase 5: Professional PDF Export, Reports & Client Documentation', () => {
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerEmail = `p5_owner_${suffix}@example.test`;
  const otherEmail = `p5_other_${suffix}@example.test`;
  let ownerToken = '';
  let otherToken = '';
  let briefId = '';
  let reviewToken = '';
  let savedHistoricalExportId = '';
  let savedHistoricalPdfBytes: Buffer | null = null;
  let emptyBriefId = '';

  after(() => {
    if (briefId) deleteExportsForProject(briefId);
    if (emptyBriefId) deleteExportsForProject(emptyBriefId);
    const briefs = readJsonArray('briefs.json').filter(
      (b) => b.id !== briefId && b.id !== emptyBriefId
    );
    writeJsonArray('briefs.json', briefs);
    const users = readJsonArray('users.json').filter(
      (u) => u.email !== ownerEmail && u.email !== otherEmail
    );
    writeJsonArray('users.json', users);
    const notifications = readJsonArray('notifications.json').filter(
      (n) => n.briefId !== briefId && n.briefId !== emptyBriefId
    );
    writeJsonArray('notifications.json', notifications);
  });

  it('Unit 1-4: Empty brief, special Unicode characters, and strict approval/XSS guards', async () => {
    // Empty project data must not crash PDF/MD/JSON/HTML generation
    const emptyBrief: BriefRecord = {
      id: 'brief_unit_empty',
      title: 'Minimal Brief',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      analysisMode: 'rule-based-fallback',
      messages: [],
      items: [],
      questions: [],
      versions: [
        {
          versionId: 'ver_empty_v1',
          versionNumber: 1,
          createdAt: '2026-01-01T00:00:00.000Z',
          trigger: 'initial',
          actor: 'Tester',
          actorRole: 'developer',
          changes: [],
          summary: 'Empty draft.',
          itemsSnapshot: [],
        },
      ],
      ruleTrace: [],
      modelUsed: 'unit-test',
      approvalStatus: 'draft',
    };
    const emptyModel = buildDocumentModel(emptyBrief, {
      documentType: 'complete_brief',
      exportedBy: 'Tester',
    });
    assert.equal(emptyModel.overview.totalRequirements, 0);
    assert.equal(emptyModel.approval.isVerifiedClientApproved, false);
    assert.ok(emptyModel.warnings.length >= 1);
    const emptyPdf = await generateDocumentPdfBuffer(emptyModel);
    assert.equal(emptyPdf.subarray(0, 5).toString('utf-8'), '%PDF-');

    // Unicode, special characters, currency symbols & XSS payload escaping
    const unicodeText =
      'Café résumé website — budget ₹75,000 / €900 → Launch May 20. हिंदी वेबसाइट <script>alert("xss")</script>';
    const uBrief = buildVerifiedBrief(
      {
        title: 'Café & Résumé — Portal <script>bad</script>',
        items: [
          {
            categoryKey: 'project_scope',
            category: 'Project scope',
            value: 'Café résumé website with multilingual हिंदी support',
            proposedLabel: 'confirmed',
            sourceQuote: 'Café résumé website',
          },
          {
            categoryKey: 'budget',
            category: 'Budget',
            value: '₹75,000 / €900',
            proposedLabel: 'confirmed',
            sourceQuote: 'budget ₹75,000 / €900',
          },
        ],
      },
      {
        id: 'msg_uni',
        role: 'initial',
        text: unicodeText,
        createdAt: '2026-01-02T00:00:00.000Z',
        label: 'Initial message',
      },
      'unit-test',
      'rule-based-fallback'
    );
    const uModel = buildDocumentModel(uBrief, {
      documentType: 'complete_brief',
      exportedBy: 'Développeur',
      cover: { clientName: 'José García', companyName: 'Studio Café' },
    });
    const html = renderDocumentHtml(uModel);
    assert.ok(!html.includes('<script>alert('), 'HTML export must escape raw script tags');
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('₹75,000'));
    assert.ok(html.includes('José García'));

    const md = renderDocumentMarkdown(uModel);
    assert.ok(md.includes('₹75,000'));
    assert.ok(md.includes('Pending Client Approval'));

    const pdfBuf = await generateDocumentPdfBuffer(uModel);
    assert.equal(pdfBuf.subarray(0, 5).toString('utf-8'), '%PDF-');
    assert.ok(pdfBuf.length > 4000, 'Unicode consultancy PDF should be substantive');

    // AI Trust Lab report uses actual live execution with zero fabricated accuracy percentages
    const tr = runTrustLabSuite();
    const trModel = buildDocumentModel(emptyBrief, {
      documentType: 'ai_trust_report',
      exportedBy: 'QA Lead',
      trustReport: tr,
    });
    const trMd = renderDocumentMarkdown(trModel);
    assert.ok(trMd.includes(`| Total Tests Executed | ${tr.totalTests} |`));
    assert.ok(trMd.includes(`| Passed Tests | ${tr.passedCount} |`));
    assert.ok(!/\baccuracy\s*:\s*\d+%/i.test(trMd));
    const trPdf = await generateDocumentPdfBuffer(trModel);
    assert.equal(trPdf.subarray(0, 5).toString('utf-8'), '%PDF-');
  });

  it('Setup: register two developers, create bakery brief v1, modify to v2, analyze scope change, and approve v2', async () => {
    const r1 = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Phase5 Owner', email: ownerEmail, password: 'Password123!' }),
    });
    assert.equal(r1.status, 201);
    ownerToken = r1.body.token;

    const r2 = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Other Dev', email: otherEmail, password: 'Password123!' }),
    });
    assert.equal(r2.status, 201);
    otherToken = r2.body.token;

    const created = await jsonRequest('/api/briefs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        text: 'I need a five-page bakery website with a menu page and contact page. Client provides all copy and photos. Budget is $4,000 and launch date is June 15, 2026.',
        mode: 'rule-based',
      }),
    });
    assert.equal(created.status, 201);
    briefId = created.body.brief.id;

    // Export historical v1 PDF BEFORE mutating to v2
    const v1Export = await jsonRequest(`/api/briefs/${briefId}/exports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        documentType: 'complete_brief',
        format: 'pdf',
        versionNumber: 1,
        cover: { clientName: 'Priya Bakery', companyName: 'DoomHackers Studio' },
      }),
    });
    assert.equal(v1Export.status, 201);
    savedHistoricalExportId = v1Export.body.exportRecord.id;
    assert.equal(v1Export.body.exportRecord.versionNumber, 1);

    // Capture exact bytes of v1 PDF for immutability check later
    const dlV1 = await fetch(
      `${BASE_URL}/api/briefs/${briefId}/exports/${savedHistoricalExportId}/download`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    assert.equal(dlV1.status, 200);
    assert.equal(dlV1.headers.get('content-type'), 'application/pdf');
    savedHistoricalPdfBytes = Buffer.from(await dlV1.arrayBuffer());
    assert.equal(savedHistoricalPdfBytes.subarray(0, 5).toString('utf-8'), '%PDF-');

    // Add a new requirement -> auto-creates Version 2
    const addReq = await jsonRequest(`/api/briefs/${briefId}/items`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        category: 'Accessibility standards',
        value: 'WCAG 2.1 AA contrast compliance',
        categoryKey: 'accessibility',
      }),
    });
    assert.equal(addReq.status, 201);
    assert.equal(addReq.body.brief.versions.length, 2);

    // Issue review link & approve v2 via token-verified client portal
    const link = await jsonRequest(`/api/briefs/${briefId}/review-links`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        label: 'Client Final Review',
        clientName: 'Priya Bakery',
        clientEmail: 'priya@bakery.test',
        expiresInDays: 7,
      }),
    });
    assert.equal(link.status, 201);
    reviewToken = link.body.reviewToken;

    const approval = await jsonRequest(`/api/portal/${reviewToken}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        clientName: 'Priya Bakery',
        clientEmail: 'priya@bakery.test',
        note: 'Approved baseline v2.',
        confirmedExplicitly: true,
      }),
    });
    assert.equal(approval.status, 201);

    // Analyze out-of-scope change request (must NOT invent cost/hours)
    const chg = await jsonRequest(`/api/briefs/${briefId}/scope-changes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        text: 'Can we also add online ordering, Stripe payment integration, and delivery tracking?',
        mode: 'rule-based',
      }),
    });
    assert.equal(chg.status, 201);

    // Create an empty-ish minimal brief for API edge-case check
    const emptyRes = await jsonRequest('/api/briefs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ text: 'Need help.', mode: 'rule-based' }),
    });
    assert.equal(emptyRes.status, 201);
    emptyBriefId = emptyRes.body.brief.id;
  });

  it('Exports: Requirements-only PDF, Approval Report, Scope Change Report, AI Trust Report, MD, JSON, HTML', async () => {
    // 1. Requirements-only PDF
    const reqPdf = await jsonRequest(`/api/briefs/${briefId}/exports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ documentType: 'requirements_only', format: 'pdf', versionNumber: 2 }),
    });
    assert.equal(reqPdf.status, 201);
    assert.equal(reqPdf.body.exportRecord.documentType, 'requirements_only');
    assert.equal(reqPdf.body.exportRecord.versionNumber, 2);

    // 2. Client Approval Report (JSON verified for exact approval metadata)
    const appJson = await jsonRequest(`/api/briefs/${briefId}/exports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ documentType: 'approval_report', format: 'json', versionNumber: 2 }),
    });
    assert.equal(appJson.status, 201);
    const appDl = await fetch(
      `${BASE_URL}/api/briefs/${briefId}/exports/${appJson.body.exportRecord.id}/download`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    const appModel = JSON.parse(await appDl.text());
    assert.equal(appModel.approval.isVerifiedClientApproved, true);
    assert.equal(appModel.approval.approvedVersionNumber, 2);
    assert.equal(appModel.approval.approvedByName, 'Priya Bakery');

    // Unapproved v1 Approval Report MUST NEVER show as approved
    const v1AppPreview = await jsonRequest(`/api/briefs/${briefId}/exports/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ documentType: 'approval_report', format: 'json', versionNumber: 1 }),
    });
    assert.equal(v1AppPreview.status, 200);
    assert.equal(v1AppPreview.body.model.approval.isVerifiedClientApproved, false);
    assert.ok(!v1AppPreview.body.model.requirements.some((r: any) => r.title === 'Accessibility standards'));

    // 3. Scope Change Report (Markdown + zero invented estimates)
    const scopeMd = await jsonRequest(`/api/briefs/${briefId}/exports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ documentType: 'scope_change_report', format: 'markdown' }),
    });
    assert.equal(scopeMd.status, 201);
    const scopeDl = await fetch(
      `${BASE_URL}/api/briefs/${briefId}/exports/${scopeMd.body.exportRecord.id}/download`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    const scopeText = await scopeDl.text();
    assert.ok(scopeText.includes('OUT OF SCOPE'));
    assert.ok(scopeText.includes('Not yet approved / unestimated'));

    // 4. Print-friendly HTML export
    const htmlExp = await jsonRequest(`/api/briefs/${briefId}/exports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ documentType: 'evidence_verification_report', format: 'html' }),
    });
    assert.equal(htmlExp.status, 201);
    const htmlDl = await fetch(
      `${BASE_URL}/api/briefs/${briefId}/exports/${htmlExp.body.exportRecord.id}/download`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    const htmlBody = await htmlDl.text();
    assert.ok(htmlBody.includes('@page'));
    assert.ok(htmlBody.includes('Evidence Verification'));

    // 5. Standalone AI Trust Report PDF
    const trustPdfRes = await fetch(`${BASE_URL}/api/trust-lab/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'pdf' }),
    });
    assert.equal(trustPdfRes.status, 200);
    assert.equal(trustPdfRes.headers.get('content-type'), 'application/pdf');
    const trustBuf = Buffer.from(await trustPdfRes.arrayBuffer());
    assert.equal(trustBuf.subarray(0, 5).toString('utf-8'), '%PDF-');
  });

  it('Historical immutability, export history persistence, 405 guard & unauthorized 403 isolation', async () => {
    // Re-downloading historical v1 PDF must return byte-for-byte identical snapshot
    const redownload = await fetch(
      `${BASE_URL}/api/briefs/${briefId}/exports/${savedHistoricalExportId}/download`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    assert.equal(redownload.status, 200);
    const reBytes = Buffer.from(await redownload.arrayBuffer());
    assert.ok(savedHistoricalPdfBytes && reBytes.equals(savedHistoricalPdfBytes));

    // Export history list returns persisted records
    const listRes = await jsonRequest(`/api/briefs/${briefId}/exports`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.count >= 5);

    // Mutating or deleting historical export returns HTTP 405
    const delRes = await jsonRequest(`/api/briefs/${briefId}/exports/${savedHistoricalExportId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(delRes.status, 405);

    // Unauthorized developer gets 403 on list, preview, generate, and download
    const unauthList = await jsonRequest(`/api/briefs/${briefId}/exports`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(unauthList.status, 403);

    const unauthGen = await jsonRequest(`/api/briefs/${briefId}/exports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ documentType: 'complete_brief', format: 'pdf' }),
    });
    assert.equal(unauthGen.status, 403);

    const unauthDl = await fetch(
      `${BASE_URL}/api/briefs/${briefId}/exports/${savedHistoricalExportId}/download`,
      { headers: { Authorization: `Bearer ${otherToken}` } }
    );
    assert.equal(unauthDl.status, 403);
  });
});
