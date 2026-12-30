import crypto from 'node:crypto';
import type { BriefRecord, ReviewLinkRecord } from '../shared/types.js';
import { getActiveApprovedSnapshot } from './scopeGuard.js';
import { generateSecureToken, hashToken, timingSafeHexEquals } from './security.js';
import { loadBriefs } from './store.js';

export interface ResolvedPortalLink {
  brief: BriefRecord;
  link: ReviewLinkRecord;
}

export function createReviewLinkRecord(options: {
  label?: string;
  clientName?: string;
  clientEmail?: string;
  expiresInDays?: number;
}): { record: ReviewLinkRecord; rawToken: string } {
  const rawToken = generateSecureToken(32);
  const maxDays = Math.min(Math.max(Number(process.env.REVIEW_TOKEN_MAX_DAYS) || 90, 1), 365);
  const days = Math.min(Math.max(Number(options.expiresInDays) || 7, 1), maxDays);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + days * 24 * 60 * 60 * 1000);

  const record: ReviewLinkRecord = {
    id: `rlink_${crypto.randomUUID().slice(0, 8)}`,
    tokenHash: hashToken(rawToken),
    tokenPreview: rawToken.slice(-6),
    label: options.label?.trim().slice(0, 80) || 'Client Review Link',
    clientName: options.clientName?.trim().slice(0, 80) || '',
    clientEmail: options.clientEmail?.trim().slice(0, 120) || '',
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    revokedAt: null,
    lastAccessedAt: null,
    usedForApprovalAt: null,
  };

  return { record, rawToken };
}

/**
 * Resolves a raw review token to its brief & link record using constant-time hash comparison.
 * Returns status errors if invalid, revoked, or expired.
 */
export function resolvePortalToken(rawToken: string):
  | { ok: true; data: ResolvedPortalLink }
  | { ok: false; status: number; error: string } {
  if (!rawToken || rawToken.length < 24 || rawToken.length > 128) {
    return { ok: false, status: 404, error: 'This review link is invalid or malformed.' };
  }

  const candidateHash = hashToken(rawToken);
  const briefs = loadBriefs();
  for (const brief of briefs) {
    if (brief.trashedAt) continue;
    for (const link of brief.reviewLinks ?? []) {
      if (timingSafeHexEquals(candidateHash, link.tokenHash)) {
        if (link.revokedAt) {
          return { ok: false, status: 410, error: 'This review link has been revoked by the developer.' };
        }
        if (new Date(link.expiresAt).getTime() <= Date.now()) {
          return { ok: false, status: 410, error: 'This review link has expired. Ask the developer for a fresh link.' };
        }
        return { ok: true, data: { brief, link } };
      }
    }
  }
  return { ok: false, status: 404, error: 'This review link could not be found.' };
}

/**
 * Strips developer-only internals, token hashes, rule traces, and account ids before
 * exposing project data to an external client inside the Collaboration Portal.
 */
