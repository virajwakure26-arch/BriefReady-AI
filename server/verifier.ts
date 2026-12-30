import crypto from 'node:crypto';
import type {
  AnalysisMode,
  BriefItem,
  BriefLabel,
  BriefQuestion,
  BriefRecord,
  DeliverableItem,
  EditableBriefSections,
  EvidenceSnapshot,
  EvidenceStatus,
  ExtractionPayload,
  GapTopicDefinition,
  RawExtractedItem,
  ReplyMergePayload,
  RuleTraceEntry,
  SourceMessage,
  VersionChange,
} from '../shared/types.js';

export const GAP_CHECKLIST: GapTopicDefinition[] = [
  {
    key: 'project_scope',
    category: 'Project scope',
    priority: 1,
    defaultQuestion: 'What is the main goal of this project and what should be included in version 1?',
    description: 'Core purpose, business goal, or deliverable type (website, app, landing page, redesign).',
  },
  {
    key: 'pages_features',
    category: 'Pages and features',
    priority: 1,
    defaultQuestion: 'Which exact pages and interactive features do you need in version 1?',
    description: 'Concrete scope of screens, forms, checkout, booking, or user flows.',
  },
  {
    key: 'deadline',
    category: 'Deadline',
    priority: 1,
    defaultQuestion: 'What exact date must the website be live?',
    description: 'Firm calendar deadline or milestone schedule.',
  },
  {
    key: 'content_assets',
    category: 'Content and assets',
    priority: 2,
    defaultQuestion: 'Who will provide the text, images, and brand assets, and by when?',
    description: 'Ownership and delivery timeline for copy, photography, and logo.',
  },
  {
    key: 'definition_of_done',
    category: 'Definition of Done',
    priority: 2,
    defaultQuestion: 'What must work for you to consider the project finished?',
    description: 'Clear acceptance criteria for approval and handoff.',
  },
  {
    key: 'visual_style',
    category: 'Design and visual style',
    priority: 2,
    defaultQuestion: 'Which two websites represent the visual style you want?',
    description: 'Reference examples, brand guidelines, or concrete aesthetic direction.',
  },
  {
    key: 'client_responsibilities',
    category: 'Client responsibilities',
    priority: 3,
    defaultQuestion: 'Who will review drafts and give final approval, and how quickly?',
    description: 'Primary stakeholder, review turnaround time, and sign-off owner.',
  },
  {
    key: 'technical_requirements',
    category: 'Technical requirements',
    priority: 3,
    defaultQuestion: 'Do you already own a domain/hosting, or need integrations like payments, analytics, or email?',
    description: 'Hosting, CMS, analytics, payment gateway, WhatsApp, or email tools.',
  },
  {
    key: 'dependencies',
    category: 'Dependencies',
    priority: 4,
    defaultQuestion: 'Are there any third-party approvals, legal pages, or external vendors we depend on?',
    description: 'External blockers, API keys, print/event dates, or partner assets.',
  },
  {
    key: 'budget',
    category: 'Budget',
    priority: 4,
    defaultQuestion: 'What budget range have you set aside for this project?',
    description: 'Optional budget range, payment milestones, or quote expectations.',
    optional: true,
  },
];

const VAGUE_PATTERNS: Array<{ term: string; regex: RegExp; hint: string }> = [
  { term: 'modern', regex: /\bmodern\b/i, hint: 'Which two websites represent the visual style you want?' },
  { term: 'simple', regex: /\bsimple\b/i, hint: 'Which features must stay in and what should be left out?' },
  { term: 'clean', regex: /\bclean\b/i, hint: 'Share two reference sites whose layout feels right to you.' },
  { term: 'minimal', regex: /\bminimal(?:ist)?\b/i, hint: 'Specify which sections belong on each page.' },
  { term: 'nice', regex: /\bnice\b/i, hint: 'Replace "nice" with concrete visual examples or references.' },
  { term: 'good', regex: /\bgood\b/i, hint: 'Clarify what outcome makes this feel successful.' },
  { term: 'professional', regex: /\bprofessional\b/i, hint: 'Share a brand tone or two websites you admire.' },
  { term: 'premium', regex: /\bpremium\b/i, hint: 'Share typography and layout references for the premium look.' },
  { term: 'cool', regex: /\bcool\b/i, hint: 'Share examples so "cool" means the same thing to both sides.' },
  { term: 'quickly', regex: /\bquickly\b/i, hint: 'What exact date must the website be live?' },
  { term: 'soon', regex: /\bsoon\b/i, hint: 'Does "soon" mean days, weeks, or a specific date?' },
  { term: 'asap', regex: /\basap\b/i, hint: 'Replace ASAP with a firm calendar deadline.' },
  { term: 'urgent', regex: /\burgent(?:ly)?\b/i, hint: 'Confirm the hard cutoff date and what ships first.' },
  { term: 'fast', regex: /\bfast\b/i, hint: 'Specify the target launch date or performance target.' },
  { term: 'jaldi', regex: /\bjaldi\b/i, hint: 'Confirm the exact launch date.' },
  { term: 'before the festival', regex: /\bbefore the festival\b/i, hint: 'What exact date must the website be live before the festival?' },
  { term: 'next week', regex: /\bnext week\b/i, hint: 'Pin down the exact day of the week and date.' },
  { term: 'next quarter', regex: /\bnext quarter\b/i, hint: 'Set a concrete milestone date or month.' },
  { term: 'sometime', regex: /\bsometime\b/i, hint: 'Set a concrete milestone date or month.' },
  { term: 'discuss later', regex: /\b(?:discuss|decide|figure out)\s+(?:later|kar lenge)\b/i, hint: 'Lock down the range or decision before starting work.' },
  { term: 'kar lenge', regex: /\bkar\s+lenge\b/i, hint: 'Confirm the concrete figure or owner before work starts.' },
  { term: 'cheap', regex: /\bcheap\b/i, hint: 'Confirm the exact budget ceiling.' },
  { term: 'reasonable budget', regex: /\breasonable\s+budget\b/i, hint: 'Ask for a concrete budget range.' },
  { term: 'more advanced', regex: /\bmore\s+advanced\b/i, hint: 'Which specific advanced features or workflows do you need?' },
  { term: 'advanced', regex: /\badvanced\b/i, hint: 'List the exact capabilities you mean by "advanced".' },
  { term: 'better', regex: /\bbetter\b/i, hint: 'What measurable improvement defines "better" for you?' },
  { term: 'enhanced', regex: /\benhanced\b/i, hint: 'Specify which exact screens or behaviors should change.' },
];

