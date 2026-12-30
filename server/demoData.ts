import type { BriefRecord } from '../shared/types.js';
import { appendAuditEvent, maybeCreateAutoVersion } from './history.js';
import { createApprovedSnapshot, verifyAndClassifyChanges, analyzeScopeChangeRuleBased } from './scopeGuard.js';
import { buildVerifiedBrief, generateDefaultBriefSections, mergeVerifiedReply } from './verifier.js';

export const HACKATHON_DEMO_ID = 'demo_hackathon_showcase';
export const HACKATHON_DEMO_TITLE = '[DEMO] Artisan Bakery Website — Hackathon Showcase';

/**
 * Strictly identifies demo/sample briefs so Reset Demo Data can NEVER delete real projects.
 */
export function isDemoBriefRecord(brief: Pick<BriefRecord, 'id' | 'isSample'>): boolean {
  return (
    Boolean(brief.isSample) ||
    brief.id === HACKATHON_DEMO_ID ||
    brief.id.startsWith('demo_') ||
    brief.id.startsWith('brief_demo_') ||
    brief.id.startsWith('brief_sample_')
  );
}

/**
 * Builds the rich, clearly labelled Hackathon Showcase project containing:
 * - Verified exact-quote requirements
 * - Vague / unclear terms with clarifying questions
 * - Missing checklist gaps
 * - A live side-by-side contradiction (5 pages vs single-page)
 * - Client feedback comments
 * - Locked Approved Baseline v1
 * - Out-of-scope change request (online ordering & payment gateway)
 * - Multiple versions (v1, v2) for instant Version Comparison & PDF export
 */
