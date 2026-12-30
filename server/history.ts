import crypto from 'node:crypto';
import type {
  ActorRole,
  AuditEventType,
  BriefItem,
  BriefRecord,
  BriefVersion,
  DeliverableItem,
  EditableBriefSections,
  ProjectActivitySummary,
  ScopeTimelineEvent,
  ScopeTimelineStage,
  VersionChange,
  VersionComparisonDeliverableDiff,
  VersionComparisonRequirementDiff,
  VersionComparisonResult,
} from '../shared/types.js';
import {
  buildQuestionsFromItems,
  computeBriefContentHash,
  deriveEvidenceStatus,
  generateDefaultBriefSections,
  resolveSnapshotDeliverables,
  resolveSnapshotSections,
  sortBriefItems,
} from './verifier.js';

export { computeBriefContentHash, resolveSnapshotDeliverables, resolveSnapshotSections };

export function inferActorRole(
  actor: string | undefined,
  explicitRole?: ActorRole
): ActorRole {
  if (explicitRole) return explicitRole;
  const lower = (actor ?? '').toLowerCase();
  if (lower.startsWith('client:') || lower.includes('verified client portal') || lower.includes('client portal')) {
    return 'client';
  }
  if (lower.includes('ai extractor') || lower.includes('gemini')) {
    return 'ai_system';
  }
  if (
    lower.includes('verifier') ||
    lower.includes('verification') ||
    lower.includes('rule-based') ||
    lower.includes('baseline lock')
  ) {
    return 'verification_system';
  }
  return 'developer';
}

export function inferAuditEventType(stage: ScopeTimelineStage, title: string): AuditEventType {
  const lower = title.toLowerCase();
  if (stage === 'initial_request') return 'message_received';
  if (stage === 'brief_created') {
    if (lower.includes('project created')) return 'project_created';
    if (lower.includes('ai extraction')) return 'ai_extraction_completed';
    if (lower.includes('evidence verified')) return 'evidence_verified';
    return 'brief_version_created';
  }
  if (stage === 'version_restored') return 'version_restored';
  if (stage === 'document_exported') return 'document_exported';
  if (stage === 'requirement_change') {
    if (lower.includes('added')) return 'requirement_added';
    if (lower.includes('removed')) return 'requirement_removed';
    if (lower.includes('status') || lower.includes('verified') || lower.includes('resolved conflict')) {
      return 'requirement_status_changed';
    }
    return 'requirement_modified';
  }
  if (stage === 'scope_approved') {
    return lower.includes('client') || lower.includes('token-verified')
      ? 'client_brief_approved'
      : 'brief_version_created';
  }
  if (stage === 'baseline_updated') return 'scope_change_accepted';
  if (stage === 'change_requested' || stage === 'scope_analyzed' || stage === 'impact_reviewed' || stage === 'change_proposed' || stage === 'alternative_proposed') {
    return 'scope_change_requested';
  }
  if (stage === 'change_approved' || stage === 'client_change_approved') return 'scope_change_accepted';
  if (stage === 'change_rejected' || stage === 'client_change_rejected') return 'scope_change_rejected';
  if (stage === 'client_clarification' || stage === 'change_clarification') {
    return lower.includes('replied') || lower.includes('resolved')
      ? 'clarification_resolved'
      : 'developer_responded';
  }
  if (stage === 'client_review') {
    if (lower.includes('link generated') || lower.includes('link regenerated') || lower.includes('generated expiring') || lower.includes('revoked')) {
      return 'review_link_generated';
    }
    if (lower.includes('opened project')) return 'review_link_opened';
    if (lower.includes('developer')) return 'developer_responded';
    return 'client_feedback_submitted';
  }
  return 'brief_version_created';
}

export function buildVersionId(briefId: string, versionNumber: number): string {
  const shortId = briefId.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'brief';
  return `ver_${shortId}_v${versionNumber}`;
}