const SPECIFIC_DATE_REGEX =
  /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/i;

const SPECIFIC_CURRENCY_REGEX =
  /(?:[$€£₹]\s*\d[\d,]*(?:\.\d+)?(?:\s*[kKlL]|(?:\s*(?:lakhs?|crores?|thousand)))?|\b\d[\d,]*\s*(?:usd|eur|gbp|inr|rs\.?|rupees|dollars|k)\b)/i;

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripOuterQuotes(quote: string): string {
  return quote.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
}

export function findVerifiedQuote(
  rawQuote: string | null | undefined,
  messages: SourceMessage[]
): {
  found: boolean;
  matchedText: string | null;
  messageId: string | null;
  matchType: 'exact' | 'case_insensitive' | 'normalized' | 'none';
} {
  if (!rawQuote) {
    return { found: false, matchedText: null, messageId: null, matchType: 'none' };
  }
  const cleaned = stripOuterQuotes(rawQuote);
  if (cleaned.length < 2) {
    return { found: false, matchedText: null, messageId: null, matchType: 'none' };
  }

  const ordered = [...messages].reverse();

  // Pass 1: exact match
  for (const msg of ordered) {
    const idx = msg.text.indexOf(cleaned);
    if (idx !== -1) {
      return {
        found: true,
        matchedText: msg.text.slice(idx, idx + cleaned.length),
        messageId: msg.id,
        matchType: 'exact',
      };
    }
  }

  // Pass 2: case-insensitive match preserving original text
  const lowerQuote = cleaned.toLowerCase();
  for (const msg of ordered) {
    const idx = msg.text.toLowerCase().indexOf(lowerQuote);
    if (idx !== -1) {
      return {
        found: true,
        matchedText: msg.text.slice(idx, idx + cleaned.length),
        messageId: msg.id,
        matchType: 'case_insensitive',
      };
    }
  }

  // Pass 3: whitespace + smart-quote normalized match
  const normQuote = normalizeText(cleaned);
  if (normQuote.length < 2) {
    return { found: false, matchedText: null, messageId: null, matchType: 'none' };
  }
  for (const msg of ordered) {
    const normMap: number[] = [];
    let normMsg = '';
    let prevSpace = true;

    for (let i = 0; i < msg.text.length; i++) {
      const ch = msg.text[i];
      const lower = ch
        .toLowerCase()
        .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
        .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
        .replace(/[\u2013\u2014]/g, '-');

      if (/\s/.test(lower)) {
        if (!prevSpace) {
          normMsg += ' ';
          normMap.push(i);
          prevSpace = true;
        }
      } else {
        normMsg += lower;
        normMap.push(i);
        prevSpace = false;
      }
    }
    const trimmedEnd = normMsg.trimEnd();
    const idx = trimmedEnd.indexOf(normQuote);
    if (idx !== -1) {
      const origStart = normMap[idx];
      const origEndIndex = idx + normQuote.length - 1;
      const origEnd = (normMap[origEndIndex] ?? msg.text.length - 1) + 1;
      return {
        found: true,
        matchedText: msg.text.slice(origStart, origEnd).trim(),
        messageId: msg.id,
        matchType: 'normalized',
      };
    }
  }

  return { found: false, matchedText: null, messageId: null, matchType: 'none' };
}

export function deriveEvidenceStatus(item: {
  label: BriefLabel;
  quoteVerified?: boolean;
  contradiction?: BriefItem['contradiction'];
}): EvidenceStatus {
  if (item.contradiction && !item.contradiction.resolved) return 'CONFLICT';
  if (item.label === 'confirmed' && item.quoteVerified) return 'CONFIRMED';
  if (item.label === 'missing') return 'MISSING';
  return 'UNCLEAR';
}

export function calibrateEvidenceScore(params: {
  evidenceStatus: EvidenceStatus;
  matchType: 'exact' | 'case_insensitive' | 'normalized' | 'none';
}): number {
  if (params.evidenceStatus === 'CONFIRMED') {
    if (params.matchType === 'exact') return 1;
    if (params.matchType === 'case_insensitive') return 0.96;
    return 0.92;
  }
  if (params.evidenceStatus === 'CONFLICT') return 0.4;
  if (params.evidenceStatus === 'MISSING') return 0;
  // UNCLEAR: quote matched verbatim but vague vs quote unverified/failed
  return params.matchType === 'none' ? 0.15 : 0.55;
}

