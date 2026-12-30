import crypto from 'node:crypto';
import type {
  ApprovalStatus,
  BriefItem,
  BriefRecord,
  DocumentClarificationEntry,
  DocumentDeliverableEntry,
  DocumentModel,
  DocumentRequirementEntry,
  DocumentScopeChangeEntry,
  ExportCoverOverrides,
  ExportDocumentType,
  ExportSectionKey,
  ScopeChangeRequest,
  ScopeClassification,
  TrustLabReport,
} from '../shared/types.js';
import { runTrustLabSuite } from './trustLab.js';
import {
  deriveEvidenceStatus,
  generateDefaultBriefSections,
  resolveSnapshotDeliverables,
  resolveSnapshotSections,
} from './verifier.js';

export const DOCUMENT_TYPE_LABELS: Record<ExportDocumentType, string> = {
  complete_brief: 'Complete Project Brief',
  requirements_only: 'Requirements Specification',
  approval_report: 'Client Approval Report',
  scope_change_report: 'Scope Change Report',
  evidence_verification_report: 'Evidence Verification Report',
  ai_trust_report: 'AI Trust Lab Report',
};

export const ALL_EXPORT_SECTIONS: ExportSectionKey[] = [
  'overview',
  'requirements',
  'evidence',
  'planning',
  'clarifications',
  'approval',
  'scope_changes',
  'ai_trust',
];

export function defaultSectionsForDocumentType(
  documentType: ExportDocumentType
): ExportSectionKey[] {
  switch (documentType) {
    case 'complete_brief':
      return ['overview', 'requirements', 'evidence', 'planning', 'clarifications', 'approval'];
    case 'requirements_only':
      return ['requirements', 'planning'];
    case 'approval_report':
      return ['overview', 'requirements', 'clarifications', 'approval'];
    case 'scope_change_report':
      return ['overview', 'scope_changes', 'approval'];
    case 'evidence_verification_report':
      return ['requirements', 'evidence', 'clarifications'];
    case 'ai_trust_report':
      return ['ai_trust'];
    default:
      return ['overview', 'requirements', 'evidence', 'planning', 'clarifications', 'approval'];
  }
}

export function sanitizeSlug(input: string, fallback = 'briefready-document'): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

function formatApprovalStatusLabel(status: ApprovalStatus, isVerifiedClientApproved: boolean): string {
  if (isVerifiedClientApproved) return 'Client Approved (Token Verified)';
  switch (status) {
    case 'approved':
      return 'Approved (Unverified / Historical)';
    case 'ready_for_review':
      return 'Ready for Client Review';
    case 'changes_requested':
      return 'Changes Requested';
    case 'draft':
    default:
      return 'Draft — Pending Client Approval';
  }
}

function classifyRequirementGroup(item: BriefItem): DocumentRequirementEntry['group'] {
  const key = (item.categoryKey || '').toLowerCase();
  const cat = (item.category || '').toLowerCase();
  if (key === 'pages_features' || /page|screen|feature|menu|module/.test(cat)) {
    return 'Features & Pages';
  }
  if (
    key === 'client_responsibilities' ||
    key === 'content_assets' ||
    /role|responsibilit|owner|stakeholder|content|asset/.test(cat)
  ) {
    return 'User Roles & Responsibilities';
  }
  if (
    key === 'technical_requirements' ||
    /tech|stack|framework|hosting|platform|database|api|integration|payment|auth/.test(cat)
  ) {
    return 'Technical Preferences';
  }
  if (
    key === 'dependencies' ||
    key === 'deadline' ||
    key === 'budget' ||
    /depend|constraint|deadline|timeline|budget|risk/.test(cat)
  ) {
    return 'Constraints & Dependencies';
  }
  if (
    key === 'visual_style' ||
    key === 'definition_of_done' ||
    /design|style|performance|security|accessibility|quality|done|acceptance|responsive|seo/.test(cat)
  ) {
    return 'Non-Functional Requirements';
  }
  return 'Functional Requirements';
}

function scopeClassificationLabel(c: ScopeClassification): string {
  switch (c) {
    case 'in_scope':
      return 'IN SCOPE';
    case 'out_of_scope':
      return 'OUT OF SCOPE';
    case 'needs_clarification':
      return 'NEEDS CLARIFICATION';
    case 'possible_conflict':
      return 'POSSIBLE CONFLICT';
  }
}

