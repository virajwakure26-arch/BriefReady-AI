import crypto from 'node:crypto';
import type {
  ApprovedSnapshot,
  BriefItem,
  BriefRecord,
  ChangeDecision,
  ChangeImpactAnalysis,
  ClientApprovalStatus,
  DeliverableItem,
  EditableBriefSections,
  RawScopeChangeCandidate,
  ScopeChangeAnalysisPayload,
  ScopeChangeRequest,
  ScopeClassification,
  ScopeTimelineEvent,
  ScopeTimelineStage,
} from '../shared/types.js';
import {
  buildVersionId,
  inferActorRole,
  inferAuditEventType,
} from './history.js';
import {
  buildQuestionsFromItems,
  buildVerifiedBrief,
  generateDefaultBriefSections,
  sortBriefItems,
} from './verifier.js';

export const DEFAULT_BAKERY_CHANGE_MESSAGE =
  'Can we also add online ordering, payment integration, customer accounts, and delivery tracking?';

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function findQuoteInText(quote: string, sourceText: string): { found: boolean; matchedText: string | null } {
  const cleanQuote = quote.trim().replace(/^["'\u201c\u201d]+|["'\u201c\u201d]+$/g, '');
  if (!cleanQuote || cleanQuote.length < 2) {
    return { found: false, matchedText: null };
  }
  const directIdx = sourceText.indexOf(cleanQuote);
  if (directIdx !== -1) {
    return { found: true, matchedText: sourceText.slice(directIdx, directIdx + cleanQuote.length) };
  }
  const lowerIdx = sourceText.toLowerCase().indexOf(cleanQuote.toLowerCase());
  if (lowerIdx !== -1) {
    return { found: true, matchedText: sourceText.slice(lowerIdx, lowerIdx + cleanQuote.length) };
  }
  const normSource = normalizeForMatch(sourceText);
  const normQuote = normalizeForMatch(cleanQuote);
  if (normQuote.length >= 3 && normSource.includes(normQuote)) {
    return { found: true, matchedText: cleanQuote };
  }
  return { found: false, matchedText: null };
}

function tokenizeKeywords(text: string): string[] {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'page', 'pages',
    'website', 'site', 'build', 'need', 'also', 'add', 'can', 'will', 'all',
    'your', 'our', 'into', 'like', 'make', 'more', 'some', 'want', 'have',
    'client', 'provides', 'include', 'included', 'feature', 'features',
  ]);
  return normalizeForMatch(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
}

export function getActiveApprovedSnapshot(brief: BriefRecord): ApprovedSnapshot | null {
  const history = brief.approvedHistory ?? [];
  if (history.length === 0) return null;
  if (brief.approvedVersionNumber) {
    const exact = history.find((s) => s.versionNumber === brief.approvedVersionNumber);
    if (exact) return exact;
  }
  return history[history.length - 1];
}

export function getApprovedScopeItems(brief: BriefRecord): BriefItem[] {
  const snapshot = getActiveApprovedSnapshot(brief);
  const sourceItems = snapshot ? snapshot.items : brief.items;
  return sourceItems.filter((item) => item.label === 'confirmed');
}

export function createApprovedSnapshot(
  brief: BriefRecord,
  label: string,
  versionNumber?: number,
  changeRequestId?: string,
  meta?: {
    approvedBy?: string;
    approvedByRole?: 'client' | 'developer' | 'both';
    approvedAt?: string;
  }
): ApprovedSnapshot {
  const nextVersionNum = versionNumber ?? brief.versions.length;
  const sections: EditableBriefSections = {
    ...generateDefaultBriefSections(brief),
    ...(brief.briefSections ?? {}),
  };
  const deliverables: DeliverableItem[] = (brief.deliverables ?? []).map((d) => ({ ...d }));
  const confirmedTimeline = brief.items.find((i) => i.categoryKey === 'deadline' && i.label === 'confirmed' && i.quoteVerified);
  const confirmedBudget = brief.items.find((i) => i.categoryKey === 'budget' && i.label === 'confirmed' && i.quoteVerified);

  return {
    versionNumber: nextVersionNum,
    versionId: `v${nextVersionNum}`,
    approvedAt: meta?.approvedAt ?? new Date().toISOString(),
    approvedBy: meta?.approvedBy ?? 'Developer',
    approvedByRole: meta?.approvedByRole ?? 'developer',
    label,
    // Strictly record timeline and budget only when explicitly confirmed with a verified quote
    timeline: confirmedTimeline ? confirmedTimeline.value : null,
    budget: confirmedBudget ? confirmedBudget.value : null,
    immutable: true,
    items: brief.items.map((it) => ({ ...it })),
    deliverables,
    sections,
    changeRequestId,
  };
}

export function recordScopeEvent(
  brief: BriefRecord,
  event: Omit<ScopeTimelineEvent, 'id' | 'timestamp'> & { timestamp?: string }
): ScopeTimelineEvent[] {
  const existing = brief.scopeEvents ?? [];
  const versionId =
    event.versionId ??
    (event.versionNumber ? buildVersionId(brief.id, event.versionNumber) : null);
  const next: ScopeTimelineEvent = {
    ...event,
    id: `sev_${crypto.randomUUID().slice(0, 8)}`,
    projectId: event.projectId ?? brief.id,
    eventType: event.eventType ?? inferAuditEventType(event.stage, event.title),
    description: event.description ?? event.afterText ?? event.title,
    actorRole: event.actorRole ?? inferActorRole(event.actor || event.source),
    actorVerified: event.actorVerified ?? true,
    immutable: true,
    versionId,
    timestamp: event.timestamp ?? new Date().toISOString(),
  };
  return [...existing, next];
}

function getQualitativeImpactTemplate(feature: string, approvedDeliverables: string[]): Partial<ChangeImpactAnalysis> {
  const lower = feature.toLowerCase();
  const baseAffected = approvedDeliverables.slice(0, 3);

  if (/online order|ordering|cart|checkout/.test(lower)) {
    return {
      newFunctionality: 'End-to-end online ordering workflow including item selection, modifiers/quantities, shopping cart, and order submission.',
      affectedDeliverables: baseAffected.filter((d) => /menu|home|responsive|contact/i.test(d)).length
        ? baseAffected.filter((d) => /menu|home|responsive|contact/i.test(d))
        : ['Menu page', 'Responsive design'],
      newDeliverables: [
        'Orderable product catalog & variant pricing',
        'Shopping cart & checkout flow',
        'Order confirmation screen & merchant notification email',
      ],
      technicalDependencies: [
        'Order storage backend or commerce platform',
        'Inventory / availability toggles',
        'Transactional email notification service',
      ],
      designImplications: [
        'Interactive cart drawer and mobile checkout screens',
        'Add-to-cart controls and modifier UI inside menu items',
      ],
      testingImplications: [
        'End-to-end order submission & validation tests',
        'Mobile checkout usability verification across viewports',
      ],
      clientResponsibilities: [
        'Provide exact prices, item options, taxes, and fulfillment rules',
        'Define store hours, pickup/delivery cutoffs, and order acceptance process',
      ],
    };
  }

  if (/payment|stripe|razorpay|paypal|checkout/.test(lower)) {
    return {
      newFunctionality: 'Secure third-party payment gateway integration for online transactions, receipts, and failed-payment handling.',
      affectedDeliverables: ['Checkout flow (new)', 'Responsive design'],
      newDeliverables: [
        'Payment gateway integration (hosted checkout or SDK)',
        'Webhook verification for paid/failed/refunded statuses',
        'Payment receipt confirmation state',
      ],
      technicalDependencies: [
        'Merchant account (e.g., Stripe, Razorpay, or PayPal)',
        'Server-side webhook secret handling & HTTPS enforcement',
        'PCI-compliant hosted payment fields',
      ],
      designImplications: [
        'Payment method selector, error recovery states, and receipt view',
        'Trust/refund policy placement near checkout CTA',
      ],
      testingImplications: [
        'Sandbox card success, decline, and duplicate-webhook tests',
        'Currency, tax, and rounding verification',
      ],
      clientResponsibilities: [
        'Create and verify merchant account & supply API keys securely',
        'Confirm refund, cancellation, and tax compliance rules',
      ],
    };
  }

  if (/account|login|signup|profile|customer portal/.test(lower)) {
    return {
      newFunctionality: 'Authenticated customer accounts with registration, login, password reset, saved details, and order history.',
      affectedDeliverables: baseAffected.length ? [baseAffected[0]] : ['Navigation header'],
      newDeliverables: [
        'Authentication flows (sign up, login, password reset)',
        'Customer profile & saved addresses view',
        'Past orders / account history screen',
      ],
      technicalDependencies: [
        'Authentication provider & session security',
        'Persistent user database schema & access control',
        'Privacy policy & account deletion flow',
      ],
      designImplications: [
        'Header account state and sign-in/profile screens',
        'Empty states and validation messaging on auth forms',
      ],
      testingImplications: [
        'Access control tests ensuring users see only their own data',
        'Password reset and session expiry verification',
      ],
      clientResponsibilities: [
        'Confirm required profile fields and login method preferences',
        'Supply privacy policy and terms of service copy',
      ],
    };
  }

  if (/delivery|tracking|dispatch|driver|status update/.test(lower)) {
    return {
      newFunctionality: 'Post-order delivery status tracking for customers and fulfillment status updates for staff.',
      affectedDeliverables: ['Order confirmation (new)', 'Responsive design'],
      newDeliverables: [
        'Order fulfillment status workflow (preparing, out for delivery, delivered)',
        'Customer tracking lookup / status page',
        'Staff status update interface or courier webhook sync',
      ],
      technicalDependencies: [
        'Fulfillment status backend or third-party courier API',
        'Optional SMS/email status notifications',
        'Delivery zone & ETA configuration',
      ],
      designImplications: [
        'Clear status progression tracker across desktop and mobile',
        'Staff dashboard or simplified status toggle controls',
      ],
      testingImplications: [
        'Status transition edge cases and notification timing checks',
        'Delayed/failed delivery fallback state verification',
      ],
      clientResponsibilities: [
        'Define delivery zones, fees, and carrier vs in-house workflow',
        'Assign staff responsible for updating live order statuses',
      ],
    };
  }

  if (/booking|reservation|appointment|calendar/.test(lower)) {
    return {
      newFunctionality: 'Interactive booking or reservation scheduling flow with availability and confirmation alerts.',
      affectedDeliverables: ['Contact page', 'Navigation header'],
      newDeliverables: [
        'Date/time availability selector & booking form',
        'Automated booking confirmation notification',
      ],
      technicalDependencies: [
        'Scheduling tool or calendar sync integration',
        'Conflict/double-booking prevention rules',
      ],
      designImplications: ['Booking modal or dedicated scheduling view'],
      testingImplications: ['Time-zone, capacity limit, and cancellation tests'],
      clientResponsibilities: ['Provide operating hours, lead time, and cancellation policy'],
    };
  }

  if (/blog|news|articles|cms|admin/.test(lower)) {
    return {
      newFunctionality: 'Content publishing or admin management workflow allowing non-technical updates.',
      affectedDeliverables: ['Site structure & navigation'],
      newDeliverables: ['CMS / admin interface', 'Listing & article detail templates'],
      technicalDependencies: ['Headless CMS or custom database-backed admin panel'],
      designImplications: ['Editorial reading layout and listing cards'],
      testingImplications: ['Content formatting, image crop, and draft/publish checks'],
      clientResponsibilities: ['Provide initial articles, categories, and editor accounts'],
    };
  }

  return {
    newFunctionality: `Additional requested capability: ${feature}`,
    affectedDeliverables: baseAffected.length ? baseAffected : ['To be reviewed against approved deliverables'],
    newDeliverables: [`New deliverable scoped for: ${feature}`],
    technicalDependencies: ['To be confirmed during technical review'],
    designImplications: ['To be confirmed after clarifying user flow'],
    testingImplications: ['Acceptance checks to be agreed before build'],
    clientResponsibilities: ['Confirm exact requirements, assets, and sign-off criteria'],
  };
}

function deriveTechnicalImpactLayers(feature: string): {
  potentialRisks: string[];
  backendImpact: string[];
  databaseImpact: string[];
} {
  const lower = feature.toLowerCase();
  if (/online order|ordering|cart|checkout/.test(lower)) {
    return {
      potentialRisks: [
        'Pricing, tax, or fulfillment rules changed mid-build can delay launch',
        'Incomplete menu item options may stall cart checkout testing',
      ],
      backendImpact: [
        'Order creation & validation API endpoints',
        'Transactional confirmation email trigger & merchant alerts',
      ],
      databaseImpact: [
        'New orders, order_items, and menu_variants tables/collections',
        'Audit timestamps for order status transitions',
      ],
    };
  }
  if (/payment|stripe|razorpay|paypal/.test(lower)) {
    return {
      potentialRisks: [
        'Merchant KYC / account approval delays outside engineering control',
        'Webhook replay or refund edge cases if not sandbox-tested thoroughly',
      ],
      backendImpact: [
        'Server-side payment session creation & signature verification',
        'Idempotent webhook handler for paid/failed/refunded events',
      ],
      databaseImpact: [
        'Payment transactions & webhook event log records (no raw card data)',
      ],
    };
  }
  if (/account|login|signup|profile|customer portal/.test(lower)) {
    return {
      potentialRisks: [
        'Added privacy, password-recovery, and data-access compliance scope',
        'Session security bugs expose customer personal information',
      ],
      backendImpact: [
        'Authentication middleware, login/logout, and password-reset endpoints',
        'Role and ownership authorization checks on every protected route',
      ],
      databaseImpact: [
        'Users, hashed credentials, session tokens, and saved address schema',
      ],
    };
  }
  if (/delivery|tracking|dispatch|driver/.test(lower)) {
    return {
      potentialRisks: [
        'Live status relies on staff discipline or external carrier API reliability',
        'Edge cases for cancelled, delayed, or partially fulfilled orders',
      ],
      backendImpact: [
        'Fulfillment status update endpoints & optional carrier webhook receiver',
        'Customer-facing tracking lookup endpoint',
      ],
      databaseImpact: [
        'Delivery status history log linked to order IDs',
      ],
    };
  }
  if (/booking|reservation|appointment|calendar/.test(lower)) {
    return {
      potentialRisks: [
        'Double-booking race conditions and time-zone mismatches',
      ],
      backendImpact: [
        'Availability query & reservation lock endpoints',
        'Confirmation / reminder notification triggers',
      ],
      databaseImpact: [
        'Reservations, operating hours, and blocked slots records',
      ],
    };
  }
  if (/blog|news|articles|cms|admin/.test(lower)) {
    return {
      potentialRisks: [
        'Editorial workflow and permission requirements may expand beyond initial scope',
      ],
      backendImpact: [
        'Authenticated CRUD endpoints for drafts, publishing, and media uploads',
      ],
      databaseImpact: [
        'Content entries, categories, and revision metadata storage',
      ],
    };
  }
  return {
    potentialRisks: ['Scope boundary and acceptance criteria need developer confirmation'],
    backendImpact: ['To be assessed during developer technical review'],
    databaseImpact: ['To be assessed during developer technical review'],
  };
}

export function buildSuggestedImpact(
  feature: string,
  classification: ScopeClassification,
  brief: BriefRecord,
  hints?: RawScopeChangeCandidate['impactHints']
): ChangeImpactAnalysis {
  const approvedDeliverableNames = (brief.deliverables ?? [])
    .filter((d) => !d.isUnresolved)
    .map((d) => d.name);

  if (classification === 'in_scope') {
    return {
      newFunctionality: hints?.newFunctionality ?? 'Already covered within the existing approved scope.',
      affectedDeliverables: hints?.affectedDeliverables ?? [],
      newDeliverables: [],
      technicalDependencies: hints?.technicalDependencies ?? [],
      designImplications: hints?.designImplications ?? [],
      testingImplications: hints?.testingImplications ?? [],
      clientResponsibilities: hints?.clientResponsibilities ?? [],
      potentialRisks: [],
      backendImpact: [],
      databaseImpact: [],
      developmentEffort: null,
      estimatedHours: null,
      estimatedCost: null,
      timelineAdjustment: null,
      notes: '',
      requiredApprovals: 'No additional scope approval needed.',
      reviewedByUser: false,
      reviewedAt: null,
      estimateApprovedByDeveloper: false,
      estimateApprovedAt: null,
    };
  }

  const template = getQualitativeImpactTemplate(feature, approvedDeliverableNames);
  const layers = deriveTechnicalImpactLayers(feature);
  return {
    newFunctionality: hints?.newFunctionality?.trim() || template.newFunctionality || feature,
    affectedDeliverables:
      hints?.affectedDeliverables?.length ? hints.affectedDeliverables : template.affectedDeliverables ?? [],
    newDeliverables:
      hints?.newDeliverables?.length ? hints.newDeliverables : template.newDeliverables ?? [],
    technicalDependencies:
      hints?.technicalDependencies?.length ? hints.technicalDependencies : template.technicalDependencies ?? [],
    designImplications:
      hints?.designImplications?.length ? hints.designImplications : template.designImplications ?? [],
    testingImplications:
      hints?.testingImplications?.length ? hints.testingImplications : template.testingImplications ?? [],
    clientResponsibilities:
      hints?.clientResponsibilities?.length ? hints.clientResponsibilities : template.clientResponsibilities ?? [],
    potentialRisks: layers.potentialRisks,
    backendImpact: layers.backendImpact,
    databaseImpact: layers.databaseImpact,
    // Strictly null until entered by the developer — never invent price, hours, or duration
    developmentEffort: null,
    estimatedHours: null,
    estimatedCost: null,
    timelineAdjustment: null,
    notes: '',
    requiredApprovals:
      classification === 'out_of_scope' || classification === 'possible_conflict'
        ? 'Developer estimate and explicit client sign-off required before updating the approved baseline.'
        : 'Client clarification needed before confirming scope and impact.',
    reviewedByUser: false,
    reviewedAt: null,
    estimateApprovedByDeveloper: false,
    estimateApprovedAt: null,
  };
}

function findBestApprovedItemMatch(
  feature: string,
  sourceQuote: string,
  approvedItems: BriefItem[]
): { item: BriefItem | null; score: number } {
  const queryTokens = new Set([...tokenizeKeywords(feature), ...tokenizeKeywords(sourceQuote)]);
  if (queryTokens.size === 0) return { item: null, score: 0 };

  let bestItem: BriefItem | null = null;
  let bestScore = 0;

  for (const item of approvedItems) {
    const itemTokens = tokenizeKeywords(`${item.category} ${item.value} ${item.sourceQuote ?? ''}`);
    if (itemTokens.length === 0) continue;
    let overlap = 0;
    for (const token of itemTokens) {
      if (queryTokens.has(token)) overlap += 1;
    }
    if (overlap > bestScore) {
      bestScore = overlap;
      bestItem = item;
    }
  }
  return { item: bestItem, score: bestScore };
}

function isExactInScopePhrase(phrase: string, approvedItems: BriefItem[]): BriefItem | null {
  const norm = normalizeForMatch(phrase);
  for (const item of approvedItems) {
    const combined = normalizeForMatch(`${item.value} ${item.sourceQuote ?? ''}`);
    if (
      (norm.includes('menu') && combined.includes('menu') && !/order|cart|checkout|online/.test(norm)) ||
      (norm.includes('contact page') && combined.includes('contact')) ||
      (norm.includes('contact form') && combined.includes('contact form')) ||
      (norm.includes('responsive') && combined.includes('responsive')) ||
      (norm.includes('mobile-friendly') && combined.includes('responsive')) ||
      (norm.includes('content and photos') && combined.includes('content') && combined.includes('photos'))
    ) {
      return item;
    }
  }
  return null;
}

function detectPageCountConflict(
  quote: string,
  approvedItems: BriefItem[]
): { item: BriefItem; explanation: string } | null {
  const lower = quote.toLowerCase();
  const asksSinglePage = /\b(single[- ]page|one[- ]page|1[- ]page|just one page)\b/.test(lower);
  if (!asksSinglePage) return null;

  const multiPageItem = approvedItems.find((item) => {
    const val = `${item.value} ${item.sourceQuote ?? ''}`.toLowerCase();
    return /\b(five[- ]page|5[- ]page|multi[- ]page|four[- ]page|three[- ]page|two[- ]page|menu and contact)\b/.test(val);
  });

  if (multiPageItem) {
    return {
      item: multiPageItem,
      explanation: `New request asks for a single-page site, which conflicts with the approved brief ("${multiPageItem.sourceQuote ?? multiPageItem.value}").`,
    };
  }
  return null;
}

export function analyzeScopeChangeRuleBased(
  brief: BriefRecord,
  messageText: string
): ScopeChangeAnalysisPayload {
  const lower = messageText.toLowerCase();
  const approvedItems = getApprovedScopeItems(brief);
  const candidates: RawScopeChangeCandidate[] = [];
  const seenFeatures = new Set<string>();

  const pushUnique = (cand: RawScopeChangeCandidate) => {
    const key = cand.requestedFeature.toLowerCase();
    if (seenFeatures.has(key)) return;
    seenFeatures.add(key);
    candidates.push(cand);
  };

  const matchPatterns: Array<{
    regex: RegExp;
    feature: string;
    defaultClass: ScopeClassification;
    reasonOut: string;
    reasonIn: string;
    question?: string;
    action: string;
  }> = [
    {
      regex: /\bonline ordering\b|\border online\b|\bshopping cart\b|\badd to cart\b|\bcart system\b/i,
      feature: 'Online ordering',
      defaultClass: 'out_of_scope',
      reasonOut: 'Online ordering is not listed in the approved website brief, which covers static showcase pages only.',
      reasonIn: 'Online ordering matches an approved requirement in the project brief.',
      action: 'Prepare Change Request with ordering impact estimate and get client approval before building.',
    },
    {
      regex: /\bpayment integration\b|\bonline payments?\b|\bpayment gateway\b|\bstripe\b|\brazorpay\b|\bpaypal\b/i,
      feature: 'Payment integration',
      defaultClass: 'out_of_scope',
      reasonOut: 'Payment processing and gateway setup are not included in the approved brief.',
      reasonIn: 'Payment integration matches an approved requirement in the project brief.',
      action: 'Document gateway dependencies, security/testing impact, and estimate before approving.',
    },
    {
      regex: /\bcustomer accounts?\b|\buser accounts?\b|\blogin\b|\bsign[- ]?up\b|\buser profiles?\b/i,
      feature: 'Customer accounts',
      defaultClass: 'out_of_scope',
      reasonOut: 'User authentication, profiles, and saved account history are new features beyond the approved brief.',
      reasonIn: 'Customer accounts match an approved requirement in the project brief.',
      action: 'Review authentication & data-privacy implications and request client approval as a scope addition.',
    },
    {
      regex: /\bdelivery tracking\b|\blive tracking\b|\border tracking\b|\btrack deliveries\b/i,
      feature: 'Delivery tracking',
      defaultClass: 'out_of_scope',
      reasonOut: 'Real-time order or delivery tracking is not part of the approved website scope.',
      reasonIn: 'Delivery tracking matches an approved requirement in the project brief.',
      action: 'Clarify carrier vs in-house workflow and estimate status-tracking build effort.',
    },
    {
      regex: /\b(single[- ]page|one[- ]page|1[- ]page|just one page)\b/i,
      feature: 'Single-page layout change',
      defaultClass: 'possible_conflict',
      reasonOut: 'Requests a single-page structure that may contradict the approved multi-page site.',
      reasonIn: 'Single-page layout aligns with the approved scope.',
      question: 'Should we replace the approved multi-page structure with a single scrolling page, or keep the separate menu and contact pages?',
      action: 'Confirm architecture change with the client before modifying navigation or page deliverables.',
    },
    {
      regex: /\bmultilingual\b|\bmultiple languages\b|\bhindi version\b|\btranslation\b/i,
      feature: 'Multilingual support',
      defaultClass: 'out_of_scope',
      reasonOut: 'Multi-language content switching and translated templates are not included in the approved brief.',
      reasonIn: 'Multilingual support is covered in the approved brief.',
      action: 'Clarify target languages and who provides translated copy, then issue an estimate.',
    },
    {
      regex: /\bbooking\b|\breservation\b|\btable booking\b|\bappointment scheduling\b/i,
      feature: 'Booking / reservation system',
      defaultClass: 'out_of_scope',
      reasonOut: 'Scheduling or table reservation workflows are outside the approved brief.',
      reasonIn: 'Booking functionality is covered in the approved brief.',
      action: 'Ask whether an embedded booking tool or custom flow is expected and estimate accordingly.',
    },
    {
      regex: /\bblog\b|\bnews section\b|\barticles\b/i,
      feature: 'Blog / news section',
      defaultClass: 'out_of_scope',
      reasonOut: 'A blog or editorial publishing section is not listed in the approved brief.',
      reasonIn: 'A blog section is covered in the approved brief.',
      action: 'Scope CMS/template requirements and propose a Change Request.',
    },
    {
      regex: /\badmin panel\b|\bcms\b|\bdashboard to edit\b/i,
      feature: 'Admin panel / CMS',
      defaultClass: 'out_of_scope',
      reasonOut: 'An administrative dashboard or CMS was not specified in the approved brief.',
      reasonIn: 'CMS/admin editing is already approved in the brief.',
      action: 'Clarify which content must be editable and estimate CMS setup.',
    },
    {
      regex: /\bmobile app\b|\bios app\b|\bandroid app\b/i,
      feature: 'Mobile app',
      defaultClass: 'out_of_scope',
      reasonOut: 'Native mobile apps are outside the approved web project scope.',
      reasonIn: 'Mobile app is covered in the approved brief.',
      action: 'Treat as a separate project phase or Change Request.',
    },
    {
      regex: /\bmenu page\b|\bmenu items?\b|\bmenu updates?\b/i,
      feature: 'Menu page',
      defaultClass: 'in_scope',
      reasonOut: 'Menu page is not listed in the approved brief.',
      reasonIn: 'Menu page is explicitly covered by the approved brief.',
      action: 'Confirm this refers to the display menu (not online ordering) and proceed within scope.',
    },
    {
      regex: /\bcontact page\b|\bcontact details?\b/i,
      feature: 'Contact page',
      defaultClass: 'in_scope',
      reasonOut: 'Contact page is not listed in the approved brief.',
      reasonIn: 'Contact page is explicitly covered by the approved brief.',
      action: 'No scope change required; confirm final contact details with client.',
    },
    {
      regex: /\bresponsive design\b|\bmobile[- ]friendly\b|\bworks? on mobile\b/i,
      feature: 'Responsive design',
      defaultClass: 'in_scope',
      reasonOut: 'Responsive design is not explicitly listed in the approved brief.',
      reasonIn: 'Responsive design is explicitly covered in the approved brief.',
      action: 'Already covered in approved scope; continue with standard mobile QA.',
    },
    {
      regex: /\b(small tweaks?|similar extras?|a few improvements?|make it pop|maybe add|more interactive|quick updates?)\b/i,
      feature: 'Unspecified enhancements',
      defaultClass: 'needs_clarification',
      reasonOut: 'This phrasing is ambiguous and could overlap existing work or introduce unbudgeted features.',
      reasonIn: 'Covered in approved brief.',
      question: 'Which specific changes or interactions do you have in mind so we can check if they are covered by the approved brief?',
      action: 'Request specific examples before deciding whether this is in or out of scope.',
    },
  ];

  for (const rule of matchPatterns) {
    const match = messageText.match(rule.regex);
    if (!match) continue;
    const rawQuote = match[0];

    // Prevent false "Menu page" in_scope match when user only asked for "online ordering"
    if (rule.feature === 'Menu page' && !/\bmenu\b/i.test(lower)) continue;

    const conflict = detectPageCountConflict(rawQuote, approvedItems);
    if (conflict) {
      pushUnique({
        requestedFeature: rule.feature,
        sourceQuote: rawQuote,
        proposedClassification: 'possible_conflict',
        relatedApprovedCategory: conflict.item.category,
        relatedApprovedQuote: conflict.item.sourceQuote,
        reason: conflict.explanation,
        confidence: 'high',
        suggestedAction: rule.action,
        clarificationQuestion: rule.question ?? 'Which direction should we follow for the final scope?',
      });
      continue;
    }

    const alreadyInBrief = isExactInScopePhrase(rawQuote, approvedItems);
    if (alreadyInBrief && rule.defaultClass !== 'needs_clarification') {
      pushUnique({
        requestedFeature: rule.feature,
        sourceQuote: rawQuote,
        proposedClassification: 'in_scope',
        relatedApprovedCategory: alreadyInBrief.category,
        relatedApprovedQuote: alreadyInBrief.sourceQuote,
        reason: rule.reasonIn,
        confidence: 'high',
        suggestedAction: rule.action,
      });
    } else if (rule.defaultClass === 'in_scope' && !alreadyInBrief) {
      pushUnique({
        requestedFeature: rule.feature,
        sourceQuote: rawQuote,
        proposedClassification: 'needs_clarification',
        reason: 'Could not verify this item verbatim in the approved brief — review boundary manually.',
        confidence: 'medium',
        uncertaintyNote: 'No exact match found in confirmed brief items.',
        suggestedAction: 'Confirm with the client whether this should be added to scope.',
        clarificationQuestion: `Should "${rule.feature}" be formally added to the approved project brief?`,
      });
    } else {
      pushUnique({
        requestedFeature: rule.feature,
        sourceQuote: rawQuote,
        proposedClassification: rule.defaultClass,
        reason: rule.reasonOut,
        confidence: rule.defaultClass === 'needs_clarification' ? 'low' : 'high',
        uncertaintyNote:
          rule.defaultClass === 'needs_clarification'
            ? 'Ambiguous wording requires client specification before estimating.'
            : null,
        suggestedAction: rule.action,
        clarificationQuestion: rule.question ?? null,
      });
    }
  }

  // Fallback: split clauses if no known keywords matched
  if (candidates.length === 0) {
    const clauses = messageText
      .split(/[,;\n.?!]+|\band\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 6)
      .slice(0, 5);

    for (const clause of clauses) {
      const conflict = detectPageCountConflict(clause, approvedItems);
      if (conflict) {
        pushUnique({
          requestedFeature: clause.slice(0, 48),
          sourceQuote: clause,
          proposedClassification: 'possible_conflict',
          relatedApprovedCategory: conflict.item.category,
          relatedApprovedQuote: conflict.item.sourceQuote,
          reason: conflict.explanation,
          confidence: 'medium',
          suggestedAction: 'Clarify conflict with client before changing approved scope.',
          clarificationQuestion: 'Should the new request replace the previously approved requirement?',
        });
        continue;
      }

      const match = findBestApprovedItemMatch(clause, clause, approvedItems);
      if (match.item && match.score >= 2) {
        pushUnique({
          requestedFeature: clause.slice(0, 48),
          sourceQuote: clause,
          proposedClassification: 'needs_clarification',
          relatedApprovedCategory: match.item.category,
          relatedApprovedQuote: match.item.sourceQuote,
          reason: `Overlaps with approved requirement "${match.item.category}". Confirm whether this is a minor refinement or new functionality.`,
          confidence: 'medium',
          uncertaintyNote: 'Partial keyword overlap detected; human review recommended.',
          suggestedAction: 'Ask the client for concrete details before classifying as in or out of scope.',
          clarificationQuestion: `Can you clarify exactly what "${clause}" entails relative to ${match.item.category}?`,
        });
      } else {
        pushUnique({
          requestedFeature: clause.slice(0, 48),
          sourceQuote: clause,
          proposedClassification: 'needs_clarification',
          reason: 'Rule-based fallback cannot confirm whether this request falls inside the approved brief without manual review.',
          confidence: 'low',
          uncertaintyNote: 'Unrecognized phrasing — not marked out of scope automatically.',
          suggestedAction: 'Review manually or analyze with Gemini to verify scope boundary.',
          clarificationQuestion: `Can you share more detail on "${clause}" and confirm if it is a new requirement?`,
        });
      }
    }
  }

  return {
    summary: `Analyzed ${candidates.length} requested ${candidates.length === 1 ? 'item' : 'items'} against the approved brief.`,
    changes: candidates,
  };
}

export function verifyAndClassifyChanges(
  brief: BriefRecord,
  incomingMessageId: string,
  incomingMessageText: string,
  payload: ScopeChangeAnalysisPayload
): { requests: ScopeChangeRequest[]; summary: string } {
  const activeSnapshot = getActiveApprovedSnapshot(brief);
  const approvedItems = getApprovedScopeItems(brief);
  const hasAnyApprovedScope = approvedItems.length > 0;
  const baselineVersionNumber = activeSnapshot?.versionNumber ?? brief.approvedVersionNumber ?? null;
  const baselineVersionId = baselineVersionNumber ? `v${baselineVersionNumber}` : null;
  const batchId = `batch_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const requests: ScopeChangeRequest[] = (payload.changes ?? []).slice(0, 12).map((cand) => {
    const rawQuote = (cand.sourceQuote ?? '').trim();
    const quoteCheck = findQuoteInText(rawQuote, incomingMessageText);
    const verifiedQuote = quoteCheck.found && quoteCheck.matchedText ? quoteCheck.matchedText : rawQuote || incomingMessageText.slice(0, 80);

    let classification: ScopeClassification = cand.proposedClassification ?? 'needs_clarification';
    let confidence: 'high' | 'medium' | 'low' = cand.confidence ?? (quoteCheck.found ? 'high' : 'low');
    let uncertaintyNote: string | null = cand.uncertaintyNote ?? null;
    let relatedApprovedItem: BriefItem | null = null;
    let reason = (cand.reason ?? '').trim();

    // Check deterministic contradiction against approved multi-page scope
    const conflict = detectPageCountConflict(verifiedQuote, approvedItems);
    if (conflict) {
      classification = 'possible_conflict';
      relatedApprovedItem = conflict.item;
      reason = conflict.explanation;
      confidence = 'high';
    }

    // Never assert something is out_of_scope if the brief itself has zero approved items yet
    if (!hasAnyApprovedScope && classification === 'out_of_scope') {
      classification = 'needs_clarification';
      confidence = 'low';
      uncertaintyNote = 'No approved baseline items exist yet — finalize or confirm the initial brief first.';
      reason = 'Cannot definitively mark this out of scope because no approved requirements are confirmed in the baseline yet.';
    }

    // If quote wasn't verbatim inside the incoming client message, downgrade confidence
    if (!quoteCheck.found) {
      confidence = 'low';
      uncertaintyNote = 'Exact quote could not be matched verbatim inside the pasted change request.';
      if (classification === 'in_scope') {
        classification = 'needs_clarification';
      }
    }

    // Link related approved requirement deterministically
    if (!relatedApprovedItem) {
      if (cand.relatedApprovedQuote) {
        relatedApprovedItem =
          approvedItems.find(
            (it) =>
              it.sourceQuote &&
              normalizeForMatch(it.sourceQuote) === normalizeForMatch(cand.relatedApprovedQuote!)
          ) ?? null;
      }
      if (!relatedApprovedItem && cand.relatedApprovedCategory) {
        relatedApprovedItem =
          approvedItems.find(
            (it) => normalizeForMatch(it.category) === normalizeForMatch(cand.relatedApprovedCategory!)
          ) ?? null;
      }
      if (!relatedApprovedItem) {
        const exactMatch = isExactInScopePhrase(verifiedQuote, approvedItems);
        if (exactMatch) {
          relatedApprovedItem = exactMatch;
        } else {
          const kwMatch = findBestApprovedItemMatch(cand.requestedFeature, verifiedQuote, approvedItems);
          if (kwMatch.item && kwMatch.score >= 1 && classification !== 'out_of_scope') {
            relatedApprovedItem = kwMatch.item;
          }
        }
      }
    }

    // Guardrail: never label `in_scope` without an actual matched approved brief item
    if (classification === 'in_scope' && !relatedApprovedItem) {
      classification = 'needs_clarification';
      confidence = 'medium';
      uncertaintyNote = 'No matching confirmed requirement found in the approved baseline.';
      reason = 'Could not link this request to an explicit approved item — verify before treating as in scope.';
    }

    const impact = buildSuggestedImpact(cand.requestedFeature, classification, brief, cand.impactHints);
    const defaultQuestion =
      classification === 'needs_clarification' || classification === 'possible_conflict'
        ? cand.clarificationQuestion ||
          `Can you clarify the expected scope for "${cand.requestedFeature}" so we can confirm whether it belongs in the approved baseline?`
        : null;

    const differenceSummary =
      classification === 'in_scope'
        ? `Matches approved ${relatedApprovedItem?.category ?? 'requirement'} — no net scope expansion.`
        : classification === 'possible_conflict'
          ? `Approved baseline specifies "${relatedApprovedItem?.value ?? 'existing requirement'}", while new request asks for "${verifiedQuote}".`
          : classification === 'out_of_scope'
            ? `Not present in approved baseline${baselineVersionId ? ` (${baselineVersionId})` : ''}; adds new deliverables and effort.`
            : `Insufficient detail to confirm whether this modifies approved scope${baselineVersionId ? ` (${baselineVersionId})` : ''}.`;

    return {
      id: `chg_${crypto.randomUUID().slice(0, 8)}`,
      batchId,
      incomingMessageId,
      incomingMessageText,
      requestedFeature: (cand.requestedFeature || 'Requested change').trim().slice(0, 120),
      sourceQuote: verifiedQuote,
      quoteVerified: quoteCheck.found,
      classification,
      relatedApprovedItemId: relatedApprovedItem?.id ?? null,
      relatedApprovedCategory: relatedApprovedItem?.category ?? cand.relatedApprovedCategory ?? null,
      relatedApprovedValue: relatedApprovedItem?.value ?? null,
      relatedApprovedQuote: relatedApprovedItem?.sourceQuote ?? cand.relatedApprovedQuote ?? null,
      baselineVersionNumber,
      baselineVersionId,
      differenceSummary,
      reason: reason || 'Compared against the approved brief boundary.',
      confidence,
      uncertaintyNote,
      suggestedAction:
        cand.suggestedAction ||
        (classification === 'out_of_scope'
          ? 'Review impact estimate, get developer approval, and send Change Request to client before building.'
          : classification === 'in_scope'
            ? 'Confirm with client and continue within approved scope.'
            : 'Ask clarifying questions before updating approved scope.'),
      clarificationQuestion: defaultQuestion,
      clarificationResponse: null,
      clarificationRespondedAt: null,
      clarificationHistory: [],
      impact,
      decision: 'pending',
      decisionNote: null,
      decidedBy: null,
      alternativeProposal: null,
      proposalStatus: 'draft',
      proposedVersionNumber: null,
      clientApprovalStatus: 'pending',
      clientDecisionBy: null,
      clientDecisionEmail: null,
      clientDecisionAt: null,
      clientDecisionNote: null,
      clientVerifiedByToken: false,
      decidedAt: null,
      acceptedVersionNumber: null,
      createdAt: now,
    };
  });

  return {
    requests,
    summary: payload.summary || `Classified ${requests.length} requested changes against the approved baseline.`,
  };
}

export interface ChangePatchInput {
  impact?: Partial<{
    newFunctionality: string;
    affectedDeliverables: string[];
    newDeliverables: string[];
    technicalDependencies: string[];
    designImplications: string[];
    testingImplications: string[];
    clientResponsibilities: string[];
    potentialRisks: string[];
    backendImpact: string[];
    databaseImpact: string[];
    developmentEffort: string | null;
    estimatedHours: string | null;
    estimatedCost: string | null;
    timelineAdjustment: string | null;
    notes: string;
    requiredApprovals: string;
    reviewedByUser: boolean;
    estimateApprovedByDeveloper: boolean;
  }>;
  decision?: ChangeDecision;
  decisionNote?: string | null;
  decidedBy?: string | null;
  alternativeProposal?: string | null;
  clientApprovalStatus?: ClientApprovalStatus;
  clarificationQuestion?: string | null;
  promoteBaseline?: boolean;
}

function commitChangeToApprovedBaseline(params: {
  brief: BriefRecord;
  change: ScopeChangeRequest;
  nextImpact: ChangeImpactAnalysis;
  nextItems: BriefItem[];
  nextDeliverables: DeliverableItem[];
  nextVersions: BriefRecord['versions'];
  nextQuestions: BriefRecord['questions'];
  nextApprovedHistory: ApprovedSnapshot[];
  nextScopeEvents: ScopeTimelineEvent[];
  nextRuleTrace: BriefRecord['ruleTrace'];
  actorName: string;
  approvedByRole: 'client' | 'developer' | 'both';
  decisionNote: string | null;
  now: string;
}): {
  nextItems: BriefItem[];
  nextDeliverables: DeliverableItem[];
  nextVersions: BriefRecord['versions'];
  nextQuestions: BriefRecord['questions'];
  nextApprovedHistory: ApprovedSnapshot[];
  nextApprovedVersionNumber: number;
  nextScopeEvents: ScopeTimelineEvent[];
  nextBriefSections: BriefRecord['briefSections'];
  nextRuleTrace: BriefRecord['ruleTrace'];
  committedVersionNumber: number;
} {
  const { brief, change, nextImpact, actorName, approvedByRole, decisionNote, now } = params;
  let nextApprovedHistory = [...params.nextApprovedHistory];

  if (nextApprovedHistory.length === 0) {
    nextApprovedHistory = [
      createApprovedSnapshot(
        brief,
        `Approved baseline v${brief.versions.length}`,
        brief.versions.length,
        undefined,
        { approvedBy: 'Baseline Lock', approvedByRole: 'both', approvedAt: brief.updatedAt }
      ),
    ];
  }

  const newItemId = `item_cr_${crypto.randomUUID().slice(0, 6)}`;
  const newItem: BriefItem = {
    id: newItemId,
    categoryKey: 'scope_change',
    category: `Approved Change: ${change.requestedFeature}`,
    value: change.requestedFeature,
    label: 'confirmed',
    evidenceStatus: 'CONFIRMED',
    sourceQuote: change.sourceQuote,
    sourceMessageId: change.incomingMessageId,
    originalClientMessage: change.incomingMessageText,
    quoteVerified: change.quoteVerified,
    downgradeReason: null,
    vagueTerms: [],
    question: null,
    clientAnswer: decisionNote || change.clientDecisionNote || null,
    contradiction: null,
    editedByUser: true,
    isChecklistGap: false,
    priority: 2,
    confidenceScore: change.quoteVerified ? 1 : 0.75,
    verificationExplanation: `Approved change request integrated into baseline (${actorName}).`,
  };

  const nextItems = sortBriefItems([...params.nextItems, newItem]);
  const nextQuestions = buildQuestionsFromItems(nextItems, params.nextQuestions);

  const deliverablesToAdd =
    nextImpact.newDeliverables.length > 0 ? nextImpact.newDeliverables : [change.requestedFeature];
  const addedDeliverables: DeliverableItem[] = deliverablesToAdd.map((name) => ({
    id: `del_cr_${crypto.randomUUID().slice(0, 6)}`,
    name,
    description: `Added via approved Change Request: ${change.requestedFeature}`,
    sourceItemId: newItemId,
    sourceCategory: 'Approved Change Request',
    completed: false,
    clientDependency: nextImpact.clientResponsibilities[0] ?? 'Client approval recorded',
    notes: [
      nextImpact.developmentEffort ? `Effort: ${nextImpact.developmentEffort}` : null,
      nextImpact.estimatedHours ? `Hours: ${nextImpact.estimatedHours}` : null,
      nextImpact.estimatedCost ? `Cost: ${nextImpact.estimatedCost}` : null,
      nextImpact.timelineAdjustment ? `Timeline: ${nextImpact.timelineAdjustment}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    isUnresolved: false,
    isManual: false,
  }));
  const nextDeliverables = [...params.nextDeliverables, ...addedDeliverables];

  const prevLatestVer = params.nextVersions[params.nextVersions.length - 1];
  const newVersionNumber = (prevLatestVer?.versionNumber ?? params.nextVersions.length) + 1;
  const newVersionId = buildVersionId(brief.id, newVersionNumber);
  const estimateSuffix = [
    nextImpact.developmentEffort,
    nextImpact.estimatedHours,
    nextImpact.estimatedCost,
    nextImpact.timelineAdjustment,
  ]
    .filter(Boolean)
    .join(' · ');

  const nextVersions = [
    ...params.nextVersions,
    {
      versionId: newVersionId,
      versionNumber: newVersionNumber,
      projectId: brief.id,
      createdAt: now,
      trigger: 'scope_change' as const,
      actor: actorName,
      actorRole: approvedByRole === 'client' ? ('client' as const) : ('developer' as const),
      previousVersionId: prevLatestVer?.versionId ?? (prevLatestVer ? buildVersionId(brief.id, prevLatestVer.versionNumber) : null),
      previousVersionNumber: prevLatestVer?.versionNumber ?? null,
      changes: [
        {
          itemId: newItemId,
          category: 'Scope change',
          previousLabel: 'missing' as const,
          newLabel: 'confirmed' as const,
          previousValue: change.relatedApprovedCategory
            ? `Excluded from ${change.relatedApprovedCategory}`
            : 'Outside approved baseline',
          newValue: change.requestedFeature,
          newQuote: change.sourceQuote,
          changeType: 'added' as const,
        },
      ],
      summary: `Baseline v${newVersionNumber}: approved "${change.requestedFeature}"${estimateSuffix ? ` (${estimateSuffix})` : ''}. Previous baseline preserved.`,
      itemsSnapshot: nextItems.map((it) => ({ ...it })),
      deliverablesSnapshot: nextDeliverables.map((d) => ({ ...d })),
      approvedVersionSnapshot: newVersionNumber,
    },
  ];

  const tempBrief: BriefRecord = {
    ...brief,
    items: nextItems,
    deliverables: nextDeliverables,
    questions: nextQuestions,
    versions: nextVersions,
  };
  const updatedSections = generateDefaultBriefSections(tempBrief);
  const nextBriefSections = {
    ...updatedSections,
    ...(brief.briefSections ?? {}),
    confirmedScope: `${(brief.briefSections?.confirmedScope ?? updatedSections.confirmedScope).trim()}\n- ${change.requestedFeature} [Approved Change v${newVersionNumber}]`.trim(),
    deliverables: `${(brief.briefSections?.deliverables ?? updatedSections.deliverables).trim()}\n${addedDeliverables.map((d) => `- ${d.name}`).join('\n')}`.trim(),
  };
  tempBrief.briefSections = nextBriefSections;
  nextVersions[nextVersions.length - 1].sectionsSnapshot = { ...nextBriefSections };

  nextApprovedHistory = [
    ...nextApprovedHistory,
    createApprovedSnapshot(
      tempBrief,
      `Approved Baseline v${newVersionNumber} (+ ${change.requestedFeature})`,
      newVersionNumber,
      change.id,
      { approvedBy: actorName, approvedByRole, approvedAt: now }
    ),
  ];

  const nextRuleTrace = [
    {
      id: `tr_${crypto.randomUUID().slice(0, 8)}`,
      rule: 'user_edit' as const,
      category: 'Scope Guard',
      summary: `Committed change to baseline v${newVersionNumber}: ${change.requestedFeature}`,
      detail: `Preserved ${nextApprovedHistory.length - 1} prior baseline snapshot(s) before committing v${newVersionNumber}.`,
    },
    ...params.nextRuleTrace,
  ];

  const nextScopeEvents = recordScopeEvent(
    { ...brief, scopeEvents: params.nextScopeEvents },
    {
      stage: 'baseline_updated',
      title: `Approved baseline updated to v${newVersionNumber}: ${change.requestedFeature}`,
      source: 'Immutable Baseline Ledger',
      actor: actorName,
      requirementAffected: change.requestedFeature,
      beforeText: change.baselineVersionId ? `Baseline ${change.baselineVersionId}` : 'Previous baseline',
      afterText: `Baseline v${newVersionNumber}${estimateSuffix ? ` · ${estimateSuffix}` : ''}`,
      approvalStatus: 'Baseline updated',
      versionNumber: newVersionNumber,
      changeRequestId: change.id,
    }
  );

  return {
    nextItems,
    nextDeliverables,
    nextVersions,
    nextQuestions,
    nextApprovedHistory,
    nextApprovedVersionNumber: newVersionNumber,
    nextScopeEvents,
    nextBriefSections,
    nextRuleTrace,
    committedVersionNumber: newVersionNumber,
  };
}

