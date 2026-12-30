import type { BriefRecord } from '../../shared/types.js';

export interface SensitiveMatch {
  label: string;
  excerpt: string;
}

const SENSITIVE_CHECKS: Array<{ label: string; regex: RegExp }> = [
  { label: 'possible password', regex: /\b(?:password|passwd|pwd)\s*[:=]\s*\S+/i },
  { label: 'possible card number', regex: /\b(?:\d[ -]*?){13,16}\b/ },
  { label: 'possible CVV or PIN', regex: /\b(?:cvv|cvc|upi\s*pin|atm\s*pin|otp)\s*[:=]?\s*\d{3,6}\b/i },
  { label: 'possible API key or secret', regex: /\b(?:AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z]{20,}|ghp_[0-9A-Za-z]{20,})\b/ },
  { label: 'possible bank account detail', regex: /\b(?:ifsc|iban|routing\s*(?:no|number)?)\s*[:=]?\s*[A-Z0-9]{6,}/i },
];

export function detectSensitiveData(text: string): SensitiveMatch[] {
  const hits: SensitiveMatch[] = [];
  for (const check of SENSITIVE_CHECKS) {
    const match = text.match(check.regex);
    if (match) {
      hits.push({
        label: check.label,
        excerpt: match[0].length > 24 ? `${match[0].slice(0, 10)}…${match[0].slice(-4)}` : match[0],
      });
    }
  }
  return hits;
}

/**
 * Formats open questions into the exact plain, polite message shown in the BriefReady proposal (p.4).
 */
export function formatClientQuestionsMessage(brief: BriefRecord): string {
  const open = brief.questions.filter((q) => !q.answered);
  if (open.length === 0) {
    return 'All questions are currently confirmed — nothing left to ask!';
  }
  const lines = open.map((q, idx) => `${idx + 1}. ${q.text}`);
  return `Hi! Before I start, can you help me with a few things?\n${lines.join('\n')}`;
}

/**
 * Formats the deliverables brief using STRICTLY Confirmed details only;
 * everything else explicitly reads "To be confirmed".
 */
export function formatAgreedBriefMarkdown(brief: BriefRecord): string {
  const confirmed = brief.items.filter((i) => i.label === 'confirmed');
  const pending = brief.items.filter((i) => i.label !== 'confirmed');

  const lines: string[] = [
    `# Project Brief: ${brief.title}`,
    `Generated with BriefReady · Every confirmed item is backed by a verbatim client quote.`,
    '',
    '## Confirmed Requirements',
  ];

  if (confirmed.length === 0) {
    lines.push('- No requirements have been confirmed with exact quotes yet.');
  } else {
    for (const item of confirmed) {
      const quote = item.sourceQuote ? ` — Quote: "${item.sourceQuote}"` : '';
      lines.push(`- **${item.category}:** ${item.value}${quote}`);
    }
  }

  lines.push('', '## Pending Confirmation (To Be Confirmed)');
  if (pending.length === 0) {
    lines.push('- None — all checklist items are confirmed.');
  } else {
    for (const item of pending) {
      const statusNote = item.contradiction
        ? 'Conflict — needs clarification'
        : item.label === 'unclear'
          ? 'Unclear — to be confirmed'
          : 'To be confirmed';
      lines.push(`- **${item.category}:** ${statusNote}`);
      if (item.contradiction) {
        lines.push(`  - Statement A: "${item.contradiction.quoteA}"`);
        lines.push(`  - Statement B: "${item.contradiction.quoteB}"`);
      }
      if (item.question) {
        lines.push(`  - Open question: ${item.question}`);
      }
    }
  }

  lines.push('', '## Deliverables Checklist');
  if (confirmed.length === 0) {
    lines.push('- [ ] Confirm initial scope before building');
  } else {
    for (const item of confirmed) {
      lines.push(`- [ ] ${item.category}: ${item.value}`);
    }
  }
  for (const item of pending.filter((p) => p.priority <= 2)) {
    lines.push(`- [ ] ${item.category}: To be confirmed`);
  }

  return lines.join('\n');
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
