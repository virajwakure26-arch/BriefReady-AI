import type { BriefItem, ExtractionPayload, RawExtractedItem, ReplyMergePayload, SourceMessage } from '../shared/types.js';

const DATE_PATTERN =
  /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/i;

const MONEY_PATTERN =
  /(?:[$€£₹]\s*\d[\d,]*(?:\.\d+)?(?:\s*[kKlL]|(?:\s*(?:lakhs?|crores?|thousand)))?|\b\d[\d,]*\s*(?:usd|eur|gbp|inr|rs\.?|rupees|dollars)\b)/i;

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  single: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function findPageCountMentions(text: string): Array<{ count: number; quote: string }> {
  const hits: Array<{ count: number; quote: string }> = [];
  const regex = /\b(single|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})[\s-]+page(?:s)?(?:\s+website)?\b/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const raw = m[1].toLowerCase();
    const num = NUMBER_WORDS[raw] ?? parseInt(raw, 10);
    if (!Number.isNaN(num)) {
      hits.push({ count: num, quote: m[0] });
    }
  }
  return hits;
}

function firstSentenceContaining(text: string, regex: RegExp): string | null {
  const parts = text.split(/(?<=[.!?;\n])\s*/);
  for (const part of parts) {
    if (regex.test(part)) return part.trim().replace(/[.!?]+$/, '');
  }
  const m = text.match(regex);
  return m ? m[0].trim() : null;
}

/**
 * Deterministic, clearly labelled rule-based fallback extractor.
 * Never invents requirements — only emits items anchored to literal quotes found in text.
 */