export function enrichVersionRecord(
  version: BriefVersion,
  brief: BriefRecord,
  previousVersion: BriefVersion | null
): BriefVersion {
  const itemsSnapshot =
    version.itemsSnapshot && version.itemsSnapshot.length > 0
      ? version.itemsSnapshot.map((it) => ({ ...it }))
      : brief.items.map((it) => ({ ...it }));
  const deliverablesSnapshot =
    version.deliverablesSnapshot && version.deliverablesSnapshot.length > 0
      ? version.deliverablesSnapshot.map((d) => ({ ...d }))
      : resolveSnapshotDeliverables({ items: itemsSnapshot, deliverables: brief.deliverables });
  const sectionsSnapshot =
    version.sectionsSnapshot && Object.keys(version.sectionsSnapshot).length > 0
      ? { ...version.sectionsSnapshot }
      : resolveSnapshotSections({
          title: brief.title,
          items: itemsSnapshot,
          questions: brief.questions,
          briefSections: brief.briefSections,
        });
  const versionId = version.versionId || buildVersionId(brief.id, version.versionNumber);
  const contentHash =
    version.contentHash ||
    computeBriefContentHash({
      title: brief.title,
      items: itemsSnapshot,
      deliverables: deliverablesSnapshot,
      questions: brief.questions,
      briefSections: sectionsSnapshot,
      approvedVersionNumber: version.approvedVersionSnapshot ?? brief.approvedVersionNumber ?? null,
    });

  return {
    ...version,
    versionId,
    projectId: version.projectId || brief.id,
    actor: version.actor || 'System',
    actorRole: inferActorRole(version.actor, version.actorRole),
    previousVersionId:
      version.previousVersionId !== undefined
        ? version.previousVersionId
        : previousVersion?.versionId ?? (previousVersion ? buildVersionId(brief.id, previousVersion.versionNumber) : null),
    previousVersionNumber:
      version.previousVersionNumber !== undefined
        ? version.previousVersionNumber
        : previousVersion?.versionNumber ?? null,
    restoredFromVersionNumber: version.restoredFromVersionNumber ?? null,
    contentHash,
    itemsSnapshot,
    deliverablesSnapshot,
    sectionsSnapshot,
    approvalStatusSnapshot: version.approvalStatusSnapshot ?? brief.approvalStatus ?? 'draft',
    approvedVersionSnapshot:
      version.approvedVersionSnapshot !== undefined
        ? version.approvedVersionSnapshot
        : brief.approvedVersionNumber ?? null,
  };
}

export function normalizeBriefVersionsAndAudit(brief: BriefRecord): BriefRecord {
  const normalizedVersions: BriefVersion[] = [];
  for (let i = 0; i < (brief.versions ?? []).length; i++) {
    const prev = i > 0 ? normalizedVersions[i - 1] : null;
    normalizedVersions.push(enrichVersionRecord(brief.versions[i], brief, prev));
  }

  let normalizedEvents: ScopeTimelineEvent[] = (brief.scopeEvents ?? []).map((ev) => ({
    ...ev,
    projectId: ev.projectId || brief.id,
    eventType: ev.eventType || inferAuditEventType(ev.stage, ev.title),
    description: ev.description || ev.afterText || ev.title,
    actor: ev.actor || ev.source || 'System',
    actorRole: inferActorRole(ev.actor || ev.source, ev.actorRole),
    actorVerified: ev.actorVerified ?? true,
    immutable: true,
    versionId:
      ev.versionId !== undefined
        ? ev.versionId
        : ev.versionNumber
          ? normalizedVersions.find((v) => v.versionNumber === ev.versionNumber)?.versionId ??
            buildVersionId(brief.id, ev.versionNumber)
          : null,
  }));

  // Ensure even newly created/legacy briefs have a clear project_created / initial audit baseline
  if (normalizedEvents.length === 0 && normalizedVersions.length > 0) {
    const v1 = normalizedVersions[0];
    normalizedEvents = [
      {
        id: `aud_init_${brief.id.slice(-6)}`,
        projectId: brief.id,
        eventType: 'project_created',
        stage: 'brief_created',
        title: `Project created: ${brief.title}`,
        description: v1.summary,
        timestamp: brief.createdAt,
        source: brief.analysisMode === 'gemini' ? 'Gemini + Verifier' : 'BriefReady Workspace',
        requirementAffected: 'Full project brief',
        beforeText: null,
        afterText: v1.summary,
        approvalStatus: (brief.approvalStatus ?? 'draft').replace(/_/g, ' '),
        versionNumber: v1.versionNumber,
        versionId: v1.versionId ?? buildVersionId(brief.id, v1.versionNumber),
        actor: v1.actor || 'System',
        actorRole: v1.actorRole ?? 'ai_system',
        actorVerified: true,
        immutable: true,
      },
    ];
  }

  return {
    ...brief,
    versions: normalizedVersions,
    scopeEvents: normalizedEvents,
  };
}