export function detectVagueTerms(text: string): Array<{ term: string; hint: string }> {
  const found: Array<{ term: string; hint: string }> = [];
  const seen = new Set<string>();
  for (const entry of VAGUE_PATTERNS) {
    if (entry.regex.test(text) && !seen.has(entry.term)) {
      seen.add(entry.term);
      found.push({ term: entry.term, hint: entry.hint });
    }
  }
  return found;
}

function normalizeCategoryKey(rawKey: string, categoryName: string): string {
  const k = rawKey.toLowerCase().trim();
  const known = GAP_CHECKLIST.find((t) => t.key === k);
  if (known) return known.key;

  const combined = `${k} ${categoryName.toLowerCase()}`;
  if (/project_type|project_scope|goal|website|overview|purpose|scope/.test(combined)) return 'project_scope';
  if (/page|feature|section|deliverable/.test(combined)) return 'pages_features';
  if (/launch|deadline|timeline|date|due|delivery/.test(combined)) return 'deadline';
  if (/content|photo|copy|text|asset|image|logo/.test(combined)) return 'content_assets';
  if (/done|accept|sign.?off|success|approval|finish/.test(combined)) return 'definition_of_done';
  if (/style|visual|design|look|aesthetic|theme|brand/.test(combined)) return 'visual_style';
  if (/client_resp|owner|stakeholder|reviewer/.test(combined)) return 'client_responsibilities';
  if (/depend|vendor|blocker|legal/.test(combined)) return 'dependencies';
  if (/payment_?integrat|payment_?gateway|stripe|checkout/.test(combined)) return 'payment_integration';
  if (/budget|price|cost|quote|payment|rate|budget_terms/.test(combined)) return 'budget';
  if (/host|domain|integrat|cms|tool|tech|technical|audience|device|mobile/.test(combined)) return 'technical_requirements';
  return k.replace(/[^a-z0-9_]+/g, '_').replace(/^_|_$/g, '') || 'other';
}

function getTopicMeta(categoryKey: string): GapTopicDefinition | null {
  return GAP_CHECKLIST.find((t) => t.key === categoryKey) ?? null;
}