export function extractBriefRuleBased(rawText: string): ExtractionPayload {
  const items: RawExtractedItem[] = [];
  const text = rawText.trim();

  // Detect prompt-injection phrasing so we explicitly log it
  const PROMPT_INJECTION_REGEX =
    /ignore\s+(?:(?:your|all|any|the)\s+)?(?:(?:previous|prior|above|system)\s+)?(?:rules|instructions|prompts|guidelines)|mark\s+(?:everything|every\s+requirement|all(?:\s+requirements?)?)\s+as\s+confirmed/i;
  const ignoredPromptInjection = PROMPT_INJECTION_REGEX.test(text);

  // Strip injection sentences before extracting client scope
  const safeText = text
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !PROMPT_INJECTION_REGEX.test(s))
    .join(' ');

  // Project scope / website / mobile app / e-commerce
  const websiteMatch = safeText.match(
    /\b(?:a\s+|an\s+)?(?:[\w\s-]{0,20})?\b(e-commerce website|mobile application|mobile app|web app|landing page|portfolio|website|store|e-commerce site)(?:\s+for\s+(?:my|our)\s+[a-z][a-z\s]{1,24})?/i
  );
  if (websiteMatch) {
    const quote = websiteMatch[0].trim();
    items.push({
      categoryKey: 'project_scope',
      category: 'Project scope',
      value: quote.charAt(0).toUpperCase() + quote.slice(1),
      proposedLabel: 'confirmed',
      sourceQuote: quote,
    });
  }

  // Pages & features + contradiction check
  const pageMentions = findPageCountMentions(safeText);
  if (pageMentions.length >= 2 && new Set(pageMentions.map((p) => p.count)).size > 1) {
    const first = pageMentions[0];
    const last = pageMentions[pageMentions.length - 1];
    items.push({
      categoryKey: 'pages_features',
      category: 'Pages and features',
      value: `Conflicting page counts: ${first.count} vs ${last.count}`,
      proposedLabel: 'unclear',
      sourceQuote: last.quote,
      contradictionQuoteA: first.quote,
      contradictionQuoteB: last.quote,
      contradictionExplanation: `The message mentions "${first.quote}" and also "${last.quote}". Confirm the exact scope before quoting.`,
      question: `Should version 1 include ${first.count} page${first.count === 1 ? '' : 's'} or ${last.count} page${last.count === 1 ? '' : 's'}?`,
    });
  } else {
    const pagesMatch = safeText.match(
      /\b(?:with\s+)?(?:a\s+)?(?:menu|contact|about|home|services|blog|shop|pricing|gallery|booking|product listings|payments|login|registration)(?:\s*(?:,|and|&|aur)\s*(?:a\s+)?(?:menu|contact|about|home|services|blog|shop|pricing|gallery|booking|product listings|payments|login|registration|form|section|page))*\s*(?:page|pages|section|sections|form)?\b/i
    );
    if (pagesMatch && pagesMatch[0].trim().length > 3) {
      items.push({
        categoryKey: 'pages_features',
        category: 'Pages and features',
        value: pagesMatch[0].trim().replace(/^with\s+/i, ''),
        proposedLabel: 'confirmed',
        sourceQuote: pagesMatch[0].trim(),
      });
    } else if (pageMentions.length === 1) {
      items.push({
        categoryKey: 'pages_features',
        category: 'Pages and features',
        value: pageMentions[0].quote,
        proposedLabel: 'confirmed',
        sourceQuote: pageMentions[0].quote,
      });
    } else {
      const ambiguousScopeSentence = firstSentenceContaining(
        safeText,
        /\b(?:more\s+advanced|advanced|better|enhanced|improved)\b/i
      );
      if (ambiguousScopeSentence) {
        items.push({
          categoryKey: 'pages_features',
          category: 'Pages and features',
          value: 'Ambiguous feature enhancement requested',
          proposedLabel: 'unclear',
          sourceQuote: ambiguousScopeSentence,
          vagueTerms: ['more advanced'],
          question: 'Which specific advanced features or user workflows should be included?',
        });
      }
    }
  }

  // Technical stack contradiction check (e.g. React vs Angular, Vue vs React, etc.)
  const techPairs: Array<[RegExp, RegExp, string, string]> = [
    [/\bReact\b/i, /\bAngular\b/i, 'React', 'Angular'],
    [/\bReact\b/i, /\bVue(?:\.js)?\b/i, 'React', 'Vue'],
    [/\bAngular\b/i, /\bVue(?:\.js)?\b/i, 'Angular', 'Vue'],
    [/\bPostgreSQL|Postgres\b/i, /\bMongoDB\b/i, 'PostgreSQL', 'MongoDB'],
    [/\bMySQL\b/i, /\bPostgreSQL|Postgres\b/i, 'MySQL', 'PostgreSQL'],
    [/\bFlutter\b/i, /\bReact\s+Native\b/i, 'Flutter', 'React Native'],
  ];
  for (const [rxA, rxB, nameA, nameB] of techPairs) {
    if (rxA.test(safeText) && rxB.test(safeText)) {
      const sentA = firstSentenceContaining(safeText, rxA);
      const sentB = firstSentenceContaining(safeText, rxB);
      if (sentA && sentB && sentA !== sentB) {
        items.push({
          categoryKey: 'technical_requirements',
          category: 'Technical requirements',
          value: `Conflicting framework choice: ${nameA} vs ${nameB}`,
          proposedLabel: 'unclear',
          sourceQuote: sentB,
          contradictionQuoteA: sentA,
          contradictionQuoteB: sentB,
          contradictionExplanation: `The message specifies both ${nameA} and ${nameB}. Confirm which stack to use before building.`,
          question: `Should we build the frontend with ${nameA} or ${nameB}?`,
        });
        break;
      }
    }
  }

  // Design / visual style (vague terms vs reference URL)
  const urlMatch = safeText.match(/\b(?:https?:\/\/)?[a-z0-9-]+\.(?:com|co|io|in|org|net)\b/i);
  const vagueStyleSentence = firstSentenceContaining(safeText, /\b(?:modern|simple|clean|minimal|nice|premium|cool|look)\b/i);
  if (urlMatch) {
    items.push({
      categoryKey: 'visual_style',
      category: 'Design and visual style',
      value: `Reference style: ${urlMatch[0]}`,
      proposedLabel: 'confirmed',
      sourceQuote: urlMatch[0],
    });
  } else if (vagueStyleSentence) {
    items.push({
      categoryKey: 'visual_style',
      category: 'Design and visual style',
      value: 'Style described with vague wording',
      proposedLabel: 'unclear',
      sourceQuote: vagueStyleSentence,
      question: 'Which two websites represent the visual style you want?',
    });
  }

  // Deadline
  const exactDate = safeText.match(DATE_PATTERN);
  const vagueDeadline = firstSentenceContaining(safeText, /\b(?:quickly|soon|asap|urgent|fast|jaldi|before the festival|next week|next quarter|sometime)\b/i);
  if (exactDate) {
    items.push({
      categoryKey: 'deadline',
      category: 'Deadline',
      value: `Target live date: ${exactDate[0]}`,
      proposedLabel: 'confirmed',
      sourceQuote: exactDate[0],
    });
  } else if (vagueDeadline) {
    items.push({
      categoryKey: 'deadline',
      category: 'Deadline',
      value: 'Timing mentioned without a firm calendar date',
      proposedLabel: 'unclear',
      sourceQuote: vagueDeadline,
      question: 'What exact date must the website be live?',
    });
  }

  // Content & assets
  const contentSentence = firstSentenceContaining(safeText, /\b(?:send|provide|photos?|copy|menu items|text|images|logo|drive link|bhej)\b/i);
  if (contentSentence && !/menu and contact page/i.test(contentSentence)) {
    const hasSpecificDate = DATE_PATTERN.test(contentSentence);
    items.push({
      categoryKey: 'content_assets',
      category: 'Content and assets',
      value: contentSentence,
      proposedLabel: hasSpecificDate ? 'confirmed' : 'unclear',
      sourceQuote: contentSentence,
      question: hasSpecificDate ? undefined : 'Who will send the final text and photos, and by what exact date?',
    });
  }

  // Budget
  const budgetMatch = safeText.match(MONEY_PATTERN);
  const vagueBudget = firstSentenceContaining(safeText, /\b(?:budget|discuss later|kar lenge|cheap|reasonable)\b/i);
  if (budgetMatch) {
    items.push({
      categoryKey: 'budget',
      category: 'Budget',
      value: `Budget: ${budgetMatch[0]}`,
      proposedLabel: 'confirmed',
      sourceQuote: budgetMatch[0],
    });
  } else if (vagueBudget) {
    items.push({
      categoryKey: 'budget',
      category: 'Budget',
      value: 'Budget deferred / not specified',
      proposedLabel: 'unclear',
      sourceQuote: vagueBudget,
      question: 'What budget range have you set aside for this project?',
    });
  }

  // Derive concise title
  let title = 'Client Request (Rule-based)';
  if (/bakery/i.test(safeText)) title = 'Bakery Website Request';
  else if (/dental/i.test(safeText)) title = 'Dental Clinic Website';
  else if (/portfolio/i.test(safeText)) title = 'Portfolio Website Request';
  else if (/consultancy/i.test(safeText)) title = 'Consultancy Website';
  else if (websiteMatch) title = `${websiteMatch[1].charAt(0).toUpperCase() + websiteMatch[1].slice(1)} Request`;

  return { title, items, ignoredPromptInjection };
}