export interface AppendAuditParams {
  eventType: AuditEventType;
  stage: ScopeTimelineStage;
  title: string;
  description?: string;
  source: string;
  actor: string;
  actorRole: ActorRole; // Strictly assigned by server route/engine — never raw client payload
  actorVerified?: boolean;
  requirementAffected?: string;
  requirementId?: string | null;
  beforeText?: string | null;
  afterText?: string | null;
  approvalStatus?: string;
  versionNumber?: number;
  versionId?: string | null;
  changeRequestId?: string | null;
  dedupKey?: string;
}

/**
 * Append-only server-timestamped audit logger with consecutive duplicate suppression.
 */
export function appendAuditEvent(
  brief: BriefRecord,
  params: AppendAuditParams,
  serverTimestamp?: string
): ScopeTimelineEvent[] {
  const existing = brief.scopeEvents ?? [];
  const now = serverTimestamp ?? new Date().toISOString();

  if (params.dedupKey) {
    const duplicate = existing.some(
      (e) => e.dedupKey === params.dedupKey && Date.now() - new Date(e.timestamp).getTime() < 5 * 60 * 1000
    );
    if (duplicate) return existing;
  }

  const last = existing[existing.length - 1];
  if (
    last &&
    last.eventType === params.eventType &&
    last.title === params.title &&
    last.actor === params.actor &&
    last.afterText === (params.afterText ?? null) &&
    last.requirementId === (params.requirementId ?? null) &&
    Math.abs(new Date(now).getTime() - new Date(last.timestamp).getTime()) < 2000
  ) {
    return existing;
  }

  const versionId =
    params.versionId ??
    (params.versionNumber
      ? brief.versions.find((v) => v.versionNumber === params.versionNumber)?.versionId ??
        buildVersionId(brief.id, params.versionNumber)
      : null);

  const next: ScopeTimelineEvent = {
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    projectId: brief.id,
    eventType: params.eventType,
    stage: params.stage,
    title: params.title,
    description: params.description ?? params.afterText ?? params.title,
    timestamp: now,
    source: params.source,
    requirementAffected: params.requirementAffected ?? 'Full project brief',
    requirementId: params.requirementId ?? null,
    beforeText: params.beforeText ?? null,
    afterText: params.afterText ?? null,
    approvalStatus: params.approvalStatus ?? (brief.approvalStatus ?? 'draft').replace(/_/g, ' '),
    versionNumber: params.versionNumber,
    versionId,
    changeRequestId: params.changeRequestId ?? null,
    actor: params.actor,
    actorRole: params.actorRole,
    actorVerified: params.actorVerified ?? true,
    immutable: true,
    dedupKey: params.dedupKey,
  };

  return [...existing, next];
}

export function buildRequirementDiffChanges(
  prevItems: BriefItem[],
  nextItems: BriefItem[]
): VersionChange[] {
  const prevMap = new Map(prevItems.map((it) => [it.id, it]));
  const nextMap = new Map(nextItems.map((it) => [it.id, it]));
  const changes: VersionChange[] = [];

  for (const next of nextItems) {
    const prev = prevMap.get(next.id);
    if (!prev) {
      changes.push({
        itemId: next.id,
        category: next.category,
        previousLabel: 'missing',
        newLabel: next.label,
        previousValue: 'Not present',
        newValue: next.value,
        newQuote: next.sourceQuote,
        changeType: 'added',
      });
      continue;
    }

    const labelChanged = prev.label !== next.label;
    const valueChanged = prev.value !== next.value;
    const quoteChanged = (prev.sourceQuote ?? null) !== (next.sourceQuote ?? null);
    const conflictChanged =
      Boolean(prev.contradiction && !prev.contradiction.resolved) !==
      Boolean(next.contradiction && !next.contradiction.resolved);

    if (labelChanged || valueChanged || quoteChanged || conflictChanged) {
      let changeType: VersionChange['changeType'] = 'updated';
      if (next.contradiction && !next.contradiction.resolved) {
        changeType = 'contradiction';
      } else if (prev.label !== 'confirmed' && next.label === 'confirmed') {
        changeType = 'newly_confirmed';
      } else if (prev.label === 'missing' && next.label === 'unclear') {
        changeType = 'upgraded';
      } else if (prev.label === 'confirmed' && next.label !== 'confirmed') {
        changeType = 'downgraded';
      }
      changes.push({
        itemId: next.id,
        category: next.category,
        previousLabel: prev.label,
        newLabel: next.label,
        previousValue: prev.value,
        newValue: next.value,
        newQuote: next.sourceQuote,
        changeType,
      });
    }
  }

  for (const prev of prevItems) {
    if (!nextMap.has(prev.id)) {
      changes.push({
        itemId: prev.id,
        category: prev.category,
        previousLabel: prev.label,
        newLabel: 'missing',
        previousValue: prev.value,
        newValue: 'Removed',
        newQuote: null,
        changeType: 'downgraded',
      });
    }
  }

  return changes;
}

