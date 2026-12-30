import type { BriefItem, BriefRecord, DeliverableItem } from '../../shared/types.js';

export interface ClarityDimension {
  key: 'scope' | 'timeline' | 'content' | 'design' | 'acceptance';
  label: string;
  score: number; // 0..100
  status: 'strong' | 'partial' | 'blocked';
  reason: string;
  relatedItemId: string | null;
}

export interface ClarityBlocker {
  id: string;
  category: string;
  itemId: string;
  reason: string;
  actionLabel: string;
  isConflict: boolean;
}

export interface ClarityReport {
  overall: number; // 0..100 internal heuristic
  dimensions: ClarityDimension[];
  blockers: ClarityBlocker[];
}

function itemScore(item: BriefItem | undefined): number {
  if (!item) return 0;
  if (item.contradiction && !item.contradiction.resolved) return 15;
  if (item.label === 'confirmed' && item.quoteVerified) return 100;
  if (item.label === 'confirmed') return 80;
  if (item.label === 'unclear') return 35;
  return 0;
}

function statusFromScore(score: number): 'strong' | 'partial' | 'blocked' {
  if (score >= 80) return 'strong';
  if (score >= 35) return 'partial';
  return 'blocked';
}

/**
 * Transparent internal clarity heuristic — NEVER inflated by unverified assumptions.
 */
export function computeClarityScore(brief: BriefRecord): ClarityReport {
  const byKey = (k: string) => brief.items.find((i) => i.categoryKey === k);

  const scopeItem = byKey('project_scope');
  const pagesItem = byKey('pages_features');
  const scopeScore = Math.round((itemScore(scopeItem) * 0.4) + (itemScore(pagesItem) * 0.6));

  const deadlineItem = byKey('deadline');
  const timelineScore = itemScore(deadlineItem);

  const contentItem = byKey('content_assets');
  const ownerItem = byKey('client_responsibilities');
  const contentScore = Math.round((itemScore(contentItem) * 0.65) + (itemScore(ownerItem) * 0.35));

  const designItem = byKey('visual_style');
  const designScore = itemScore(designItem);

  const doneItem = byKey('definition_of_done');
  const acceptanceScore = itemScore(doneItem);

  const describeItem = (it: BriefItem | undefined, fallback: string) => {
    if (!it) return fallback;
    if (it.contradiction && !it.contradiction.resolved) return 'Conflicting client statements';
    if (it.label === 'confirmed') return 'Backed by verified quote';
    if (it.label === 'unclear') return it.vagueTerms.length > 0 ? `Vague wording (${it.vagueTerms[0]})` : 'Needs clarification';
    return 'Missing — to be confirmed';
  };

  const dimensions: ClarityDimension[] = [
    {
      key: 'scope',
      label: 'Scope clarity',
      score: scopeScore,
      status: statusFromScore(scopeScore),
      reason:
        pagesItem?.contradiction && !pagesItem.contradiction.resolved
          ? 'Conflicting page scope'
          : describeItem(pagesItem ?? scopeItem, 'Not specified'),
      relatedItemId: pagesItem?.label !== 'confirmed' ? (pagesItem?.id ?? null) : (scopeItem?.id ?? null),
    },
    {
      key: 'timeline',
      label: 'Timeline clarity',
      score: timelineScore,
      status: statusFromScore(timelineScore),
      reason: describeItem(deadlineItem, 'No launch date'),
      relatedItemId: deadlineItem?.id ?? null,
    },
    {
      key: 'content',
      label: 'Content readiness',
      score: contentScore,
      status: statusFromScore(contentScore),
      reason: describeItem(contentItem, 'No content owner'),
      relatedItemId: contentItem?.id ?? null,
    },
    {
      key: 'design',
      label: 'Design clarity',
      score: designScore,
      status: statusFromScore(designScore),
      reason: describeItem(designItem, 'No references'),
      relatedItemId: designItem?.id ?? null,
    },
    {
      key: 'acceptance',
      label: 'Acceptance criteria',
      score: acceptanceScore,
      status: statusFromScore(acceptanceScore),
      reason: describeItem(doneItem, 'Undefined finish line'),
      relatedItemId: doneItem?.id ?? null,
    },
  ];

  // Weighted overall heuristic
  const overall = Math.round(
    scopeScore * 0.28 +
      timelineScore * 0.22 +
      contentScore * 0.2 +
      designScore * 0.15 +
      acceptanceScore * 0.15
  );

  // Build "What is blocking progress?" list
  const blockers: ClarityBlocker[] = [];
  for (const item of brief.items) {
    if (item.contradiction && !item.contradiction.resolved) {
      blockers.push({
        id: `blk_${item.id}`,
        category: item.category,
        itemId: item.id,
        reason: item.contradiction.explanation,
        actionLabel: 'Resolve conflict',
        isConflict: true,
      });
    }
  }
  for (const item of brief.items) {
    if (item.label === 'confirmed' || (item.contradiction && !item.contradiction.resolved)) continue;
    if (item.priority <= 2) {
      blockers.push({
        id: `blk_${item.id}`,
        category: item.category,
        itemId: item.id,
        reason:
          item.label === 'unclear'
            ? item.downgradeReason || 'Contains ambiguous client wording.'
            : 'Missing from the client message — still "To be confirmed".',
        actionLabel: item.label === 'unclear' ? 'Inspect proof' : 'Ask client',
        isConflict: false,
      });
    }
  }

  return { overall, dimensions, blockers: blockers.slice(0, 6) };
}