export function createHackathonShowcaseBrief(): BriefRecord {
  const baseTime = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  const replyTime = new Date(Date.now() - 25 * 60 * 1000).toISOString();
  const approvalTime = new Date(Date.now() - 18 * 60 * 1000).toISOString();
  const scopeTime = new Date(Date.now() - 8 * 60 * 1000).toISOString();

  const initialMsg = {
    id: 'msg_hack_init',
    role: 'initial' as const,
    text: 'Hi! I need a five-page website for our bakery with a menu page, gallery, about page, and contact page. Make it look modern and launch quickly before the festival.',
    createdAt: baseTime,
    label: 'Original client message (Demo)',
  };

  const base = buildVerifiedBrief(
    {
      title: HACKATHON_DEMO_TITLE,
      items: [
        {
          categoryKey: 'project_scope',
          category: 'Project scope',
          value: 'Five-page website for a bakery',
          proposedLabel: 'confirmed',
          sourceQuote: 'five-page website for our bakery',
        },
        {
          categoryKey: 'pages_features',
          category: 'Pages and features',
          value: 'Menu, gallery, about, and contact pages',
          proposedLabel: 'confirmed',
          sourceQuote: 'menu page, gallery, about page, and contact page',
        },
        {
          categoryKey: 'visual_style',
          category: 'Design and visual style',
          value: 'Modern look (no concrete reference yet)',
          proposedLabel: 'unclear',
          sourceQuote: 'modern',
          vagueTerms: ['modern'],
          question: 'Which two reference websites represent the modern look you prefer?',
        },
        {
          categoryKey: 'deadline',
          category: 'Deadline',
          value: 'Quickly before the festival (no calendar date)',
          proposedLabel: 'unclear',
          sourceQuote: 'quickly before the festival',
          vagueTerms: ['quickly', 'before the festival'],
          question: 'What exact launch date must the website go live?',
        },
      ],
    },
    initialMsg,
    'sample-demo',
    'sample-demo'
  );

  // Merge a realistic client reply introducing a concrete launch date AND a contradiction for live demo
  const replyMsg = {
    id: 'msg_hack_reply',
    role: 'reply' as const,
    text: 'We must go live by January 18. Actually, I only need one single-page website instead. I will share the menu PDF by January 5.',
    createdAt: replyTime,
    label: 'Client reply #1 (Demo)',
  };

  let brief = mergeVerifiedReply(base, replyMsg, {
    summary: 'Confirmed launch date (January 18) and menu delivery date (January 5); flagged page-count contradiction.',
    updates: [
      {
        categoryKey: 'deadline',
        category: 'Deadline',
        value: 'Go live by January 18',
        proposedLabel: 'confirmed',
        sourceQuote: 'go live by January 18',
      },
      {
        categoryKey: 'content_assets',
        category: 'Content and assets',
        value: 'Client provides menu PDF by January 5',
        proposedLabel: 'confirmed',
        sourceQuote: 'share the menu PDF by January 5',
      },
      {
        categoryKey: 'project_scope',
        category: 'Project scope',
        value: 'Conflicting page count (five-page vs one single-page)',
        proposedLabel: 'unclear',
        sourceQuote: 'one single-page website',
        contradictionQuoteA: 'five-page website for our bakery',
        contradictionQuoteB: 'one single-page website',
        contradictionExplanation: 'Original message requested a five-page website, while the follow-up asked for one single-page website.',
        question: 'Should we build the originally requested five-page site or switch to a single-page layout?',
      },
    ],
  });

  // Lock Approved Baseline v1 snapshot (explicitly marked as demo example)
  const baseline = createApprovedSnapshot(
    brief,
    'Demo Approved Baseline v1 (Showcase Example)',
    1,
    undefined,
    { approvedBy: 'Maya (Demo Client)', approvedByRole: 'client', approvedAt: approvalTime }
  );

  // Analyze an Out-of-Scope change request against the approved baseline
  const changeText =
    'Can we also add online ordering, Stripe payment integration, customer accounts, and live delivery tracking before launch?';
  const analysis = analyzeScopeChangeRuleBased(brief, changeText);
  const { requests } = verifyAndClassifyChanges(brief, 'msg_hack_scope', changeText, analysis);

  const scopeMsg = {
    id: 'msg_hack_scope',
    role: 'reply' as const,
    text: changeText,
    createdAt: scopeTime,
    label: 'Client scope change request (Demo)',
  };

  const targetItem = brief.items.find((i) => i.categoryKey === 'visual_style');
  const clientReviews: BriefRecord['clientReviews'] = targetItem
    ? {
        [targetItem.id]: {
          targetId: targetItem.id,
          targetType: 'item',
          status: 'clarification_requested',
          comment: 'We love warm ivory backgrounds with bold serif headings — can we preview that style?',
          reason: 'Keep the brand consistent with our printed packaging.',
          suggestedWording: 'Warm ivory layout with classic serif typography and bakery photography.',
          clientName: 'Maya (Demo Client)',
          developerResolution: 'pending',
          developerResponse: '',
          developerResolvedAt: null,
          comments: [
            {
              id: 'cmt_hack_1',
              authorRole: 'client',
              authorName: 'Maya (Demo Client)',
              text: 'We love warm ivory backgrounds with bold serif headings — can we preview that style?',
              createdAt: approvalTime,
            },
          ],
          updatedAt: approvalTime,
        },
      }
    : {};

  brief = {
    ...brief,
    id: HACKATHON_DEMO_ID,
    title: HACKATHON_DEMO_TITLE,
    isSample: true,
    ownerId: null,
    updatedAt: scopeTime,
    messages: [...brief.messages, scopeMsg],
    approvalStatus: 'approved',
    approvedVersionNumber: 1,
    approvedHistory: [baseline],
    changeRequests: requests,
    clientReviews,
    lastClientFeedbackAt: scopeTime,
  };

  brief.briefSections = generateDefaultBriefSections(brief);
  brief.scopeEvents = appendAuditEvent(
    brief,
    {
      eventType: 'scope_change_requested',
      stage: 'scope_analyzed',
      title: 'Demo scope change analyzed against Approved Baseline v1',
      description: `Detected ${requests.filter((r) => r.classification === 'out_of_scope').length} out-of-scope addition(s) in demo showcase request.`,
      source: 'Scope Change Intelligence (Demo)',
      actor: 'Verification Engine',
      actorRole: 'verification_system',
      actorVerified: true,
      requirementAffected: requests.map((r) => r.requestedFeature).slice(0, 3).join(', '),
      beforeText: 'Approved Baseline v1 (5-page bakery site)',
      afterText: 'Pending developer & client decision',
      approvalStatus: 'Out of scope detected',
      changeRequestId: requests[0]?.id,
    },
    scopeTime
  );

  // Ensure a distinct v2 snapshot exists for immediate Version Comparison in demos
  const verRes = maybeCreateAutoVersion(
    brief,
    {
      trigger: 'auto_feedback',
      actor: 'Demo Workspace',
      actorRole: 'verification_system',
      summary: 'Showcase v2: recorded reply contradiction, client style feedback, and out-of-scope request.',
      sourceLabel: 'Hackathon Demo Seed',
    },
    scopeTime
  );

  return {
    ...verRes.brief,
    id: HACKATHON_DEMO_ID,
    isSample: true,
    ownerId: null,
  };
}