export interface AutoVersionParams {
  trigger: BriefVersion['trigger'];
  actor: string;
  actorRole: ActorRole;
  summary: string;
  forceIfBaselineChanged?: boolean;
  restoredFromVersionNumber?: number | null;
  changes?: VersionChange[];
  sourceLabel?: string;
}

/**
 * Automatically creates a new immutable BriefVersion when meaningful brief content changes.
 * Prevents duplicate versions when normalized content hash matches the latest version.
 */
export function maybeCreateAutoVersion(
  brief: BriefRecord,
  params: AutoVersionParams,
  nowIso?: string
): { brief: BriefRecord; versionCreated: boolean; version: BriefVersion } {
  const now = nowIso ?? new Date().toISOString();
  const versions = brief.versions ?? [];
  const latest = versions[versions.length - 1] ?? null;

  const nextHash = computeBriefContentHash(brief);
  const latestHash =
    latest?.contentHash ??
    (latest
      ? computeBriefContentHash({
          title: brief.title,
          items: latest.itemsSnapshot ?? [],
          deliverables: latest.deliverablesSnapshot,
          questions: brief.questions,
          briefSections: latest.sectionsSnapshot,
          approvedVersionNumber: latest.approvedVersionSnapshot ?? null,
        })
      : null);

  if (latest && latestHash === nextHash && !params.forceIfBaselineChanged) {
    return {
      brief,
      versionCreated: false,
      version: latest,
    };
  }

  const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
  const nextVersionId = buildVersionId(brief.id, nextVersionNumber);
  const prevItems = latest?.itemsSnapshot ?? [];
  const computedChanges = params.changes ?? buildRequirementDiffChanges(prevItems, brief.items);
  const deliverablesSnapshot = resolveSnapshotDeliverables(brief);
  const sectionsSnapshot = resolveSnapshotSections(brief);

  const newVersion: BriefVersion = {
    versionId: nextVersionId,
    versionNumber: nextVersionNumber,
    projectId: brief.id,
    createdAt: now,
    trigger: params.trigger,
    actor: params.actor,
    actorRole: params.actorRole,
    previousVersionId: latest?.versionId ?? (latest ? buildVersionId(brief.id, latest.versionNumber) : null),
    previousVersionNumber: latest?.versionNumber ?? null,
    restoredFromVersionNumber: params.restoredFromVersionNumber ?? null,
    contentHash: nextHash,
    changes: computedChanges,
    stillUnclearCategories: brief.items.filter((i) => i.label !== 'confirmed').map((i) => i.category),
    summary: params.summary,
    itemsSnapshot: brief.items.map((it) => ({ ...it })),
    deliverablesSnapshot,
    sectionsSnapshot,
    approvalStatusSnapshot: brief.approvalStatus ?? 'draft',
    approvedVersionSnapshot: brief.approvedVersionNumber ?? null,
  };

  const eventsWithVersion = appendAuditEvent(
    { ...brief, versions: [...versions, newVersion] },
    {
      eventType: params.trigger === 'restore' ? 'version_restored' : 'brief_version_created',
      stage: params.trigger === 'restore' ? 'version_restored' : 'brief_created',
      title:
        params.trigger === 'restore' && params.restoredFromVersionNumber
          ? `Restored v${params.restoredFromVersionNumber} as new Version ${nextVersionNumber}`
          : `Created brief Version ${nextVersionNumber}`,
      description: params.summary,
      source: params.sourceLabel ?? 'Automatic Version Engine',
      actor: params.actor,
      actorRole: params.actorRole,
      requirementAffected:
        computedChanges.length > 0
          ? computedChanges.map((c) => c.category).slice(0, 4).join(', ')
          : 'Full project brief',
      beforeText: latest ? `Version ${latest.versionNumber}` : null,
      afterText: `Version ${nextVersionNumber}: ${params.summary}`,
      approvalStatus: (brief.approvalStatus ?? 'draft').replace(/_/g, ' '),
      versionNumber: nextVersionNumber,
      versionId: nextVersionId,
    },
    now
  );

  return {
    brief: {
      ...brief,
      updatedAt: now,
      versions: [...versions, newVersion],
      scopeEvents: eventsWithVersion,
    },
    versionCreated: true,
    version: newVersion,
  };
}