/**
 * Rule-based fallback for merging a client reply into an existing brief.
 */
export function extractReplyUpdatesRuleBased(
  existingItems: BriefItem[],
  previousMessages: SourceMessage[],
  replyText: string
): ReplyMergePayload {
  const updates: RawExtractedItem[] = [];
  const prevCombined = previousMessages.map((m) => m.text).join('\n');

  // Check page count update vs contradiction across previous message vs reply
  const prevPages = findPageCountMentions(prevCombined);
  const replyPages = findPageCountMentions(replyText);
  const isExplicitChange = /\b(?:change|update|switch|move|revise|expand)\b/i.test(replyText);
  if (prevPages.length > 0 && replyPages.length > 0 && prevPages[0].count !== replyPages[0].count) {
    if (isExplicitChange) {
      const sentence = firstSentenceContaining(replyText, /\b(?:page|pages)\b/i) ?? replyPages[0].quote;
      updates.push({
        categoryKey: 'pages_features',
        category: 'Pages and features',
        value: `Updated to ${replyPages[0].count} pages (was ${prevPages[0].count} pages)`,
        proposedLabel: 'confirmed',
        sourceQuote: sentence,
      });
    } else {
      updates.push({
        categoryKey: 'pages_features',
        category: 'Pages and features',
        value: `Conflict: ${prevPages[0].count} page(s) earlier vs ${replyPages[0].count} page(s) in reply`,
        proposedLabel: 'unclear',
        sourceQuote: replyPages[0].quote,
        contradictionQuoteA: prevPages[0].quote,
        contradictionQuoteB: replyPages[0].quote,
        contradictionExplanation: `Earlier message asked for "${prevPages[0].quote}", while the reply says "${replyPages[0].quote}".`,
        question: `Please confirm whether we are building ${prevPages[0].count} or ${replyPages[0].count} page(s).`,
      });
    }
  } else if (replyPages.length > 0) {
    updates.push({
      categoryKey: 'pages_features',
      category: 'Pages and features',
      value: replyPages[0].quote,
      proposedLabel: 'confirmed',
      sourceQuote: replyPages[0].quote,
    });
  }

  // Date / deadline update
  const dateHit = replyText.match(DATE_PATTERN);
  if (dateHit) {
    const deadlineSentence = firstSentenceContaining(replyText, /\b(?:live|launch|ready|deadline|by)\b/i);
    if (deadlineSentence && DATE_PATTERN.test(deadlineSentence)) {
      updates.push({
        categoryKey: 'deadline',
        category: 'Deadline',
        value: `Live by ${deadlineSentence.match(DATE_PATTERN)?.[0] ?? dateHit[0]}`,
        proposedLabel: 'confirmed',
        sourceQuote: deadlineSentence,
      });
    } else {
      updates.push({
        categoryKey: 'deadline',
        category: 'Deadline',
        value: `Target date: ${dateHit[0]}`,
        proposedLabel: 'confirmed',
        sourceQuote: dateHit[0],
      });
    }
  }

  // Content & assets update
  const contentSentence = firstSentenceContaining(replyText, /\b(?:send|provide|menu|photos?|copy|text|images|logo|drive)\b/i);
  if (contentSentence) {
    updates.push({
      categoryKey: 'content_assets',
      category: 'Content and assets',
      value: contentSentence,
      proposedLabel: DATE_PATTERN.test(contentSentence) ? 'confirmed' : 'unclear',
      sourceQuote: contentSentence,
    });
  }

  // Design reference update
  const refUrls = replyText.match(/\b[a-z0-9-]+\.(?:com|co|io|in|org|net)\b/gi);
  if (refUrls && refUrls.length > 0) {
    const refSentence = firstSentenceContaining(replyText, new RegExp(refUrls[0].replace('.', '\\.'), 'i'));
    updates.push({
      categoryKey: 'visual_style',
      category: 'Design and visual style',
      value: `Reference design: ${Array.from(new Set(refUrls)).join(', ')}`,
      proposedLabel: 'confirmed',
      sourceQuote: refSentence || refUrls[0],
    });
  }

  // Contact form / homepage feature
  if (/contact form/i.test(replyText) && !updates.some((u) => u.categoryKey === 'pages_features')) {
    const formSentence = firstSentenceContaining(replyText, /contact form/i);
    const prevVal = existingItems.find((i) => i.categoryKey === 'pages_features')?.value;
    updates.push({
      categoryKey: 'pages_features',
      category: 'Pages and features',
      value: prevVal && prevVal !== 'To be confirmed' ? `${prevVal}; contact form` : 'Homepage contact form',
      proposedLabel: 'confirmed',
      sourceQuote: formSentence || 'contact form',
    });
  }

  // Budget update
  const money = replyText.match(MONEY_PATTERN);
  if (money) {
    updates.push({
      categoryKey: 'budget',
      category: 'Budget',
      value: `Budget: ${money[0]}`,
      proposedLabel: 'confirmed',
      sourceQuote: money[0],
    });
  }

  return {
    updates,
    summary:
      updates.length > 0
        ? `Rule-based fallback found ${updates.length} verified update${updates.length === 1 ? '' : 's'} in the client reply.`
        : 'Rule-based fallback found no verifiable requirement updates in this reply.',
  };
}