function deriveFinalChangeStatus(ch: ScopeChangeRequest): string {
  if (ch.clientApprovalStatus === 'approved') return 'Approved by Client & Integrated';
  if (ch.clientApprovalStatus === 'rejected') return 'Rejected by Client';
  if (ch.decision === 'rejected') return 'Rejected by Developer';
  if (ch.decision === 'accepted' && ch.clientApprovalStatus === 'pending') {
    return 'Developer Accepted — Awaiting Client Approval';
  }
  if (ch.decision === 'clarification_requested') return 'Clarification Requested';
  if (ch.decision === 'alternative_proposed') return 'Alternative Proposed';
  return 'Pending Developer Review';
}

function extractSafeUrls(brief: BriefRecord): Array<{ label: string; url: string }> {
  const found = new Map<string, string>();
  const urlRegex = /\bhttps?:\/\/[^\s"'<>()]+/gi;
  for (const msg of brief.messages ?? []) {
    const matches = msg.text.match(urlRegex) ?? [];
    for (const raw of matches) {
      const cleaned = raw.replace(/[.,;:!?]+$/, '');
      if (!found.has(cleaned) && found.size < 12) {
        found.set(cleaned, `Referenced in ${msg.label || 'client message'}`);
      }
    }
  }
  return Array.from(found.entries()).map(([url, label]) => ({ label, url }));
}

export interface BuildDocumentOptions {
  documentType: ExportDocumentType;
  versionNumber?: number;
  sections?: ExportSectionKey[];
  cover?: ExportCoverOverrides;
  exportedBy: string;
  trustReport?: TrustLabReport | null;
  nowIso?: string;
}

/**
 * Builds a complete, deterministic DocumentModel from the exact saved brief version.
 * Historical versions strictly read from version snapshots and never silently inject
 * newer requirements, deliverables, or approvals.
 */
export function buildDocumentModel(
  brief: BriefRecord,
  options: BuildDocumentOptions
): DocumentModel {
  const now = options.nowIso ?? new Date().toISOString();
  const warnings: string[] = [];
  const versions = brief.versions ?? [];
  const latestVersion = versions[versions.length - 1] ?? null;
  const latestVersionNumber = latestVersion?.versionNumber ?? Math.max(1, versions.length);

  const requestedVersionNumber =
    typeof options.versionNumber === 'number' && Number.isFinite(options.versionNumber)
      ? Math.trunc(options.versionNumber)
      : latestVersionNumber;

  const targetVersion =
    versions.find((v) => v.versionNumber === requestedVersionNumber) ?? null;

  if (!targetVersion && versions.length > 0) {
    throw new Error(`Version ${requestedVersionNumber} was not found for this project.`);
  }

  const resolvedVersionNumber = targetVersion?.versionNumber ?? 1;
  const resolvedVersionId =
    targetVersion?.versionId ??
    `ver_${brief.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6)}_v${resolvedVersionNumber}`;
  const isHistoricalVersion =
    Boolean(targetVersion) && resolvedVersionNumber < latestVersionNumber;

  // Strictly source requirements, deliverables, and sections from the selected version snapshot
  const snapshotItems: BriefItem[] = isHistoricalVersion
    ? (targetVersion?.itemsSnapshot ?? []).map((it) => ({ ...it }))
    : (targetVersion?.itemsSnapshot && targetVersion.itemsSnapshot.length > 0
        ? targetVersion.itemsSnapshot
        : brief.items ?? []
      ).map((it) => ({ ...it }));

  const snapshotDeliverables = isHistoricalVersion
    ? (targetVersion?.deliverablesSnapshot && targetVersion.deliverablesSnapshot.length > 0
        ? targetVersion.deliverablesSnapshot.map((d) => ({ ...d }))
        : resolveSnapshotDeliverables({ items: snapshotItems, deliverables: [] }))
    : resolveSnapshotDeliverables({
        items: snapshotItems,
        deliverables: brief.deliverables ?? targetVersion?.deliverablesSnapshot,
      });

  const baseSections = generateDefaultBriefSections({
    title: brief.title,
    items: snapshotItems,
    questions: brief.questions ?? [],
  });
  const snapshotSections = {
    ...baseSections,
    ...(isHistoricalVersion
      ? (targetVersion?.sectionsSnapshot ?? {})
      : {
          ...(brief.briefSections ?? {}),
          ...(targetVersion?.sectionsSnapshot && Object.keys(brief.briefSections ?? {}).length === 0
            ? targetVersion.sectionsSnapshot
            : {}),
        }),
  };

  if (snapshotItems.length === 0) {
    warnings.push('No requirements are recorded in this brief version yet.');
  }

  // Deduplicate & preserve valid requested sections
  const requestedSections =
    options.sections && options.sections.length > 0
      ? options.sections.filter((s): s is ExportSectionKey => ALL_EXPORT_SECTIONS.includes(s))
      : defaultSectionsForDocumentType(options.documentType);
  const sections: ExportSectionKey[] = Array.from(
    new Set(requestedSections.length > 0 ? requestedSections : defaultSectionsForDocumentType(options.documentType))
  );

  // Strict approval resolution tied to the exported version (NEVER show unapproved as approved)
  const matchingVerifiedApproval =
    (brief.verifiedApprovals ?? []).find(
      (a) => a.versionNumber === resolvedVersionNumber && a.verifiedByToken === true
    ) ?? null;
  const latestVerifiedApproval = (brief.verifiedApprovals ?? [])[0] ?? null;
  const baselineForVersion =
    (brief.approvedHistory ?? []).find((s) => s.versionNumber === resolvedVersionNumber) ?? null;
  const latestBaseline =
    (brief.approvedHistory ?? []).length > 0
      ? brief.approvedHistory![brief.approvedHistory!.length - 1]
      : null;

  const isVerifiedClientApproved = Boolean(matchingVerifiedApproval);
  const rawVersionStatus: ApprovalStatus = isHistoricalVersion
    ? targetVersion?.approvalStatusSnapshot ?? (isVerifiedClientApproved ? 'approved' : 'draft')
    : brief.approvalStatus ?? 'draft';

  // Ensure an unapproved project is NEVER displayed as approved
  const effectiveApprovalStatus: ApprovalStatus = isVerifiedClientApproved
    ? 'approved'
    : rawVersionStatus === 'approved' && !latestVerifiedApproval && !latestBaseline
      ? 'ready_for_review'
      : rawVersionStatus;

  const reapprovalRequired = Boolean(
    latestBaseline && resolvedVersionNumber !== latestBaseline.versionNumber && !isVerifiedClientApproved
  );

  const clientReviews = brief.clientReviews ?? {};
  const messagesById = new Map((brief.messages ?? []).map((m) => [m.id, m]));

  // Map requirement entries with full Phase 2 evidence & Phase 1 client feedback
  const requirements: DocumentRequirementEntry[] = snapshotItems.map((item) => {
    const status =
      item.evidenceStatus ??
      deriveEvidenceStatus({
        label: item.label,
        quoteVerified: item.quoteVerified,
        contradiction: item.contradiction,
      });
    const rev = clientReviews[item.id];
    const sourceMsg = item.sourceMessageId ? messagesById.get(item.sourceMessageId) : undefined;
    return {
      id: item.id,
      categoryKey: item.categoryKey,
      category: item.category,
      group: classifyRequirementGroup(item),
      title: item.title || item.category,
      description: item.description || item.value || 'To be confirmed',
      evidenceStatus: status,
      quoteVerified: Boolean(item.quoteVerified),
      sourceQuote: item.sourceQuote ?? null,
      sourceMessageId: item.sourceMessageId ?? null,
      originalClientMessage:
        item.originalClientMessage ?? sourceMsg?.text ?? null,
      verificationExplanation:
        item.verificationExplanation ?? item.confidenceExplanation ?? item.downgradeReason ?? null,
      confidenceScore:
        typeof item.confidenceScore === 'number' && Number.isFinite(item.confidenceScore)
          ? item.confidenceScore
          : null,
      vagueTerms: item.vagueTerms ?? [],
      missingInformation:
        item.missingInformation ??
        (status === 'MISSING'
          ? `No supporting client statement provided for ${item.category.toLowerCase()}.`
          : null),
      contradiction: item.contradiction ?? null,
      clientFeedbackStatus: rev?.status ?? null,
      clientFeedbackComment: rev?.comment || null,
      clientSuggestedWording: rev?.suggestedWording || null,
      developerResolution: rev?.developerResolution ?? null,
      developerResponse: rev?.developerResponse || null,
      isDeveloperEdited: Boolean(item.editedByUser),
      aiSuggested: Boolean(item.aiSuggested),
    };
  });

  const groupOrder: DocumentRequirementEntry['group'][] = [
    'Functional Requirements',
    'Features & Pages',
    'Non-Functional Requirements',
    'User Roles & Responsibilities',
    'Technical Preferences',
    'Constraints & Dependencies',
  ];
  const requirementGroups = groupOrder
    .map((group) => ({
      group,
      items: requirements.filter((r) => r.group === group),
    }))
    .filter((g) => g.items.length > 0);

  const confirmedCount = requirements.filter((r) => r.evidenceStatus === 'CONFIRMED').length;
  const unclearCount = requirements.filter((r) => r.evidenceStatus === 'UNCLEAR').length;
  const missingCount = requirements.filter((r) => r.evidenceStatus === 'MISSING').length;
  const conflictCount = requirements.filter((r) => r.evidenceStatus === 'CONFLICT').length;

  const verifiedQuotes = requirements.filter((r) => r.quoteVerified && r.sourceQuote);
  const unclearOrUnsupported = requirements.filter(
    (r) => r.evidenceStatus !== 'CONFIRMED' || !r.quoteVerified
  );
  const contradictions = requirements.filter(
    (r) => r.contradiction && !r.contradiction.resolved
  );

  // Planning: deliverables, confirmed budget/timeline ONLY if provided
  const deliverables: DocumentDeliverableEntry[] = snapshotDeliverables.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description || 'To be confirmed',
    completed: Boolean(d.completed),
    isUnresolved: Boolean(d.isUnresolved),
    clientDependency: d.clientDependency || 'None specified',
    notes: d.notes || '',
    isManual: Boolean(d.isManual),
  }));

  const budgetItem = snapshotItems.find((i) => i.categoryKey === 'budget');
  const timelineItem = snapshotItems.find((i) => i.categoryKey === 'deadline');
  const budget =
    budgetItem && budgetItem.label !== 'missing'
      ? {
          value: budgetItem.value,
          confirmed: budgetItem.label === 'confirmed' && Boolean(budgetItem.quoteVerified),
          sourceQuote: budgetItem.sourceQuote ?? null,
        }
      : null;
  const timeline =
    timelineItem && timelineItem.label !== 'missing'
      ? {
          value: timelineItem.value,
          confirmed: timelineItem.label === 'confirmed' && Boolean(timelineItem.quoteVerified),
          sourceQuote: timelineItem.sourceQuote ?? null,
        }
      : null;

  const depItem = snapshotItems.find((i) => i.categoryKey === 'dependencies');
  const dependencies = Array.from(
    new Set(
      [
        ...(depItem && depItem.label !== 'missing' ? [depItem.value] : []),
        ...deliverables
          .map((d) => d.clientDependency)
          .filter((dep) => dep && dep !== 'None' && dep !== 'None specified' && dep !== 'Client sign-off'),
      ].filter(Boolean)
    )
  );

  const missingInformation = requirements
    .filter((r) => r.evidenceStatus === 'MISSING')
    .map((r) => ({
      category: r.category,
      detail: r.missingInformation || 'Not yet provided by client.',
    }));

  // Clarifications & Client Feedback
  const itemById = new Map(snapshotItems.map((i) => [i.id, i]));
  const questionItems: DocumentClarificationEntry[] = (brief.questions ?? []).map((q) => {
    const rel = itemById.get(q.relatedItemId);
    const rev = rel ? clientReviews[rel.id] : undefined;
    const response =
      rel?.clientAnswer ||
      (rev && rev.comment ? rev.comment : null) ||
      null;
    const answered = Boolean(q.answered || rel?.clientAnswer);
    return {
      id: q.id,
      category: q.category,
      question: q.text,
      answered,
      clientResponse: response,
      status: answered ? 'answered' : 'unresolved',
      sourceQuote: rel?.quoteVerified ? rel.sourceQuote : null,
    };
  });

  const clientFeedbackEntries = Object.values(clientReviews).map((rev) => {
    const relItem = itemById.get(rev.targetId);
    const relChg = (brief.changeRequests ?? []).find((c) => c.id === rev.targetId);
    return {
      targetId: rev.targetId,
      targetLabel: relItem?.category ?? relChg?.requestedFeature ?? rev.targetId,
      status: rev.status,
      comment: rev.comment || '',
      suggestedWording: rev.suggestedWording ?? null,
      clientName: rev.clientName ?? null,
      developerResolution: rev.developerResolution ?? null,
      developerResponse: rev.developerResponse ?? null,
      updatedAt: rev.updatedAt,
    };
  });

  // Scope changes filtered strictly to project data — NEVER inventing estimates
  const rawChanges = (brief.changeRequests ?? []).filter((ch) =>
    isHistoricalVersion ? new Date(ch.createdAt).getTime() <= new Date(targetVersion!.createdAt).getTime() + 1000 : true
  );
  const scopeEntries: DocumentScopeChangeEntry[] = rawChanges.map((ch) => {
    const estimateApproved = Boolean(ch.impact?.estimateApprovedByDeveloper);
    return {
      id: ch.id,
      requestedFeature: ch.requestedFeature,
      incomingMessageText: ch.incomingMessageText,
      sourceQuote: ch.sourceQuote,
      quoteVerified: Boolean(ch.quoteVerified),
      classification: ch.classification,
      classificationLabel: scopeClassificationLabel(ch.classification),
      relatedApprovedCategory: ch.relatedApprovedCategory ?? null,
      relatedApprovedValue: ch.relatedApprovedValue ?? null,
      relatedApprovedQuote: ch.relatedApprovedQuote ?? null,
      differenceSummary:
        ch.differenceSummary || ch.reason || 'Compared against saved project baseline.',
      affectedDeliverables: ch.impact?.affectedDeliverables ?? [],
      newDeliverables: ch.impact?.newDeliverables ?? [],
      technicalDependencies: ch.impact?.technicalDependencies ?? [],
      developerEstimateApproved: estimateApproved,
      // Strict integrity rule: only include developer-approved estimates, never invent figures
      estimatedHours: estimateApproved ? (ch.impact?.estimatedHours ?? null) : null,
      estimatedCost: estimateApproved ? (ch.impact?.estimatedCost ?? null) : null,
      timelineAdjustment: estimateApproved ? (ch.impact?.timelineAdjustment ?? null) : null,
      developmentEffort: estimateApproved ? (ch.impact?.developmentEffort ?? null) : null,
      developerDecision: ch.decision,
      developerDecisionNote: ch.decisionNote ?? null,
      clientDecision: ch.clientApprovalStatus,
      clientDecisionBy: ch.clientDecisionBy ?? null,
      clientDecisionAt: ch.clientDecisionAt ?? null,
      clientDecisionNote: ch.clientDecisionNote ?? null,
      finalStatus: deriveFinalChangeStatus(ch),
      createdAt: ch.createdAt,
      acceptedVersionNumber: ch.acceptedVersionNumber ?? null,
    };
  });

  // Resolve active client name from overrides -> review links -> verified approval
  const clientName =
    options.cover?.clientName?.trim() ||
    matchingVerifiedApproval?.clientName ||
    latestVerifiedApproval?.clientName ||
    (brief.reviewLinks ?? []).find((l) => l.clientName)?.clientName ||
    null;

  const companyName = options.cover?.companyName?.trim() || null;
  const developerName = options.cover?.developerName?.trim() || options.exportedBy || null;

  // Resolve overview strictly from real saved data + optional cover overrides
  const overviewDescription =
    options.cover?.projectDescription?.trim() ||
    snapshotSections.projectOverview ||
    (requirements.find((r) => r.categoryKey === 'project_scope')?.description
      ? `Scope summary: ${requirements.find((r) => r.categoryKey === 'project_scope')!.description}`
      : 'Project overview not yet specified in the saved brief.');

  const goalsFromScope = snapshotItems
    .filter((i) => i.categoryKey === 'definition_of_done' && i.label !== 'missing')
    .map((i) => i.value)
    .join('; ');

  const aiTrustReport: TrustLabReport | null =
    sections.includes('ai_trust') || options.documentType === 'ai_trust_report'
      ? (options.trustReport ?? runTrustLabSuite())
      : null;

  const docId = `doc_${crypto.randomUUID().slice(0, 10)}`;
  const typeLabel = DOCUMENT_TYPE_LABELS[options.documentType] ?? 'Project Brief';
  const documentTitle = `${brief.title} — ${typeLabel} (v${resolvedVersionNumber})`;

  const approvalStatusLabel = formatApprovalStatusLabel(
    effectiveApprovalStatus,
    isVerifiedClientApproved
  );

  // Use baseline snapshot for version-pinned approval scope summary
  const activeBaseline = baselineForVersion ?? latestBaseline ?? null;
  const baselineScopeSummary = activeBaseline
    ? activeBaseline.items
        .filter((i) => i.label === 'confirmed')
        .map((i) => `${i.category}: ${i.value}`)
    : [];

  return {
    schemaVersion: '1.0',
    documentId: docId,
    documentType: options.documentType,
    documentTypeLabel: typeLabel,
    documentTitle,
    generatedAt: now,
    exportedBy: options.exportedBy,
    projectId: brief.id,
    projectTitle: brief.title,
    versionNumber: resolvedVersionNumber,
    versionId: resolvedVersionId,
    versionCreatedAt: targetVersion?.createdAt ?? brief.updatedAt ?? brief.createdAt,
    versionSummary: targetVersion?.summary ?? 'Saved brief snapshot.',
    isHistoricalVersion,
    latestVersionNumber,
    sections,
    cover: {
      projectName: brief.title,
      clientName,
      companyName,
      developerName,
      createdDate: now,
      versionNumber: resolvedVersionNumber,
      versionId: resolvedVersionId,
      approvalStatus: effectiveApprovalStatus,
      approvalStatusLabel,
      approvedVersionNumber:
        matchingVerifiedApproval?.versionNumber ??
        (isHistoricalVersion ? targetVersion?.approvedVersionSnapshot ?? null : activeBaseline?.versionNumber ?? null),
      isVerifiedClientApproved,
      documentReference: `${brief.id} · ${resolvedVersionId}`,
    },
    overview: {
      description: overviewDescription,
      businessObjectives: options.cover?.businessObjectives?.trim() || null,
      targetAudience: options.cover?.targetAudience?.trim() || null,
      projectGoals: options.cover?.projectGoals?.trim() || (goalsFromScope || null),
      sourceMessageCount: (brief.messages ?? []).length,
      totalRequirements: requirements.length,
      confirmedCount,
      unclearCount,
      missingCount,
      conflictCount,
    },
    requirements,
    requirementGroups,
    evidence: {
      verifiedQuotes,
      unclearOrUnsupported,
      contradictions,
      sourceMessages: (brief.messages ?? []).filter((m) =>
        isHistoricalVersion
          ? new Date(m.createdAt).getTime() <= new Date(targetVersion!.createdAt).getTime() + 1000
          : true
      ),
    },
    planning: {
      deliverables,
      confirmedDeliverablesCount: deliverables.filter((d) => !d.isUnresolved).length,
      unresolvedDeliverablesCount: deliverables.filter((d) => d.isUnresolved).length,
      budget,
      timeline,
      dependencies,
      missingInformation,
    },
    clarifications: {
      items: questionItems,
      answeredCount: questionItems.filter((q) => q.answered).length,
      unresolvedCount: questionItems.filter((q) => !q.answered).length,
      clientFeedbackEntries,
    },
    approval: {
      approvalStatus: effectiveApprovalStatus,
      approvalStatusLabel,
      isVerifiedClientApproved,
      approvedVersionNumber: matchingVerifiedApproval?.versionNumber ?? activeBaseline?.versionNumber ?? null,
      approvedVersionId: matchingVerifiedApproval?.versionId ?? activeBaseline?.versionId ?? null,
      approvalTimestamp: matchingVerifiedApproval?.approvedAt ?? activeBaseline?.approvedAt ?? null,
      approvedByName: matchingVerifiedApproval?.clientName ?? activeBaseline?.approvedBy ?? null,
      approvedByEmail: matchingVerifiedApproval?.clientEmail ?? null,
      approvalNote: matchingVerifiedApproval?.note ?? null,
      approvedRequirementsCount: confirmedCount,
      unresolvedAtApprovalCount:
        matchingVerifiedApproval?.unresolvedCountAtApproval ??
        unclearCount + missingCount + conflictCount,
      reapprovalRequired,
      distinctionNotice:
        'Client-confirmed requirements are backed by verbatim client quotations or token-verified client portal approvals. Developer edits and AI suggestions are explicitly labeled and never treated as client-approved.',
    },
    scopeChanges: {
      hasApprovedBaseline: Boolean(activeBaseline),
      baselineVersionNumber: activeBaseline?.versionNumber ?? null,
      baselineVersionId: activeBaseline?.versionId ?? null,
      baselineApprovedAt: activeBaseline?.approvedAt ?? null,
      baselineScopeSummary,
      entries: scopeEntries,
      counts: {
        total: scopeEntries.length,
        inScope: scopeEntries.filter((e) => e.classification === 'in_scope').length,
        outOfScope: scopeEntries.filter((e) => e.classification === 'out_of_scope').length,
        needsClarification: scopeEntries.filter((e) => e.classification === 'needs_clarification').length,
        possibleConflict: scopeEntries.filter((e) => e.classification === 'possible_conflict').length,
      },
    },
    aiTrustReport,
    links: extractSafeUrls(brief),
    warnings,
  };
}