function stableRequirementKey(item: BriefItem): string {
  // Use item.id when present in both, fallback to categoryKey for cross-branch clarity
  return item.categoryKey !== 'scope_change' && item.categoryKey !== 'other'
    ? item.categoryKey
    : `${item.categoryKey}:${item.id}`;
}

function normalizeDeliverableKey(d: DeliverableItem): string {
  return d.name.trim().toLowerCase();
}

function extractConfirmedTimelineFromVersion(ver: BriefVersion): string | null {
  const items = ver.itemsSnapshot ?? [];
  const deadline = items.find((i) => i.categoryKey === 'deadline' && i.label === 'confirmed' && i.quoteVerified);
  if (deadline) return deadline.value;
  return null;
}

function extractConfirmedBudgetFromVersion(ver: BriefVersion): string | null {
  const items = ver.itemsSnapshot ?? [];
  const budget = items.find((i) => i.categoryKey === 'budget' && i.label === 'confirmed' && i.quoteVerified);
  if (budget) return budget.value;
  return null;
}

/**
 * Produces a structured, deterministic side-by-side comparison between any two versions.
 */
export function compareBriefVersions(
  brief: BriefRecord,
  versionNumberA: number,
  versionNumberB: number
): VersionComparisonResult {
  const normalized = normalizeBriefVersionsAndAudit(brief);
  const vA = normalized.versions.find((v) => v.versionNumber === versionNumberA);
  const vB = normalized.versions.find((v) => v.versionNumber === versionNumberB);
  if (!vA || !vB) {
    throw new Error('Selected version was not found in this project.');
  }

  const itemsA = vA.itemsSnapshot ?? [];
  const itemsB = vB.itemsSnapshot ?? [];

  // Match first by ID, fallback to stable category key for non-custom checklist items
  const mapA = new Map<string, BriefItem>();
  for (const it of itemsA) mapA.set(stableRequirementKey(it), it);
  const mapB = new Map<string, BriefItem>();
  for (const it of itemsB) mapB.set(stableRequirementKey(it), it);

  const added: VersionComparisonRequirementDiff[] = [];
  const removed: VersionComparisonRequirementDiff[] = [];
  const modified: VersionComparisonRequirementDiff[] = [];
  const unchanged: VersionComparisonRequirementDiff[] = [];

  for (const [key, after] of mapB.entries()) {
    const before = mapA.get(key) ?? itemsA.find((a) => a.id === after.id) ?? null;
    if (!before) {
      added.push({
        key,
        category: after.category,
        changeType: 'added',
        before: null,
        after,
        valueChanged: true,
        quoteChanged: Boolean(after.sourceQuote),
        statusChanged: true,
      });
      continue;
    }

    const statusA =
      before.evidenceStatus ??
      deriveEvidenceStatus({
        label: before.label,
        quoteVerified: before.quoteVerified,
        contradiction: before.contradiction,
      });
    const statusB =
      after.evidenceStatus ??
      deriveEvidenceStatus({
        label: after.label,
        quoteVerified: after.quoteVerified,
        contradiction: after.contradiction,
      });

    const valueChanged = before.value.trim() !== after.value.trim();
    const quoteChanged = (before.sourceQuote ?? '').trim() !== (after.sourceQuote ?? '').trim();
    const statusChanged = statusA !== statusB || before.label !== after.label;

    if (valueChanged || quoteChanged || statusChanged) {
      modified.push({
        key,
        category: after.category,
        changeType: 'modified',
        before,
        after,
        valueChanged,
        quoteChanged,
        statusChanged,
      });
    } else {
      unchanged.push({
        key,
        category: after.category,
        changeType: 'unchanged',
        before,
        after,
        valueChanged: false,
        quoteChanged: false,
        statusChanged: false,
      });
    }
  }

  for (const [key, before] of mapA.entries()) {
    const stillPresent = mapB.has(key) || itemsB.some((b) => b.id === before.id);
    if (!stillPresent) {
      removed.push({
        key,
        category: before.category,
        changeType: 'removed',
        before,
        after: null,
        valueChanged: true,
        quoteChanged: Boolean(before.sourceQuote),
        statusChanged: true,
      });
    }
  }

  // Deliverables diff
  const delsA = vA.deliverablesSnapshot ?? resolveSnapshotDeliverables({ items: itemsA, deliverables: [] });
  const delsB = vB.deliverablesSnapshot ?? resolveSnapshotDeliverables({ items: itemsB, deliverables: [] });
  const delMapA = new Map(delsA.map((d) => [normalizeDeliverableKey(d), d]));
  const delMapB = new Map(delsB.map((d) => [normalizeDeliverableKey(d), d]));

  const delAdded: VersionComparisonDeliverableDiff[] = [];
  const delRemoved: VersionComparisonDeliverableDiff[] = [];
  const delModified: VersionComparisonDeliverableDiff[] = [];
  const delUnchanged: VersionComparisonDeliverableDiff[] = [];

  for (const [key, after] of delMapB.entries()) {
    const before = delMapA.get(key) ?? null;
    if (!before) {
      delAdded.push({ name: after.name, changeType: 'added', before: null, after });
    } else if (
      before.description !== after.description ||
      Boolean(before.completed) !== Boolean(after.completed) ||
      Boolean(before.isUnresolved) !== Boolean(after.isUnresolved) ||
      before.notes !== after.notes
    ) {
      delModified.push({ name: after.name, changeType: 'modified', before, after });
    } else {
      delUnchanged.push({ name: after.name, changeType: 'unchanged', before, after });
    }
  }
  for (const [key, before] of delMapA.entries()) {
    if (!delMapB.has(key)) {
      delRemoved.push({ name: before.name, changeType: 'removed', before, after: null });
    }
  }

  const beforeTimeline = extractConfirmedTimelineFromVersion(vA);
  const afterTimeline = extractConfirmedTimelineFromVersion(vB);
  const beforeBudget = extractConfirmedBudgetFromVersion(vA);
  const afterBudget = extractConfirmedBudgetFromVersion(vB);

  const deliverablesChanged = delAdded.length + delRemoved.length + delModified.length;

  return {
    projectId: brief.id,
    versionA: {
      versionNumber: vA.versionNumber,
      versionId: vA.versionId ?? buildVersionId(brief.id, vA.versionNumber),
      createdAt: vA.createdAt,
      actor: vA.actor ?? 'System',
      actorRole: vA.actorRole ?? 'developer',
      summary: vA.summary,
    },
    versionB: {
      versionNumber: vB.versionNumber,
      versionId: vB.versionId ?? buildVersionId(brief.id, vB.versionNumber),
      createdAt: vB.createdAt,
      actor: vB.actor ?? 'System',
      actorRole: vB.actorRole ?? 'developer',
      summary: vB.summary,
    },
    summaryCounts: {
      added: added.length,
      removed: removed.length,
      modified: modified.length,
      unchanged: unchanged.length,
      deliverablesChanged,
      totalChanges: added.length + removed.length + modified.length + deliverablesChanged,
    },
    added,
    removed,
    modified,
    unchanged,
    deliverables: {
      added: delAdded,
      removed: delRemoved,
      modified: delModified,
      unchanged: delUnchanged,
    },
    timelineDiff: {
      changed: (beforeTimeline ?? null) !== (afterTimeline ?? null),
      before: beforeTimeline,
      after: afterTimeline,
    },
    budgetDiff: {
      changed: (beforeBudget ?? null) !== (afterBudget ?? null),
      before: beforeBudget,
      after: afterBudget,
    },
  };
}