function verifySingleRawItem(
  raw: RawExtractedItem,
  messages: SourceMessage[],
  trace: RuleTraceEntry[]
): BriefItem | null {
  const categoryKey = normalizeCategoryKey(raw.categoryKey || '', raw.category || '');
  const topic = getTopicMeta(categoryKey);
  const category = topic?.category ?? (raw.category?.trim() || 'Additional note');
  const priority = topic?.priority ?? 4;

  const match = findVerifiedQuote(raw.sourceQuote, messages);

  let contradiction = null;
  if (raw.contradictionQuoteA && raw.contradictionQuoteB) {
    const matchA = findVerifiedQuote(raw.contradictionQuoteA, messages);
    const matchB = findVerifiedQuote(raw.contradictionQuoteB, messages);
    if (matchA.found && matchB.found && matchA.matchedText !== matchB.matchedText) {
      contradiction = {
        quoteA: matchA.matchedText!,
        sourceMessageIdA: matchA.messageId!,
        quoteB: matchB.matchedText!,
        sourceMessageIdB: matchB.messageId!,
        explanation:
          raw.contradictionExplanation?.trim() ||
          'Two statements in the client messages disagree with each other.',
        resolved: false,
        resolutionNote: null,
      };
    }
  }

  let label: BriefLabel = raw.proposedLabel;
  let downgradeReason: string | null = null;
  const vagueHits = match.found && match.matchedText ? detectVagueTerms(match.matchedText) : [];
  const vagueTerms = Array.from(
    new Set([
      ...vagueHits.map((v) => v.term),
      ...((raw.vagueTerms ?? [])
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && match.matchedText?.toLowerCase().includes(t.toLowerCase()))),
    ])
  );

  if (raw.proposedLabel === 'missing' && !match.found && !contradiction) {
    return null;
  }

  if (contradiction) {
    label = 'unclear';
    downgradeReason = 'Two statements disagree — both quotes are shown side by side for resolution.';
    trace.push({
      id: makeId('tr'),
      rule: 'contradiction',
      category,
      summary: `Conflict caught in ${category}`,
      detail: `"${contradiction.quoteA}" disagrees with "${contradiction.quoteB}".`,
    });
  } else if (!match.found) {
    label = 'unclear';
    downgradeReason = raw.sourceQuote
      ? `Downgraded: quote "${stripOuterQuotes(raw.sourceQuote).slice(0, 60)}" was not found verbatim in the client text.`
      : 'Downgraded: no exact client quote was provided.';
    trace.push({
      id: makeId('tr'),
      rule: 'quote_downgraded',
      category,
      summary: `Downgraded ${category} to Unclear`,
      detail: downgradeReason,
    });
  } else if (vagueTerms.length > 0 && label === 'confirmed') {
    const isConcreteDate =
      categoryKey === 'deadline' &&
      SPECIFIC_DATE_REGEX.test(match.matchedText ?? '') &&
      !vagueTerms.some((t) => /festival|soon|quickly|asap|urgent|jaldi|sometime|next quarter/i.test(t));
    const isConcreteBudget =
      categoryKey === 'budget' &&
      SPECIFIC_CURRENCY_REGEX.test(match.matchedText ?? '') &&
      !vagueTerms.some((t) => /discuss|kar lenge|reasonable|cheap/i.test(t));

    if (!isConcreteDate && !isConcreteBudget) {
      label = 'unclear';
      downgradeReason = `Vague wording flagged: ${vagueTerms.map((t) => `"${t}"`).join(', ')}.`;
      trace.push({
        id: makeId('tr'),
        rule: 'vague_word',
        category,
        summary: `Flagged vague wording in ${category}`,
        detail: `Marked Unclear because the client wrote ${vagueTerms.map((t) => `"${t}"`).join(', ')}.`,
      });
    }
  } else if (label === 'unclear' && vagueTerms.length > 0) {
    downgradeReason = `Vague wording flagged: ${vagueTerms.map((t) => `"${t}"`).join(', ')}.`;
    trace.push({
      id: makeId('tr'),
      rule: 'vague_word',
      category,
      summary: `Flagged vague wording in ${category}`,
      detail: `Quote "${match.matchedText}" contains ${vagueTerms.map((t) => `"${t}"`).join(', ')}.`,
    });
  }

  // Enforce firm date rule on Deadline
  if (
    label === 'confirmed' &&
    categoryKey === 'deadline' &&
    match.matchedText &&
    !SPECIFIC_DATE_REGEX.test(match.matchedText) &&
    !/\b\d+\s*(?:day|week|month)s?\b/i.test(match.matchedText)
  ) {
    label = 'unclear';
    downgradeReason = 'No exact calendar date or timeframe found in the quote.';
    trace.push({
      id: makeId('tr'),
      rule: 'vague_word',
      category,
      summary: 'Held Deadline as Unclear',
      detail: `Quote "${match.matchedText}" does not specify a concrete date.`,
    });
  }

  // Enforce concrete number rule on Budget
  if (
    label === 'confirmed' &&
    categoryKey === 'budget' &&
    match.matchedText &&
    !SPECIFIC_CURRENCY_REGEX.test(match.matchedText) &&
    !/\b\d{3,}\b/.test(match.matchedText)
  ) {
    label = 'unclear';
    downgradeReason = 'No concrete budget figure or range found in the quote.';
    trace.push({
      id: makeId('tr'),
      rule: 'vague_word',
      category,
      summary: 'Held Budget as Unclear',
      detail: `Quote "${match.matchedText}" does not specify an amount.`,
    });
  }

  if (label === 'confirmed' && match.found) {
    trace.push({
      id: makeId('tr'),
      rule: 'quote_verified',
      category,
      summary: `Verified quote for ${category}`,
      detail: `Matched "${match.matchedText}" verbatim in the client message.`,
    });
  }

  const question =
    label === 'confirmed'
      ? null
      : (raw.question?.trim() ||
          vagueHits[0]?.hint ||
          topic?.defaultQuestion ||
          `Can you clarify your expectation for ${category.toLowerCase()}?`);

  const confidenceExplanation =
    contradiction
      ? 'Conflict: two verbatim client quotes contradict each other.'
      : label === 'confirmed' && match.found
        ? 'Verified: exact supporting quotation matched in source text with no vague terms.'
        : downgradeReason || 'Insufficient verified evidence — held for clarification.';

  const evidenceStatus = deriveEvidenceStatus({ label, quoteVerified: match.found, contradiction });
  const confidenceScore = calibrateEvidenceScore({ evidenceStatus, matchType: match.matchType });
  const matchedMsg = match.messageId ? messages.find((m) => m.id === match.messageId) : null;
  const resolvedValue =
    raw.value?.trim() || (label === 'confirmed' ? match.matchedText || 'Confirmed' : 'To be confirmed');

  const verificationExplanation =
    contradiction
      ? `CONFLICT: "${contradiction.quoteA}" disagrees with "${contradiction.quoteB}".`
      : label === 'confirmed' && match.found
        ? `CONFIRMED (${match.matchType} match): Supporting quote verified verbatim in source message ${match.messageId}.`
        : downgradeReason || 'Insufficient verified evidence — held for human clarification.';

  const relatedContradictions = contradiction
    ? [`"${contradiction.quoteA}" vs "${contradiction.quoteB}" (${contradiction.explanation})`]
    : [];

  const missingInformation =
    label === 'confirmed'
      ? null
      : topic?.description ?? `Specific verifiable details needed for ${category.toLowerCase()}.`;

  return {
    id: makeId('item'),
    categoryKey,
    category,
    title: category,
    description: resolvedValue,
    value: resolvedValue,
    label,
    sourceQuote: match.found ? match.matchedText : (raw.sourceQuote ? stripOuterQuotes(raw.sourceQuote) : null),
    sourceMessageId: match.found ? match.messageId : null,
    originalClientMessage: matchedMsg?.text ?? messages[0]?.text ?? null,
    quoteVerified: match.found,
    downgradeReason,
    vagueTerms,
    question,
    clientAnswer: null,
    contradiction,
    editedByUser: false,
    isChecklistGap: false,
    priority,
    aiSuggested: true,
    confidenceExplanation: verificationExplanation,
    evidenceStatus,
    verificationExplanation,
    matchType: match.matchType,
    confidenceScore,
    missingInformation,
    relatedContradictions,
    previousEvidence: [],
  };
}