export function applyChangePatch(
  brief: BriefRecord,
  changeId: string,
  patch: ChangePatchInput
): BriefRecord {
  const existingChanges = brief.changeRequests ?? [];
  const idx = existingChanges.findIndex((c) => c.id === changeId);
  if (idx === -1) {
    throw new Error('Change request not found.');
  }

  const now = new Date().toISOString();
  const prev = existingChanges[idx];

  let nextImpact: ChangeImpactAnalysis = { ...prev.impact };
  let impactJustReviewed = false;

  if (patch.impact) {
    const cleanStr = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim().slice(0, 200);
      return t.length > 0 ? t : null;
    };
    const cleanArr = (v: unknown, fallback: string[]): string[] =>
      Array.isArray(v)
        ? v.map((x) => (typeof x === 'string' ? x.trim().slice(0, 180) : '')).filter(Boolean).slice(0, 16)
        : fallback;

    const hasNumericEstimate = Boolean(
      (patch.impact.developmentEffort !== undefined
        ? cleanStr(patch.impact.developmentEffort)
        : nextImpact.developmentEffort) ||
        (patch.impact.estimatedHours !== undefined ? cleanStr(patch.impact.estimatedHours) : nextImpact.estimatedHours) ||
        (patch.impact.estimatedCost !== undefined ? cleanStr(patch.impact.estimatedCost) : nextImpact.estimatedCost) ||
        (patch.impact.timelineAdjustment !== undefined
          ? cleanStr(patch.impact.timelineAdjustment)
          : nextImpact.timelineAdjustment)
    );

    const approveEst =
      patch.impact.estimateApprovedByDeveloper !== undefined
        ? Boolean(patch.impact.estimateApprovedByDeveloper)
        : Boolean(nextImpact.estimateApprovedByDeveloper);

    nextImpact = {
      ...nextImpact,
      newFunctionality:
        typeof patch.impact.newFunctionality === 'string'
          ? patch.impact.newFunctionality.trim().slice(0, 500)
          : nextImpact.newFunctionality,
      affectedDeliverables: cleanArr(patch.impact.affectedDeliverables, nextImpact.affectedDeliverables),
      newDeliverables: cleanArr(patch.impact.newDeliverables, nextImpact.newDeliverables),
      technicalDependencies: cleanArr(patch.impact.technicalDependencies, nextImpact.technicalDependencies),
      designImplications: cleanArr(patch.impact.designImplications, nextImpact.designImplications),
      testingImplications: cleanArr(patch.impact.testingImplications, nextImpact.testingImplications),
      clientResponsibilities: cleanArr(patch.impact.clientResponsibilities, nextImpact.clientResponsibilities),
      potentialRisks: cleanArr(patch.impact.potentialRisks, nextImpact.potentialRisks ?? []),
      backendImpact: cleanArr(patch.impact.backendImpact, nextImpact.backendImpact ?? []),
      databaseImpact: cleanArr(patch.impact.databaseImpact, nextImpact.databaseImpact ?? []),
      developmentEffort:
        patch.impact.developmentEffort !== undefined
          ? cleanStr(patch.impact.developmentEffort)
          : nextImpact.developmentEffort ?? null,
      estimatedHours:
        patch.impact.estimatedHours !== undefined ? cleanStr(patch.impact.estimatedHours) : nextImpact.estimatedHours,
      estimatedCost:
        patch.impact.estimatedCost !== undefined ? cleanStr(patch.impact.estimatedCost) : nextImpact.estimatedCost,
      timelineAdjustment:
        patch.impact.timelineAdjustment !== undefined
          ? cleanStr(patch.impact.timelineAdjustment)
          : nextImpact.timelineAdjustment,
      notes: typeof patch.impact.notes === 'string' ? patch.impact.notes.trim().slice(0, 1000) : nextImpact.notes,
      requiredApprovals:
        typeof patch.impact.requiredApprovals === 'string'
          ? patch.impact.requiredApprovals.trim().slice(0, 300)
          : nextImpact.requiredApprovals,
      reviewedByUser:
        patch.impact.reviewedByUser !== undefined
          ? Boolean(patch.impact.reviewedByUser)
          : Boolean(hasNumericEstimate || nextImpact.reviewedByUser),
      reviewedAt: now,
      estimateApprovedByDeveloper: approveEst,
      estimateApprovedAt: approveEst ? (nextImpact.estimateApprovedAt ?? now) : null,
    };
    impactJustReviewed = true;
  }

  const nextDecision: ChangeDecision = patch.decision ?? prev.decision;
  const nextDecisionNote =
    patch.decisionNote !== undefined
      ? (typeof patch.decisionNote === 'string' ? patch.decisionNote.trim().slice(0, 600) || null : null)
      : prev.decisionNote;
  const nextDecidedBy =
    typeof patch.decidedBy === 'string' && patch.decidedBy.trim()
      ? patch.decidedBy.trim().slice(0, 80)
      : prev.decidedBy ?? 'Developer';
  const nextAlternative =
    patch.alternativeProposal !== undefined
      ? (typeof patch.alternativeProposal === 'string'
          ? patch.alternativeProposal.trim().slice(0, 600) || null
          : null)
      : prev.alternativeProposal;
  const nextClientApproval: ClientApprovalStatus = patch.clientApprovalStatus ?? prev.clientApprovalStatus;
  const nextClarificationQuestion =
    patch.clarificationQuestion !== undefined
      ? (typeof patch.clarificationQuestion === 'string'
          ? patch.clarificationQuestion.trim().slice(0, 400) || null
          : null)
      : prev.clarificationQuestion;

  if (nextDecision === 'rejected' && prev.decision !== 'rejected' && !nextDecisionNote) {
    throw new Error('A clear rejection reason is required before rejecting a scope change.');
  }

  let nextItems = [...brief.items];
  let nextDeliverables = [...(brief.deliverables ?? [])];
  let nextVersions = [...brief.versions];
  let nextQuestions = [...brief.questions];
  let nextApprovedHistory = [...(brief.approvedHistory ?? [])];
  let nextApprovedVersionNumber = brief.approvedVersionNumber ?? null;
  let nextScopeEvents = [...(brief.scopeEvents ?? [])];
  let nextBriefSections = brief.briefSections ? { ...brief.briefSections } : undefined;
  let nextAcceptedVersionNumber = prev.acceptedVersionNumber;
  let nextProposedVersionNumber = prev.proposedVersionNumber ?? null;
  let nextProposalStatus = prev.proposalStatus ?? 'draft';
  let nextDecidedAt = prev.decidedAt;
  let nextRuleTrace = [...brief.ruleTrace];
  let nextClarificationHistory = [...(prev.clarificationHistory ?? [])];

  const decisionChangedToAccept = nextDecision === 'accepted' && prev.decision !== 'accepted';
  const decisionChangedToReject = nextDecision === 'rejected' && prev.decision !== 'rejected';
  const decisionChangedToClarify =
    nextDecision === 'clarification_requested' && prev.decision !== 'clarification_requested';
  const decisionChangedToAlt =
    nextDecision === 'alternative_proposed' && prev.decision !== 'alternative_proposed';

  if (impactJustReviewed && !decisionChangedToAccept && !decisionChangedToReject && !decisionChangedToClarify && !decisionChangedToAlt) {
    const estimateSummary = [
      nextImpact.developmentEffort ? `Effort: ${nextImpact.developmentEffort}` : null,
      nextImpact.estimatedHours ? `${nextImpact.estimatedHours}` : null,
      nextImpact.estimatedCost ? `${nextImpact.estimatedCost}` : null,
      nextImpact.timelineAdjustment ? `Timeline: ${nextImpact.timelineAdjustment}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: nextScopeEvents }, {
      eventType: 'scope_change_requested',
      stage: 'impact_reviewed',
      title: `Developer estimate saved: ${prev.requestedFeature}`,
      source: 'Developer Impact Analysis',
      actor: nextDecidedBy,
      actorRole: 'developer',
      actorVerified: true,
      requirementAffected: prev.requestedFeature,
      beforeText: 'Estimate required',
      afterText: estimateSummary || nextImpact.notes || 'Qualitative impact updated',
      approvalStatus: nextImpact.estimateApprovedByDeveloper ? 'Estimate approved for client' : 'Draft estimate',
      changeRequestId: prev.id,
    });
  }

  if (decisionChangedToAccept) {
    nextDecidedAt = now;
    // Always snapshot existing baseline if none recorded yet
    if (nextApprovedHistory.length === 0) {
      nextApprovedHistory = [
        createApprovedSnapshot(
          brief,
          `Approved baseline v${brief.versions.length}`,
          brief.versions.length,
          undefined,
          { approvedBy: 'Initial Baseline', approvedByRole: 'both', approvedAt: brief.updatedAt }
        ),
      ];
      nextApprovedVersionNumber = brief.versions.length;
    }

    const estimateSuffix = [
      nextImpact.developmentEffort,
      nextImpact.estimatedHours,
      nextImpact.estimatedCost,
      nextImpact.timelineAdjustment,
    ]
      .filter(Boolean)
      .join(' · ');

    // Only update the immutable approved baseline immediately if client approval workflow is already complete
    if (nextClientApproval === 'approved') {
      const committed = commitChangeToApprovedBaseline({
        brief,
        change: prev,
        nextImpact,
        nextItems,
        nextDeliverables,
        nextVersions,
        nextQuestions,
        nextApprovedHistory,
        nextScopeEvents,
        nextRuleTrace,
        actorName: `${nextDecidedBy} + Client`,
        approvedByRole: 'both',
        decisionNote: nextDecisionNote,
        now,
      });
      nextItems = committed.nextItems;
      nextDeliverables = committed.nextDeliverables;
      nextVersions = committed.nextVersions;
      nextQuestions = committed.nextQuestions;
      nextApprovedHistory = committed.nextApprovedHistory;
      nextApprovedVersionNumber = committed.nextApprovedVersionNumber;
      nextScopeEvents = committed.nextScopeEvents;
      nextBriefSections = committed.nextBriefSections;
      nextRuleTrace = committed.nextRuleTrace;
      nextAcceptedVersionNumber = committed.committedVersionNumber;
      nextProposedVersionNumber = committed.committedVersionNumber;
      nextProposalStatus = 'approved_into_baseline';
    } else {
      // Create a PROPOSED scope version without silently modifying the approved baseline
      const prevLatestVer = nextVersions[nextVersions.length - 1];
      const proposedVerNum = (prevLatestVer?.versionNumber ?? nextVersions.length) + 1;
      const proposedVerId = buildVersionId(brief.id, proposedVerNum);
      nextProposedVersionNumber = proposedVerNum;
      nextProposalStatus = 'awaiting_client_approval';

      const proposedSummary = `Proposed scope v${proposedVerNum}: "${prev.requestedFeature}"${estimateSuffix ? ` (${estimateSuffix})` : ''} — pending client approval. Baseline remains v${nextApprovedVersionNumber ?? brief.versions.length}.`;

      nextVersions = [
        ...nextVersions,
        {
          versionId: proposedVerId,
          versionNumber: proposedVerNum,
          projectId: brief.id,
          createdAt: now,
          trigger: 'scope_change',
          actor: `${nextDecidedBy} (proposed change)`,
          actorRole: 'developer',
          previousVersionId: prevLatestVer?.versionId ?? (prevLatestVer ? buildVersionId(brief.id, prevLatestVer.versionNumber) : null),
          previousVersionNumber: prevLatestVer?.versionNumber ?? null,
          changes: [
            {
              itemId: prev.id,
              category: 'Proposed Scope Change',
              previousLabel: 'missing',
              newLabel: 'unclear',
              previousValue: prev.relatedApprovedCategory
                ? `Baseline v${nextApprovedVersionNumber ?? 1}: ${prev.relatedApprovedCategory}`
                : 'Not in approved baseline',
              newValue: `Proposed: ${prev.requestedFeature}`,
              newQuote: prev.sourceQuote,
              changeType: 'added',
            },
          ],
          summary: proposedSummary,
          itemsSnapshot: nextItems.map((it) => ({ ...it })),
          deliverablesSnapshot: nextDeliverables.map((d) => ({ ...d })),
        },
      ];

      nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: nextScopeEvents }, {
        eventType: 'brief_version_created',
        stage: 'change_proposed',
        title: `Developer accepted & proposed change v${proposedVerNum}: ${prev.requestedFeature}`,
        source: 'Scope Change Decision Panel',
        actor: nextDecidedBy,
        actorRole: 'developer',
        actorVerified: true,
        requirementAffected: prev.requestedFeature,
        beforeText: `Approved baseline v${nextApprovedVersionNumber ?? brief.versions.length} unchanged`,
        afterText: `Proposed v${proposedVerNum} sent for client sign-off${estimateSuffix ? ` · ${estimateSuffix}` : ''}`,
        approvalStatus: 'Awaiting client approval',
        versionNumber: proposedVerNum,
        versionId: proposedVerId,
        changeRequestId: prev.id,
      });
    }
  } else if (patch.promoteBaseline && prev.decision === 'accepted' && prev.proposalStatus !== 'approved_into_baseline') {
    const committed = commitChangeToApprovedBaseline({
      brief,
      change: prev,
      nextImpact,
      nextItems,
      nextDeliverables,
      nextVersions,
      nextQuestions,
      nextApprovedHistory,
      nextScopeEvents,
      nextRuleTrace,
      actorName: `${nextDecidedBy} + Client`,
      approvedByRole: 'both',
      decisionNote: nextDecisionNote,
      now,
    });
    nextItems = committed.nextItems;
    nextDeliverables = committed.nextDeliverables;
    nextVersions = committed.nextVersions;
    nextQuestions = committed.nextQuestions;
    nextApprovedHistory = committed.nextApprovedHistory;
    nextApprovedVersionNumber = committed.nextApprovedVersionNumber;
    nextScopeEvents = committed.nextScopeEvents;
    nextBriefSections = committed.nextBriefSections;
    nextRuleTrace = committed.nextRuleTrace;
    nextAcceptedVersionNumber = committed.committedVersionNumber;
    nextProposalStatus = 'approved_into_baseline';
  } else if (decisionChangedToReject) {
    nextDecidedAt = now;
    nextProposalStatus = 'rejected';
    nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: nextScopeEvents }, {
      eventType: 'scope_change_rejected',
      stage: 'change_rejected',
      title: `Change rejected: ${prev.requestedFeature}`,
      source: 'Scope Change Decision Panel',
      actor: nextDecidedBy,
      actorRole: 'developer',
      actorVerified: true,
      requirementAffected: prev.requestedFeature,
      beforeText: 'Requested scope change',
      afterText: `Rejected: "${nextDecisionNote}" — original baseline preserved.`,
      approvalStatus: 'Rejected',
      changeRequestId: prev.id,
    });
  } else if (decisionChangedToClarify) {
    nextDecidedAt = now;
    nextProposalStatus = 'clarification_pending';
    const qText =
      nextClarificationQuestion ||
      `Can you clarify exactly what you expect for "${prev.requestedFeature}" so we can confirm scope and impact?`;
    const alreadyExists = nextQuestions.some((q) => q.text.toLowerCase() === qText.toLowerCase());
    if (!alreadyExists) {
      nextQuestions = [
        {
          id: `q_cr_${crypto.randomUUID().slice(0, 6)}`,
          relatedItemId: prev.id,
          category: `Scope Change: ${prev.requestedFeature}`,
          text: qText,
          priority: 1,
          answered: false,
        },
        ...nextQuestions,
      ];
    }
    nextClarificationHistory = [
      ...nextClarificationHistory,
      {
        id: `clr_${crypto.randomUUID().slice(0, 8)}`,
        authorRole: 'developer',
        authorName: nextDecidedBy,
        text: qText,
        createdAt: now,
      },
    ];
    nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: nextScopeEvents }, {
      stage: 'change_clarification',
      title: `Clarification requested: ${prev.requestedFeature}`,
      source: 'Scope Change Decision Panel',
      actor: nextDecidedBy,
      requirementAffected: prev.requestedFeature,
      beforeText: 'Pending scope review',
      afterText: qText,
      approvalStatus: 'Clarification sent to client',
      changeRequestId: prev.id,
    });
  } else if (decisionChangedToAlt) {
    nextDecidedAt = now;
    nextProposalStatus = 'awaiting_client_approval';
    nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: nextScopeEvents }, {
      stage: 'alternative_proposed',
      title: `Alternative proposed: ${prev.requestedFeature}`,
      source: 'Scope Change Decision Panel',
      actor: nextDecidedBy,
      requirementAffected: prev.requestedFeature,
      beforeText: prev.requestedFeature,
      afterText: nextAlternative || nextDecisionNote || 'Proposed phased alternative',
      approvalStatus: 'Alternative awaiting client sign-off',
      changeRequestId: prev.id,
    });
  } else if (patch.clientApprovalStatus && patch.clientApprovalStatus !== prev.clientApprovalStatus) {
    if (patch.clientApprovalStatus === 'approved' && prev.decision === 'accepted' && prev.proposalStatus !== 'approved_into_baseline') {
      const committed = commitChangeToApprovedBaseline({
        brief,
        change: prev,
        nextImpact,
        nextItems,
        nextDeliverables,
        nextVersions,
        nextQuestions,
        nextApprovedHistory,
        nextScopeEvents,
        nextRuleTrace,
        actorName: 'Client + Developer',
        approvedByRole: 'both',
        decisionNote: nextDecisionNote,
        now,
      });
      nextItems = committed.nextItems;
      nextDeliverables = committed.nextDeliverables;
      nextVersions = committed.nextVersions;
      nextQuestions = committed.nextQuestions;
      nextApprovedHistory = committed.nextApprovedHistory;
      nextApprovedVersionNumber = committed.nextApprovedVersionNumber;
      nextScopeEvents = committed.nextScopeEvents;
      nextBriefSections = committed.nextBriefSections;
      nextRuleTrace = committed.nextRuleTrace;
      nextAcceptedVersionNumber = committed.committedVersionNumber;
      nextProposalStatus = 'approved_into_baseline';
    } else {
      const stage: ScopeTimelineStage =
        patch.clientApprovalStatus === 'approved'
          ? 'client_change_approved'
          : patch.clientApprovalStatus === 'rejected'
            ? 'client_change_rejected'
            : 'client_review';
      nextScopeEvents = recordScopeEvent({ ...brief, scopeEvents: nextScopeEvents }, {
        stage,
        title: `Client marked "${prev.requestedFeature}" as ${patch.clientApprovalStatus.replace('_', ' ')}`,
        source: 'Client Alignment Mode',
        requirementAffected: prev.requestedFeature,
        beforeText: prev.clientApprovalStatus,
        afterText: patch.clientApprovalStatus,
        approvalStatus: patch.clientApprovalStatus,
        changeRequestId: prev.id,
      });
    }
  }

  const updatedChange: ScopeChangeRequest = {
    ...prev,
    impact: nextImpact,
    decision: nextDecision,
    decisionNote: nextDecisionNote,
    decidedBy: nextDecidedBy,
    alternativeProposal: nextAlternative,
    proposalStatus: nextProposalStatus,
    proposedVersionNumber: nextProposedVersionNumber,
    clientApprovalStatus: nextClientApproval,
    clarificationQuestion: nextClarificationQuestion,
    clarificationHistory: nextClarificationHistory,
    decidedAt: nextDecidedAt,
    acceptedVersionNumber: nextAcceptedVersionNumber,
  };

  const nextChangeRequests = [...existingChanges];
  nextChangeRequests[idx] = updatedChange;

  return {
    ...brief,
    updatedAt: now,
    items: nextItems,
    deliverables: nextDeliverables,
    versions: nextVersions,
    questions: nextQuestions,
    briefSections: nextBriefSections ?? brief.briefSections,
    approvedHistory: nextApprovedHistory,
    approvedVersionNumber: nextApprovedVersionNumber,
    changeRequests: nextChangeRequests,
    scopeEvents: nextScopeEvents,
    ruleTrace: nextRuleTrace,
  };
}

export function applyClientScopeChangeDecision(params: {
  brief: BriefRecord;
  changeId: string;
  decision: 'approved' | 'rejected';
  clientName: string;
  clientEmail: string;
  note: string;
}): BriefRecord {
  const { brief, changeId, decision, clientName, clientEmail, note } = params;
  const existingChanges = brief.changeRequests ?? [];
  const idx = existingChanges.findIndex((c) => c.id === changeId);
  if (idx === -1) {
    throw new Error('Proposed scope change not found.');
  }

  const prev = existingChanges[idx];
  const now = new Date().toISOString();

  // Prevent duplicate baseline promotion
  if (decision === 'approved' && prev.clientApprovalStatus === 'approved' && prev.proposalStatus === 'approved_into_baseline') {
    return brief;
  }

  let nextItems = [...brief.items];
  let nextDeliverables = [...(brief.deliverables ?? [])];
  let nextVersions = [...brief.versions];
  let nextQuestions = [...brief.questions];
  let nextApprovedHistory = [...(brief.approvedHistory ?? [])];
  let nextApprovedVersionNumber = brief.approvedVersionNumber ?? null;
  let nextScopeEvents = recordScopeEvent(brief, {
    eventType: decision === 'approved' ? 'scope_change_accepted' : 'scope_change_rejected',
    stage: decision === 'approved' ? 'client_change_approved' : 'client_change_rejected',
    title:
      decision === 'approved'
        ? `Client approved scope change: ${prev.requestedFeature}`
        : `Client rejected scope change: ${prev.requestedFeature}`,
    source: 'Verified Client Portal',
    actor: `Client: ${clientName}`,
    actorRole: 'client',
    actorVerified: true,
    requirementAffected: prev.requestedFeature,
    beforeText: prev.proposalStatus?.replace(/_/g, ' ') ?? prev.clientApprovalStatus,
    afterText: note ? `${decision} by ${clientName}: "${note}"` : `${decision} by ${clientName}`,
    approvalStatus: decision === 'approved' ? 'Approved by client' : 'Rejected by client',
    changeRequestId: prev.id,
  });
  let nextBriefSections = brief.briefSections ? { ...brief.briefSections } : undefined;
  let nextAcceptedVersionNumber = prev.acceptedVersionNumber;
  let nextProposalStatus = prev.proposalStatus ?? 'awaiting_client_approval';
  let nextRuleTrace = [...brief.ruleTrace];

  if (decision === 'approved') {
    const canCommitBaseline = prev.decision === 'accepted' || prev.decision === 'alternative_proposed';
    if (canCommitBaseline) {
      const committed = commitChangeToApprovedBaseline({
        brief,
        change: prev,
        nextImpact: prev.impact,
        nextItems,
        nextDeliverables,
        nextVersions,
        nextQuestions,
        nextApprovedHistory,
        nextScopeEvents,
        nextRuleTrace,
        actorName: `Client: ${clientName} (token-verified)`,
        approvedByRole: 'both',
        decisionNote: note || prev.decisionNote,
        now,
      });
      nextItems = committed.nextItems;
      nextDeliverables = committed.nextDeliverables;
      nextVersions = committed.nextVersions;
      nextQuestions = committed.nextQuestions;
      nextApprovedHistory = committed.nextApprovedHistory;
      nextApprovedVersionNumber = committed.nextApprovedVersionNumber;
      nextScopeEvents = committed.nextScopeEvents;
      nextBriefSections = committed.nextBriefSections;
      nextRuleTrace = committed.nextRuleTrace;
      nextAcceptedVersionNumber = committed.committedVersionNumber;
      nextProposalStatus = 'approved_into_baseline';
    }
  } else {
    nextProposalStatus = 'rejected';
  }

  const updatedChange: ScopeChangeRequest = {
    ...prev,
    clientApprovalStatus: decision,
    clientDecisionBy: clientName,
    clientDecisionEmail: clientEmail,
    clientDecisionAt: now,
    clientDecisionNote: note || null,
    clientVerifiedByToken: true,
    proposalStatus: nextProposalStatus,
    acceptedVersionNumber: nextAcceptedVersionNumber,
  };

  const nextChangeRequests = [...existingChanges];
  nextChangeRequests[idx] = updatedChange;

  return {
    ...brief,
    updatedAt: now,
    lastClientFeedbackAt: now,
    items: nextItems,
    deliverables: nextDeliverables,
    versions: nextVersions,
    questions: nextQuestions,
    briefSections: nextBriefSections ?? brief.briefSections,
    approvedHistory: nextApprovedHistory,
    approvedVersionNumber: nextApprovedVersionNumber,
    changeRequests: nextChangeRequests,
    scopeEvents: nextScopeEvents,
    ruleTrace: nextRuleTrace,
  };
}

export function applyClientClarificationReply(params: {
  brief: BriefRecord;
  changeId: string;
  responseText: string;
  clientName: string;
}): BriefRecord {
  const { brief, changeId, responseText, clientName } = params;
  const existingChanges = brief.changeRequests ?? [];
  const idx = existingChanges.findIndex((c) => c.id === changeId);
  if (idx === -1) {
    throw new Error('Scope change request not found.');
  }

  const prev = existingChanges[idx];
  const now = new Date().toISOString();

  const nextHistory = [
    ...(prev.clarificationHistory ?? []),
    {
      id: `clr_${crypto.randomUUID().slice(0, 8)}`,
      authorRole: 'client' as const,
      authorName: clientName,
      text: responseText,
      createdAt: now,
    },
  ];

  const nextQuestions = brief.questions.map((q) =>
    q.relatedItemId === prev.id ? { ...q, answered: true } : q
  );

  const nextMessages = [
    ...brief.messages,
    {
      id: `msg_clr_${crypto.randomUUID().slice(0, 8)}`,
      role: 'reply' as const,
      text: responseText,
      createdAt: now,
      label: `Scope clarification reply (${clientName})`,
    },
  ];

  const nextScopeEvents = recordScopeEvent(brief, {
    eventType: 'clarification_resolved',
    stage: 'client_clarification',
    title: `Client answered clarification on ${prev.requestedFeature}`,
    source: 'Verified Client Portal',
    actor: `Client: ${clientName}`,
    actorRole: 'client',
    actorVerified: true,
    requirementAffected: prev.requestedFeature,
    beforeText: prev.clarificationQuestion || 'Clarification requested',
    afterText: responseText,
    approvalStatus: 'Clarification received',
    changeRequestId: prev.id,
  });

  const updatedChange: ScopeChangeRequest = {
    ...prev,
    clarificationResponse: responseText,
    clarificationRespondedAt: now,
    clarificationHistory: nextHistory,
    proposalStatus: 'draft',
  };

  const nextChangeRequests = [...existingChanges];
  nextChangeRequests[idx] = updatedChange;

  return {
    ...brief,
    updatedAt: now,
    lastClientFeedbackAt: now,
    messages: nextMessages,
    questions: nextQuestions,
    changeRequests: nextChangeRequests,
    scopeEvents: nextScopeEvents,
  };
}

export function createApprovedBakeryDemoBrief(): BriefRecord {
  const baseTime = Date.now() - 1000 * 60 * 60 * 24 * 3;
  const ts = (offsetMinutes: number) => new Date(baseTime + offsetMinutes * 60_000).toISOString();

  const initialMessage = {
    id: 'msg_sg_bakery_v1',
    role: 'initial' as const,
    text: 'Approved brief for our bakery: Five-page bakery website with a menu page, contact page, responsive design across mobile and desktop. Client provides content and photos before launch.',
    createdAt: ts(0),
    label: 'Approved baseline message',
  };

  const verified = buildVerifiedBrief(
    {
      title: 'Bakery Website (Approved Scope)',
      items: [
        {
          categoryKey: 'project_scope',
          category: 'Project scope',
          value: 'Five-page bakery website',
          proposedLabel: 'confirmed',
          sourceQuote: 'Five-page bakery website',
        },
        {
          categoryKey: 'pages_features',
          category: 'Menu page',
          value: 'Menu page showcasing bakery offerings',
          proposedLabel: 'confirmed',
          sourceQuote: 'menu page',
        },
        {
          categoryKey: 'pages_features',
          category: 'Contact page',
          value: 'Contact page with bakery details',
          proposedLabel: 'confirmed',
          sourceQuote: 'contact page',
        },
        {
          categoryKey: 'design_responsiveness',
          category: 'Responsive design',
          value: 'Responsive design across mobile and desktop',
          proposedLabel: 'confirmed',
          sourceQuote: 'responsive design across mobile and desktop',
        },
        {
          categoryKey: 'content_assets',
          category: 'Content and photos',
          value: 'Client provides content and photos',
          proposedLabel: 'confirmed',
          sourceQuote: 'Client provides content and photos',
        },
      ],
    },
    initialMessage,
    'sample-demo',
    'sample-demo'
  );

  // Keep this baseline brief crisp and focused on the 5 approved scope points
  const confirmedItems = verified.items.filter((i) => i.label === 'confirmed');
  const openGapItems = verified.items
    .filter((i) => i.categoryKey === 'deadline' || i.categoryKey === 'definition_of_done')
    .map((i) => ({ ...i }));

  const deliverables: DeliverableItem[] = [
    {
      id: 'del_sg_1',
      name: 'Five-page bakery website structure',
      description: 'Navigation and responsive layouts for the approved five-page site.',
      sourceItemId: confirmedItems[0]?.id ?? null,
      sourceCategory: 'Project scope',
      completed: false,
      clientDependency: 'Final page copy and photos from client',
      notes: '',
      isUnresolved: false,
    },
    {
      id: 'del_sg_2',
      name: 'Menu page',
      description: 'Display menu page featuring bakery items and categories.',
      sourceItemId: confirmedItems[1]?.id ?? null,
      sourceCategory: 'Menu page',
      completed: false,
      clientDependency: 'Menu text, prices, and photos',
      notes: '',
      isUnresolved: false,
    },
    {
      id: 'del_sg_3',
      name: 'Contact page',
      description: 'Contact page with store location, hours, and inquiry details.',
      sourceItemId: confirmedItems[2]?.id ?? null,
      sourceCategory: 'Contact page',
      completed: false,
      clientDependency: 'Verified phone, address, and opening hours',
      notes: '',
      isUnresolved: false,
    },
    {
      id: 'del_sg_4',
      name: 'Responsive design QA',
      description: 'Mobile, tablet, and desktop responsiveness across approved pages.',
      sourceItemId: confirmedItems[3]?.id ?? null,
      sourceCategory: 'Responsive design',
      completed: false,
      clientDependency: 'None',
      notes: '',
      isUnresolved: false,
    },
  ];

  const briefRecord: BriefRecord = {
    ...verified,
    id: `brief_scopeguard_${crypto.randomUUID().slice(0, 6)}`,
    title: 'Bakery Website (Approved Scope)',
    isSample: true,
    createdAt: ts(0),
    updatedAt: ts(180),
    items: sortBriefItems([...confirmedItems, ...openGapItems]),
    questions: buildQuestionsFromItems([...confirmedItems, ...openGapItems]),
    deliverables,
    versions: [
      {
        versionNumber: 1,
        createdAt: ts(180),
        trigger: 'initial',
        changes: [],
        summary:
          'Approved Version 1 baseline: five-page bakery website, menu page, contact page, responsive design, and client-provided content & photos.',
      },
    ],
    approvalStatus: 'approved',
    approvedVersionNumber: 1,
    changeRequests: [],
    clientReviews: {},
  };

  briefRecord.briefSections = {
    ...generateDefaultBriefSections(briefRecord),
    projectOverview: 'Five-page responsive bakery website designed to showcase the bakery menu and contact details.',
    confirmedScope:
      '- Five-page bakery website\n- Menu page\n- Contact page\n- Responsive design across mobile and desktop\n- Client provides content and photos',
    pagesAndFeatures: '- Five-page site structure\n- Menu page\n- Contact page',
    clientResponsibilities: 'Client provides all final text content and photography before launch.',
    deliverables: deliverables.map((d) => `- ${d.name}`).join('\n'),
  };

  briefRecord.approvedHistory = [
    {
      ...createApprovedSnapshot(briefRecord, 'Approved v1 (Initial Baseline)', 1),
      approvedAt: ts(180),
    },
  ];

  briefRecord.scopeEvents = [
    {
      id: `sev_${crypto.randomUUID().slice(0, 8)}`,
      stage: 'initial_request',
      title: 'Initial bakery website request received',
      timestamp: ts(0),
      source: 'Client message',
      requirementAffected: 'Project scope',
      beforeText: null,
      afterText: 'Five-page bakery website with menu and contact pages',
      approvalStatus: 'Draft',
      versionNumber: 1,
    },
    {
      id: `sev_${crypto.randomUUID().slice(0, 8)}`,
      stage: 'brief_created',
      title: 'Structured Brief v1 drafted & quote-verified',
      timestamp: ts(15),
      source: 'BriefReady verifier',
      requirementAffected: '5 core requirements',
      beforeText: 'Unstructured message',
      afterText: '5 verified items with verbatim source quotes',
      approvalStatus: 'Draft',
      versionNumber: 1,
    },
    {
      id: `sev_${crypto.randomUUID().slice(0, 8)}`,
      stage: 'client_clarification',
      title: 'Client confirmed content & responsive expectations',
      timestamp: ts(90),
      source: 'Client Alignment Mode',
      requirementAffected: 'Content and photos',
      beforeText: 'Unassigned content owner',
      afterText: 'Client provides content and photos',
      approvalStatus: 'Ready for review',
      versionNumber: 1,
    },
    {
      id: `sev_${crypto.randomUUID().slice(0, 8)}`,
      stage: 'scope_approved',
      title: 'Scope Version 1 approved by client & freelancer',
      timestamp: ts(180),
      source: 'Explicit approval',
      requirementAffected: 'Full baseline scope',
      beforeText: 'Ready for review',
      afterText: 'Approved Scope v1 locked as baseline boundary',
      approvalStatus: 'Approved',
      versionNumber: 1,
    },
  ];

  return briefRecord;
}