/**
 * Restores a project brief to a previous version by creating a NEW version.
 * Never deletes newer versions, never overwrites historical snapshots,
 * and never silently modifies an immutable approved baseline.
 */
export function restoreBriefToVersion(params: {
  brief: BriefRecord;
  targetVersionNumber: number;
  actorName: string;
  actorRole: ActorRole;
}): {
  brief: BriefRecord;
  restoredVersion: BriefVersion;
  requiresClientReapproval: boolean;
  revertedSummary: { added: number; removed: number; modified: number };
} {
  const normalized = normalizeBriefVersionsAndAudit(params.brief);
  const target = normalized.versions.find(
    (v) => v.versionNumber === params.targetVersionNumber
  );
  if (!target) {
    throw new Error(`Version ${params.targetVersionNumber} was not found.`);
  }
  if (!target.itemsSnapshot || target.itemsSnapshot.length === 0) {
    throw new Error(`Version ${params.targetVersionNumber} does not contain a restorable brief snapshot.`);
  }

  const latestVersion = normalized.versions[normalized.versions.length - 1];
  const diffPreview = compareBriefVersions(
    normalized,
    latestVersion.versionNumber,
    target.versionNumber
  );

  const now = new Date().toISOString();
  const restoredItems = sortBriefItems(target.itemsSnapshot.map((it) => ({ ...it })));
  const restoredQuestions = buildQuestionsFromItems(restoredItems, normalized.questions);
  const restoredDeliverables =
    target.deliverablesSnapshot && target.deliverablesSnapshot.length > 0
      ? target.deliverablesSnapshot.map((d) => ({ ...d }))
      : resolveSnapshotDeliverables({ items: restoredItems, deliverables: [] });
  const restoredSections =
    target.sectionsSnapshot && Object.keys(target.sectionsSnapshot).length > 0
      ? {
          ...generateDefaultBriefSections({
            title: normalized.title,
            items: restoredItems,
            questions: restoredQuestions,
          }),
          ...target.sectionsSnapshot,
        }
      : generateDefaultBriefSections({
          title: normalized.title,
          items: restoredItems,
          questions: restoredQuestions,
        });

  // Protect approved baseline: never mutate approvedHistory or approvedVersionNumber silently.
  const activeApproved =
    normalized.approvedVersionNumber && normalized.approvedHistory?.length
      ? normalized.approvedHistory.find((s) => s.versionNumber === normalized.approvedVersionNumber) ??
        normalized.approvedHistory[normalized.approvedHistory.length - 1]
      : null;

  let requiresClientReapproval = false;
  let nextApprovalStatus = normalized.approvalStatus ?? 'draft';

  if (activeApproved) {
    const restoredScopeHash = computeBriefContentHash({
      title: normalized.title,
      items: restoredItems,
      deliverables: restoredDeliverables,
      questions: restoredQuestions,
      briefSections: restoredSections,
      approvedVersionNumber: activeApproved.versionNumber,
    });
    const baselineHash = computeBriefContentHash({
      title: normalized.title,
      items: activeApproved.items,
      deliverables: activeApproved.deliverables,
      questions: buildQuestionsFromItems(activeApproved.items),
      briefSections: activeApproved.sections,
      approvedVersionNumber: activeApproved.versionNumber,
    });
    if (restoredScopeHash !== baselineHash) {
      requiresClientReapproval = true;
      nextApprovalStatus = 'ready_for_review';
    }
  }

  const candidateBrief: BriefRecord = {
    ...normalized,
    updatedAt: now,
    items: restoredItems,
    questions: restoredQuestions,
    deliverables: restoredDeliverables,
    briefSections: restoredSections,
    approvalStatus: nextApprovalStatus,
    // Keep approvedVersionNumber & approvedHistory immutable and untouched!
    approvedVersionNumber: normalized.approvedVersionNumber ?? null,
    approvedHistory: normalized.approvedHistory ?? [],
    ruleTrace: [
      {
        id: `tr_${crypto.randomUUID().slice(0, 8)}`,
        rule: 'user_edit',
        category: 'Version Restore',
        summary: `Restored Version ${target.versionNumber} snapshot`,
        detail: requiresClientReapproval
          ? `Created a new version from v${target.versionNumber}. Approved baseline v${normalized.approvedVersionNumber} was preserved; client re-approval is required for changes.`
          : `Created a new version from historical snapshot v${target.versionNumber} without deleting newer versions.`,
      },
      ...normalized.ruleTrace,
    ],
  };

  const versionResult = maybeCreateAutoVersion(
    candidateBrief,
    {
      trigger: 'restore',
      actor: params.actorName,
      actorRole: params.actorRole,
      restoredFromVersionNumber: target.versionNumber,
      forceIfBaselineChanged: true, // Explicit user-confirmed restore always creates a restorative version
      summary: `Restored content from Version ${target.versionNumber}${
        requiresClientReapproval
          ? ` (Approved baseline v${normalized.approvedVersionNumber} preserved; client re-approval required)`
          : ''
      }.`,
      sourceLabel: 'Version Restoration',
    },
    now
  );

  return {
    brief: versionResult.brief,
    restoredVersion: versionResult.version,
    requiresClientReapproval,
    revertedSummary: {
      added: diffPreview.summaryCounts.added,
      removed: diffPreview.summaryCounts.removed,
      modified: diffPreview.summaryCounts.modified,
    },
  };
}