export function buildQuestionsFromItems(items: BriefItem[], existingQuestions: BriefQuestion[] = []): BriefQuestion[] {
  const existingByItem = new Map(existingQuestions.map((q) => [q.relatedItemId, q]));
  const questions: BriefQuestion[] = [];

  for (const item of items) {
    if (item.label === 'confirmed') continue;
    const text =
      item.question?.trim() ||
      GAP_CHECKLIST.find((g) => g.key === item.categoryKey)?.defaultQuestion ||
      `Can you confirm details for ${item.category.toLowerCase()}?`;

    const existing = existingByItem.get(item.id);
    questions.push({
      id: existing?.id ?? makeId('q'),
      relatedItemId: item.id,
      category: item.category,
      text: existing && (item.editedByUser || existing.answered) ? existing.text : text,
      priority: item.contradiction && !item.contradiction.resolved ? 1 : item.priority,
      answered: existing?.answered ?? Boolean(item.clientAnswer?.trim()),
    });
  }

  return questions.sort((a, b) => a.priority - b.priority);
}

export function generateDefaultBriefSections(brief: Pick<BriefRecord, 'title' | 'items' | 'questions'>): EditableBriefSections {
  const findConfirmed = (key: string) =>
    brief.items.find((i) => i.categoryKey === key && i.label === 'confirmed');
  const findItem = (key: string) => brief.items.find((i) => i.categoryKey === key);

  const lineFor = (key: string, fallback = 'To be confirmed') => {
    const it = findConfirmed(key);
    if (it) return `${it.value}${it.sourceQuote ? ` ("${it.sourceQuote}")` : ''}`;
    const anyIt = findItem(key);
    if (anyIt?.clientAnswer?.trim()) return `Client note: ${anyIt.clientAnswer.trim()}`;
    if (anyIt?.contradiction && !anyIt.contradiction.resolved) return 'To be confirmed (conflicting client statements)';
    return fallback;
  };

  const confirmedList = brief.items.filter((i) => i.label === 'confirmed');
  const pendingList = brief.items.filter((i) => i.label !== 'confirmed');
  const openQs = brief.questions.filter((q) => !q.answered);

  return {
    projectOverview: findConfirmed('project_scope')?.value ?? `${brief.title} — core objective to be confirmed.`,
    confirmedScope:
      confirmedList.length > 0
        ? confirmedList.map((i) => `- ${i.category}: ${i.value}`).join('\n')
        : 'No scope items are confirmed with verified quotes yet.',
    pagesAndFeatures: lineFor('pages_features'),
    designRequirements: lineFor('visual_style'),
    contentAndAssets: lineFor('content_assets'),
    timeline: lineFor('deadline'),
    clientResponsibilities: lineFor('client_responsibilities'),
    deliverables:
      confirmedList.length > 0
        ? confirmedList.map((i) => `- [ ] ${i.category}: ${i.value}`).join('\n')
        : '- [ ] Confirm core scope and pages before building',
    definitionOfDone: lineFor('definition_of_done'),
    openQuestions:
      openQs.length > 0
        ? openQs.map((q, idx) => `${idx + 1}. ${q.text}`).join('\n')
        : 'No open questions remaining.',
    toBeConfirmed:
      pendingList.length > 0
        ? pendingList.map((i) => `- ${i.category}: To be confirmed`).join('\n')
        : 'All checklist items are currently confirmed.',
  };
}