export function sanitizeBriefForClientPortal(brief: BriefRecord, link: ReviewLinkRecord) {
  const activeBaseline = getActiveApprovedSnapshot(brief);
  const latestVersionNumber =
    brief.versions[brief.versions.length - 1]?.versionNumber ?? brief.versions.length;
  return {
    id: brief.id,
    title: brief.title,
    versionNumber: latestVersionNumber,
    approvalStatus: brief.approvalStatus ?? 'draft',
    approvedVersionNumber: brief.approvedVersionNumber ?? null,
    updatedAt: brief.updatedAt,
    linkMeta: {
      label: link.label,
      clientName: link.clientName,
      clientEmail: link.clientEmail,
      expiresAt: link.expiresAt,
      usedForApprovalAt: link.usedForApprovalAt,
    },
    approvedBaseline: activeBaseline
      ? {
          versionNumber: activeBaseline.versionNumber,
          versionId: activeBaseline.versionId ?? `v${activeBaseline.versionNumber}`,
          approvedAt: activeBaseline.approvedAt,
          approvedBy: activeBaseline.approvedBy ?? null,
          label: activeBaseline.label,
          timeline: activeBaseline.timeline ?? null,
          budget: activeBaseline.budget ?? null,
          confirmedScope: activeBaseline.items
            .filter((it) => it.label === 'confirmed')
            .map((it) => ({
              id: it.id,
              category: it.category,
              value: it.value,
              sourceQuote: it.sourceQuote,
            })),
          deliverables: activeBaseline.deliverables
            .filter((d) => !d.isUnresolved)
            .map((d) => d.name),
        }
      : null,
    overview: brief.briefSections?.projectOverview ?? '',
    timeline: brief.briefSections?.timeline ?? '',
    clientResponsibilities: brief.briefSections?.clientResponsibilities ?? '',
    definitionOfDone: brief.briefSections?.definitionOfDone ?? '',
    // Expose verbatim source message text only
    originalMessages: brief.messages.map((m) => ({
      id: m.id,
      role: m.role,
      label: m.label,
      text: m.text,
      createdAt: m.createdAt,
    })),
    items: brief.items.map((it) => ({
      id: it.id,
      categoryKey: it.categoryKey,
      category: it.category,
      value: it.value,
      label: it.label,
      evidenceStatus:
        it.contradiction && !it.contradiction.resolved
          ? 'conflict'
          : it.label,
      sourceQuote: it.sourceQuote,
      quoteVerified: it.quoteVerified,
      downgradeReason: it.downgradeReason,
      question: it.question,
      contradiction: it.contradiction
        ? {
            quoteA: it.contradiction.quoteA,
            quoteB: it.contradiction.quoteB,
            explanation: it.contradiction.explanation,
            resolved: it.contradiction.resolved,
          }
        : null,
    })),
    deliverables: (brief.deliverables ?? []).map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      completed: d.completed,
      isUnresolved: d.isUnresolved,
    })),
    openQuestions: brief.questions
      .filter((q) => !q.answered)
      .map((q) => ({ id: q.id, category: q.category, text: q.text })),
    changeRequests: (brief.changeRequests ?? []).map((c) => {
      const showApprovedEstimate = Boolean(c.impact.estimateApprovedByDeveloper);
      return {
        id: c.id,
        requestedFeature: c.requestedFeature,
        sourceQuote: c.sourceQuote,
        classification: c.classification,
        relatedApprovedCategory: c.relatedApprovedCategory ?? null,
        relatedApprovedValue: c.relatedApprovedValue ?? null,
        relatedApprovedQuote: c.relatedApprovedQuote ?? null,
        baselineVersionId: c.baselineVersionId ?? null,
        differenceSummary: c.differenceSummary ?? null,
        reason: c.reason,
        decision: c.decision,
        decisionNote: c.decisionNote ?? null,
        alternativeProposal: c.alternativeProposal ?? null,
        proposalStatus: c.proposalStatus ?? 'draft',
        proposedVersionNumber: c.proposedVersionNumber ?? null,
        acceptedVersionNumber: c.acceptedVersionNumber ?? null,
        clarificationQuestion: c.clarificationQuestion ?? null,
        clarificationResponse: c.clarificationResponse ?? null,
        clarificationRespondedAt: c.clarificationRespondedAt ?? null,
        clarificationHistory: c.clarificationHistory ?? [],
        clientApprovalStatus: c.clientApprovalStatus,
        clientDecisionBy: c.clientDecisionBy ?? null,
        clientDecisionAt: c.clientDecisionAt ?? null,
        clientDecisionNote: c.clientDecisionNote ?? null,
        clientVerifiedByToken: Boolean(c.clientVerifiedByToken),
        impact: {
          newFunctionality: c.impact.newFunctionality,
          affectedDeliverables: c.impact.affectedDeliverables,
          newDeliverables: c.impact.newDeliverables,
          technicalDependencies: c.impact.technicalDependencies,
          potentialRisks: c.impact.potentialRisks ?? [],
          estimateApprovedByDeveloper: showApprovedEstimate,
          // Show estimated cost & time ONLY when explicitly approved by the developer
          developmentEffort: showApprovedEstimate ? (c.impact.developmentEffort ?? null) : null,
          estimatedHours: showApprovedEstimate ? c.impact.estimatedHours : null,
          estimatedCost: showApprovedEstimate ? c.impact.estimatedCost : null,
          timelineAdjustment: showApprovedEstimate ? c.impact.timelineAdjustment : null,
        },
        createdAt: c.createdAt,
      };
    }),
    clientReviews: Object.fromEntries(
      Object.entries(brief.clientReviews ?? {}).map(([k, r]) => [
        k,
        {
          targetId: r.targetId,
          targetType: r.targetType,
          status: r.status,
          comment: r.comment,
          reason: r.reason ?? '',
          suggestedWording: r.suggestedWording ?? '',
          clientName: r.clientName ?? '',
          developerResolution: r.developerResolution ?? 'pending',
          developerResponse: r.developerResponse ?? '',
          developerResolvedAt: r.developerResolvedAt ?? null,
          comments: r.comments ?? [],
          updatedAt: r.updatedAt,
        },
      ])
    ),
    verifiedApprovals: (brief.verifiedApprovals ?? []).map((a) => ({
      id: a.id,
      briefId: a.briefId ?? brief.id,
      clientName: a.clientName,
      clientEmail: a.clientEmail,
      note: a.note,
      versionNumber: a.versionNumber,
      versionId: a.versionId ?? `v${a.versionNumber}`,
      reviewTokenPreview: a.reviewTokenPreview ?? '',
      unresolvedCountAtApproval: a.unresolvedCountAtApproval ?? 0,
      approvedAt: a.approvedAt,
      verifiedByToken: a.verifiedByToken,
      approvalStatus: a.approvalStatus ?? 'approved',
    })),
  };
}

/**
 * Removes sensitive token hashes before returning a brief record to the developer UI.
 */
export function stripTokenHashesForDeveloper(brief: BriefRecord): BriefRecord {
  return {
    ...brief,
    reviewLinks: (brief.reviewLinks ?? []).map((l) => ({
      ...l,
      tokenHash: '', // never transmit stored token hashes to browser
    })),
  };
}