export interface AuditFilterOptions {
  dateFrom?: string;
  dateTo?: string;
  actor?: string;
  actorRole?: ActorRole | '';
  eventType?: AuditEventType | '';
  projectId?: string;
  requirementId?: string;
  changeRequestId?: string;
  q?: string;
}

export function filterAuditEvents(
  events: ScopeTimelineEvent[],
  filters: AuditFilterOptions
): ScopeTimelineEvent[] {
  const fromMs = filters.dateFrom ? new Date(filters.dateFrom).getTime() : null;
  const toMs = filters.dateTo
    ? new Date(filters.dateTo.length === 10 ? `${filters.dateTo}T23:59:59.999Z` : filters.dateTo).getTime()
    : null;
  const actorQuery = filters.actor?.trim().toLowerCase() ?? '';
  const searchQuery = filters.q?.trim().toLowerCase() ?? '';

  return events.filter((ev) => {
    const ts = new Date(ev.timestamp).getTime();
    if (fromMs !== null && !Number.isNaN(fromMs) && ts < fromMs) return false;
    if (toMs !== null && !Number.isNaN(toMs) && ts > toMs) return false;
    if (filters.projectId && ev.projectId !== filters.projectId) return false;
    if (filters.actorRole && ev.actorRole !== filters.actorRole) return false;
    if (filters.eventType && ev.eventType !== filters.eventType) return false;
    if (actorQuery && !(ev.actor ?? '').toLowerCase().includes(actorQuery)) return false;
    if (filters.changeRequestId && ev.changeRequestId !== filters.changeRequestId) return false;
    if (filters.requirementId) {
      const reqNeedle = filters.requirementId.toLowerCase();
      const matchesId = (ev.requirementId ?? '').toLowerCase() === reqNeedle;
      const matchesLabel = (ev.requirementAffected ?? '').toLowerCase().includes(reqNeedle);
      if (!matchesId && !matchesLabel) return false;
    }
    if (searchQuery) {
      const haystack = [
        ev.title,
        ev.description ?? '',
        ev.actor ?? '',
        ev.actorRole ?? '',
        ev.eventType ?? '',
        ev.requirementAffected ?? '',
        ev.beforeText ?? '',
        ev.afterText ?? '',
        ev.versionId ?? '',
        ev.source ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchQuery)) return false;
    }
    return true;
  });
}