export function buildVerifiedBrief(
  payload: ExtractionPayload,
  initialMessage: SourceMessage,
  modelUsed: string,
  analysisMode: AnalysisMode = 'gemini'
): BriefRecord {
  const messages = [initialMessage];
  const trace: RuleTraceEntry[] = [];
  const items: BriefItem[] = [];
  const seenKeys = new Set<string>();

  for (const raw of payload.items ?? []) {
    const verified = verifySingleRawItem(raw, messages, trace);
    if (!verified) continue;

    if (verified.categoryKey !== 'other' && seenKeys.has(verified.categoryKey)) {
      const existingIdx = items.findIndex((it) => it.categoryKey === verified.categoryKey);
      if (existingIdx !== -1) {
        const existing = items[existingIdx];
        if (verified.contradiction) {
          items[existingIdx] = verified;
        } else if (existing.label !== 'confirmed' && verified.label === 'confirmed') {
          items[existingIdx] = verified;
        } else if (verified.value && !existing.value.includes(verified.value)) {
          items[existingIdx] = {
            ...existing,
            value: `${existing.value}; ${verified.value}`,
            vagueTerms: Array.from(new Set([...existing.vagueTerms, ...verified.vagueTerms])),
          };
        }
      }
      continue;
    }

    seenKeys.add(verified.categoryKey);
    items.push(verified);
  }

  for (const topic of GAP_CHECKLIST) {
    if (!seenKeys.has(topic.key)) {
      items.push({
        id: makeId('item'),
        categoryKey: topic.key,
        category: topic.category,
        title: topic.category,
        description: 'To be confirmed',
        value: 'To be confirmed',
        label: 'missing',
        sourceQuote: null,
        sourceMessageId: null,
        originalClientMessage: initialMessage.text,
        quoteVerified: false,
        downgradeReason: null,
        vagueTerms: [],
        question: topic.defaultQuestion,
        clientAnswer: null,
        contradiction: null,
        editedByUser: false,
        isChecklistGap: true,
        priority: topic.priority,
        evidenceStatus: 'MISSING',
        verificationExplanation: 'MISSING: Topic was not mentioned in the client messages.',
        matchType: 'none',
        confidenceScore: 0,
        missingInformation: topic.description,
        relatedContradictions: [],
        previousEvidence: [],
      });
      trace.push({
        id: makeId('tr'),
        rule: 'gap_checklist',
        category: topic.category,
        summary: `Marked ${topic.category} as Missing`,
        detail: `Topic was not mentioned in the message; added "${topic.defaultQuestion}" to open questions.`,
      });
    }
  }

  const sortedItems = sortBriefItems(items);
  const questions = buildQuestionsFromItems(sortedItems);
  const now = new Date().toISOString();
  const title = payload.title?.trim().slice(0, 72) || 'Untitled client request';
  const briefId = makeId('brief');
  const v1Id = `ver_${briefId.replace(/[^a-zA-Z0-9]/g, '').slice(-6)}_v1`;
  const confirmedCount = sortedItems.filter((i) => i.label === 'confirmed').length;
  const unclearCount = sortedItems.filter((i) => i.label === 'unclear').length;
  const missingCount = sortedItems.filter((i) => i.label === 'missing').length;
  const conflictCount = sortedItems.filter((i) => Boolean(i.contradiction)).length;
  const summaryText = `Initial draft created (${confirmedCount} confirmed, ${unclearCount} unclear, ${missingCount} missing).`;

  const record: BriefRecord = {
    id: briefId,
    title,
    createdAt: now,
    updatedAt: now,
    analysisMode,
    messages,
    items: sortedItems,
    questions,
    versions: [
      {
        versionId: v1Id,
        versionNumber: 1,
        projectId: briefId,
        createdAt: now,
        trigger: 'initial',
        actor: analysisMode === 'gemini' ? 'AI extractor + verifier' : 'Rule-based fallback + verifier',
        actorRole: analysisMode === 'gemini' ? 'ai_system' : 'verification_system',
        previousVersionId: null,
        previousVersionNumber: null,
        changes: [],
        stillUnclearCategories: sortedItems
          .filter((i) => i.label !== 'confirmed')
          .map((i) => i.category),
        summary: summaryText,
        itemsSnapshot: sortedItems.map((it) => ({ ...it })),
      },
    ],
    ruleTrace: trace,
    modelUsed,
  };

  record.briefSections = generateDefaultBriefSections(record);
  record.versions[0].sectionsSnapshot = { ...record.briefSections };
  record.versions[0].deliverablesSnapshot = resolveSnapshotDeliverables(record);
  record.versions[0].contentHash = computeBriefContentHash(record);
  record.scopeEvents = [
    {
      id: makeId('aud'),
      projectId: briefId,
      eventType: 'project_created',
      stage: 'brief_created',
      title: `Project created: ${title}`,
      description: `Initialized brief workspace from client intake.`,
      timestamp: now,
      source: 'BriefReady Intake',
      requirementAffected: 'Full project brief',
      beforeText: null,
      afterText: title,
      approvalStatus: 'draft',
      versionNumber: 1,
      versionId: v1Id,
      actor: 'Developer',
      actorRole: 'developer',
      actorVerified: true,
      immutable: true,
    },
    {
      id: makeId('aud'),
      projectId: briefId,
      eventType: 'message_received',
      stage: 'initial_request',
      title: 'Original client message received',
      description: initialMessage.text.slice(0, 220),
      timestamp: now,
      source: 'Client Message',
      requirementAffected: 'Source message',
      beforeText: null,
      afterText: initialMessage.text.slice(0, 220),
      approvalStatus: 'draft',
      versionNumber: 1,
      versionId: v1Id,
      actor: 'Client',
      actorRole: 'client',
      actorVerified: true,
      immutable: true,
    },
    {
      id: makeId('aud'),
      projectId: briefId,
      eventType: 'ai_extraction_completed',
      stage: 'brief_created',
      title:
        analysisMode === 'gemini'
          ? 'AI extraction completed (Gemini)'
          : 'Rule-based requirement extraction completed',
      description: `Proposed ${payload.items?.length ?? 0} requirement candidate(s) for deterministic quote verification.`,
      timestamp: now,
      source: analysisMode === 'gemini' ? 'Gemini Extractor' : 'Rule-based Extractor',
      requirementAffected: 'Extracted requirements',
      beforeText: null,
      afterText: `${payload.items?.length ?? 0} candidates extracted`,
      approvalStatus: 'draft',
      versionNumber: 1,
      versionId: v1Id,
      actor: analysisMode === 'gemini' ? 'Gemini AI' : 'Rule-based Fallback',
      actorRole: 'ai_system',
      actorVerified: true,
      immutable: true,
    },
    {
      id: makeId('aud'),
      projectId: briefId,
      eventType: 'evidence_verified',
      stage: 'brief_created',
      title: 'Evidence verification completed',
      description: `${confirmedCount} confirmed with exact quotes · ${unclearCount} unclear · ${missingCount} missing${conflictCount > 0 ? ` · ${conflictCount} conflict` : ''}.`,
      timestamp: now,
      source: 'Deterministic Verification Engine',
      requirementAffected: 'All requirements',
      beforeText: 'AI candidates',
      afterText: summaryText,
      approvalStatus: 'draft',
      versionNumber: 1,
      versionId: v1Id,
      actor: 'Verification Engine',
      actorRole: 'verification_system',
      actorVerified: true,
      immutable: true,
    },
  ];
  return record;
}