export function deriveDeliverablesFromBrief(brief: BriefRecord): DeliverableItem[] {
  if (brief.deliverables && brief.deliverables.length > 0) {
    return brief.deliverables;
  }
  return brief.items.map((item) => ({
    id: `del_${item.id}`,
    name: item.category,
    description: item.label === 'confirmed' ? item.value : 'Unresolved — to be confirmed with client',
    sourceItemId: item.id,
    sourceCategory: item.category,
    completed: false,
    clientDependency:
      item.categoryKey === 'content_assets'
        ? 'Client provides final copy & photos'
        : item.categoryKey === 'visual_style'
          ? 'Client shares 2 reference sites'
          : item.label === 'confirmed'
            ? 'Client sign-off'
            : 'Awaiting client answer',
    notes: item.sourceQuote ? `Evidence: "${item.sourceQuote}"` : '',
    isUnresolved: item.label !== 'confirmed',
  }));
}

export function whyQuestionMatters(categoryKey: string): string {
  switch (categoryKey) {
    case 'deadline':
      return 'Prevents rushing into an impossible launch schedule or missing a fixed event.';
    case 'pages_features':
      return 'Locks exact build scope before quoting so extra pages do not become unpaid rework.';
    case 'project_scope':
      return 'Aligns both sides on the actual outcome before writing any code.';
    case 'content_assets':
      return 'Avoids sitting idle waiting for missing text, prices, logos, or photos.';
    case 'definition_of_done':
      return 'Sets clear acceptance criteria so both sides know when final payment and launch happen.';
    case 'visual_style':
      return 'Replaces subjective words like "modern" or "premium" with shared visual references.';
    case 'client_responsibilities':
      return 'Names one decision-maker so approvals do not stall the project.';
    case 'technical_requirements':
      return 'Surprises with domains, hosting, or third-party integrations cost extra days if caught late.';
    case 'dependencies':
      return 'Identifies external approvals or vendors that could block launch.';
    case 'budget':
      return 'Confirms feasibility and prevents building beyond the client budget range.';
    default:
      return 'Removes hidden assumptions before development begins.';
  }
}

export function getSuggestedClientWording(questionText: string, category: string): string {
  return `Quick check on ${category.toLowerCase()}: ${questionText}`;
}