export function computeProjectActivitySummary(brief: BriefRecord): ProjectActivitySummary {
  const normalized = normalizeBriefVersionsAndAudit(brief);
  const events = normalized.scopeEvents ?? [];

  const totalRequirementChanges = events.filter(
    (e) =>
      e.eventType === 'requirement_added' ||
      e.eventType === 'requirement_modified' ||
      e.eventType === 'requirement_removed' ||
      e.eventType === 'requirement_status_changed' ||
      e.eventType === 'clarification_resolved'
  ).length;

  const totalClientInteractions = events.filter(
    (e) =>
      e.actorRole === 'client' ||
      e.eventType === 'review_link_opened' ||
      e.eventType === 'client_feedback_submitted' ||
      e.eventType === 'client_brief_approved'
  ).length;

  const totalScopeChanges = Math.max(
    (normalized.changeRequests ?? []).length,
    events.filter(
      (e) =>
        e.eventType === 'scope_change_requested' ||
        e.eventType === 'scope_change_accepted' ||
        e.eventType === 'scope_change_rejected'
    ).length
  );

  const latestEvent = [...events].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  )[0];

  return {
    projectId: normalized.id,
    projectTitle: normalized.title,
    totalProjectEvents: events.length,
    totalBriefVersions: normalized.versions.length,
    totalRequirementChanges,
    totalClientInteractions,
    totalScopeChanges,
    latestProjectActivity: latestEvent?.timestamp ?? normalized.updatedAt,
    currentApprovedBaselineVersion: normalized.approvedVersionNumber ?? null,
  };
}