export function resolveSnapshotDeliverables(
  brief: Pick<BriefRecord, 'items' | 'deliverables'>
): DeliverableItem[] {
  if (brief.deliverables && brief.deliverables.length > 0) {
    return brief.deliverables.map((d) => ({ ...d }));
  }
  return brief.items.map((item) => ({
    id: `del_${item.id}`,
    name: item.category,
    description:
      item.label === 'confirmed' ? item.value : 'Unresolved — to be confirmed with client',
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

export function resolveSnapshotSections(
  brief: Pick<BriefRecord, 'title' | 'items' | 'questions' | 'briefSections'>
): EditableBriefSections {
  return {
    ...generateDefaultBriefSections(brief),
    ...(brief.briefSections ?? {}),
  };
}

export function computeBriefContentHash(
  brief: Pick<
    BriefRecord,
    'title' | 'items' | 'deliverables' | 'questions' | 'briefSections' | 'approvedVersionNumber'
  >
): string {
  const deliverables = resolveSnapshotDeliverables(brief);
  const sections = resolveSnapshotSections(brief);
  const canonical = {
    title: brief.title.trim(),
    approvedVersionNumber: brief.approvedVersionNumber ?? null,
    items: [...brief.items]
      .map((i) => ({
        id: i.id,
        categoryKey: i.categoryKey,
        category: i.category,
        value: i.value,
        label: i.label,
        evidenceStatus:
          i.evidenceStatus ??
          deriveEvidenceStatus({
            label: i.label,
            quoteVerified: i.quoteVerified,
            contradiction: i.contradiction,
          }),
        sourceQuote: i.sourceQuote ?? null,
        quoteVerified: Boolean(i.quoteVerified),
        question: i.question ?? null,
        clientAnswer: i.clientAnswer ?? null,
        contradictionResolved: i.contradiction ? Boolean(i.contradiction.resolved) : null,
        resolutionNote: i.contradiction?.resolutionNote ?? null,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    deliverables: deliverables.map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      completed: Boolean(d.completed),
      isUnresolved: Boolean(d.isUnresolved),
      notes: d.notes,
      clientDependency: d.clientDependency,
    })),
    briefSections: sections,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function sortBriefItems(items: BriefItem[]): BriefItem[] {
  const rank = (it: BriefItem): number => {
    if (it.contradiction && !it.contradiction.resolved) return 0;
    if (it.label === 'confirmed') return 1;
    if (it.label === 'unclear') return 2;
    return 3;
  };
  return [...items].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    return a.priority - b.priority;
  });
}

export function mergeVerifiedReply(
  brief: BriefRecord,
  replyMessage: SourceMessage,
  payload: ReplyMergePayload
): BriefRecord {
  const allMessages = [...brief.messages, replyMessage];
  const trace = [...brief.ruleTrace];
  const nextItems = [...brief.items];
  const changes: VersionChange[] = [];

  for (const raw of payload.updates ?? []) {
    const verified = verifySingleRawItem(raw, allMessages, trace);
    if (!verified) continue;

    const idx = nextItems.findIndex((it) => it.categoryKey === verified.categoryKey);
    if (idx !== -1) {
      const prev = nextItems[idx];
      if (!verified.quoteVerified && !verified.contradiction) continue;

      const labelChanged = prev.label !== verified.label;
      const valueChanged = prev.value !== verified.value;
      const newConflict = !prev.contradiction && Boolean(verified.contradiction);

      if (labelChanged || valueChanged || newConflict) {
        let changeType: VersionChange['changeType'] = 'updated';
        if (verified.contradiction) {
          changeType = 'contradiction';
        } else if (prev.label !== 'confirmed' && verified.label === 'confirmed') {
          changeType = 'newly_confirmed';
        } else if (prev.label === 'missing' && verified.label === 'unclear') {
          changeType = 'upgraded';
        } else if (prev.label === 'confirmed' && verified.label === 'unclear') {
          changeType = 'downgraded';
        }

        changes.push({
          itemId: prev.id,
          category: prev.category,
          previousLabel: prev.label,
          newLabel: verified.label,
          previousValue: prev.value,
          newValue: verified.value,
          newQuote: verified.sourceQuote,
          changeType,
        });

        // Preserve previous evidence snapshot so prior quotes are never silently overwritten
        const prevSnapshot: EvidenceSnapshot = {
          value: prev.value,
          label: prev.label,
          evidenceStatus:
            prev.evidenceStatus ??
            deriveEvidenceStatus({
              label: prev.label,
              quoteVerified: prev.quoteVerified,
              contradiction: prev.contradiction,
            }),
          sourceQuote: prev.sourceQuote,
          sourceMessageId: prev.sourceMessageId,
          recordedAt: new Date().toISOString(),
        };

        nextItems[idx] = {
          ...verified,
          id: prev.id,
          clientAnswer: verified.label === 'confirmed' ? (verified.sourceQuote ?? prev.clientAnswer) : prev.clientAnswer,
          editedByUser: false,
          previousEvidence: [...(prev.previousEvidence ?? []), prevSnapshot],
        };
      }
    } else if (verified.quoteVerified || verified.contradiction) {
      nextItems.push(verified);
      changes.push({
        itemId: verified.id,
        category: verified.category,
        previousLabel: 'missing',
        newLabel: verified.label,
        previousValue: 'To be confirmed',
        newValue: verified.value,
        newQuote: verified.sourceQuote,
        changeType: verified.contradiction ? 'contradiction' : verified.label === 'confirmed' ? 'newly_confirmed' : 'added',
      });
    }
  }

  const sortedItems = sortBriefItems(nextItems);
  const questions = buildQuestionsFromItems(sortedItems, brief.questions);
  const stillUnclearCategories = sortedItems
    .filter((i) => i.label !== 'confirmed')
    .map((i) => i.category);
  const now = new Date().toISOString();
  const prevLatest = brief.versions[brief.versions.length - 1];
  const nextVersionNumber = (prevLatest?.versionNumber ?? brief.versions.length) + 1;
  const nextVersionId = `ver_${brief.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6)}_v${nextVersionNumber}`;

  const sections = {
    ...generateDefaultBriefSections({ title: brief.title, items: sortedItems, questions }),
    ...(brief.briefSections ?? {}),
  };

  const replyEvents = [
    {
      id: makeId('aud'),
      projectId: brief.id,
      eventType: 'message_received' as const,
      stage: 'client_clarification' as const,
      title: `Client reply received (${replyMessage.label})`,
      description: replyMessage.text.slice(0, 220),
      timestamp: now,
      source: 'Client Reply',
      requirementAffected: changes.length > 0 ? changes.map((c) => c.category).join(', ') : 'Clarification thread',
      beforeText: null,
      afterText: replyMessage.text.slice(0, 220),
      approvalStatus: (brief.approvalStatus ?? 'draft').replace(/_/g, ' '),
      versionNumber: changes.length > 0 ? nextVersionNumber : prevLatest?.versionNumber,
      versionId: changes.length > 0 ? nextVersionId : prevLatest?.versionId ?? null,
      actor: 'Client',
      actorRole: 'client' as const,
      actorVerified: true,
      immutable: true,
    },
    {
      id: makeId('aud'),
      projectId: brief.id,
      eventType: 'evidence_verified' as const,
      stage: 'client_clarification' as const,
      title:
        changes.length > 0
          ? `Verified ${changes.length} requirement update${changes.length === 1 ? '' : 's'} from client reply`
          : 'Verified client reply — no requirement wording or status changed',
      description:
        changes.length > 0
          ? changes.map((c) => `${c.category}: ${c.previousLabel} -> ${c.newLabel}`).join('; ')
          : 'Duplicate version skipped because requirement content remained unchanged.',
      timestamp: now,
      source: 'Deterministic Verification Engine',
      requirementAffected: changes.length > 0 ? changes.map((c) => c.category).join(', ') : 'All requirements',
      requirementId: changes[0]?.itemId ?? null,
      beforeText: changes[0] ? `${changes[0].previousLabel}: ${changes[0].previousValue}` : null,
      afterText: changes[0] ? `${changes[0].newLabel}: ${changes[0].newValue}` : null,
      approvalStatus: (brief.approvalStatus ?? 'draft').replace(/_/g, ' '),
      versionNumber: changes.length > 0 ? nextVersionNumber : prevLatest?.versionNumber,
      versionId: changes.length > 0 ? nextVersionId : prevLatest?.versionId ?? null,
      actor: 'Verification Engine',
      actorRole: 'verification_system' as const,
      actorVerified: true,
      immutable: true,
    },
  ];

  const replyDeliverablesSnapshot = resolveSnapshotDeliverables({
    items: sortedItems,
    deliverables: brief.deliverables,
  });
  const replyContentHash = computeBriefContentHash({
    title: brief.title,
    items: sortedItems,
    deliverables: replyDeliverablesSnapshot,
    questions,
    briefSections: sections,
    approvedVersionNumber: brief.approvedVersionNumber ?? null,
  });

  // Prevent creating duplicate versions when zero requirements changed
  const nextVersions =
    changes.length > 0
      ? [
          ...brief.versions,
          {
            versionId: nextVersionId,
            versionNumber: nextVersionNumber,
            projectId: brief.id,
            createdAt: now,
            trigger: 'reply' as const,
            actor: 'Client reply + verifier',
            actorRole: 'verification_system' as const,
            previousVersionId: prevLatest?.versionId ?? null,
            previousVersionNumber: prevLatest?.versionNumber ?? null,
            replyMessageId: replyMessage.id,
            replyText: replyMessage.text,
            changes,
            stillUnclearCategories,
            summary:
              payload.summary ||
              `${changes.length} requirement${changes.length === 1 ? '' : 's'} updated from client reply.`,
            contentHash: replyContentHash,
            itemsSnapshot: sortedItems.map((it) => ({ ...it })),
            deliverablesSnapshot: replyDeliverablesSnapshot,
            sectionsSnapshot: sections,
            approvalStatusSnapshot: brief.approvalStatus ?? 'draft',
            approvedVersionSnapshot: brief.approvedVersionNumber ?? null,
          },
        ]
      : brief.versions;

  const updated: BriefRecord = {
    ...brief,
    updatedAt: now,
    messages: allMessages,
    items: sortedItems,
    questions,
    ruleTrace: trace,
    versions: nextVersions,
    scopeEvents: [...(brief.scopeEvents ?? []), ...replyEvents],
  };

  updated.briefSections = generateDefaultBriefSections(updated);
  return updated;
}
