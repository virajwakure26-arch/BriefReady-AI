import type { DocumentModel, ExportSectionKey } from '../shared/types.js';

const SECTION_TITLES: Record<ExportSectionKey, string> = {
  overview: 'Project Overview',
  requirements: 'Requirements Specification',
  evidence: 'Evidence Verification',
  planning: 'Project Planning & Deliverables',
  clarifications: 'Client Clarifications & Feedback',
  approval: 'Client Approval & Sign-Off Record',
  scope_changes: 'Scope Change Analysis & Decisions',
  ai_trust: 'AI Trust Lab Verification Report',
};

export function escapeHtml(input: string | null | undefined): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '#';
  }
  return '#';
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().slice(0, 10);
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function mdCell(value: string | null | undefined): string {
  return String(value ?? '—')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim() || '—';
}

/**
 * Generates clean, traceable GitHub-Flavored Markdown strictly from DocumentModel.
 */
export function renderDocumentMarkdown(model: DocumentModel): string {
  const lines: string[] = [];

  lines.push(`# ${model.cover.projectName}`);
  lines.push(`**${model.documentTypeLabel}** · Version **v${model.versionNumber}** (\`${model.versionId}\`)`);
  lines.push('');
  lines.push('| Field | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Document ID | \`${model.documentId}\` |`);
  lines.push(`| Project ID | \`${model.projectId}\` |`);
  lines.push(`| Brief Version | v${model.versionNumber} (\`${model.versionId}\`)${model.isHistoricalVersion ? ' — Historical Snapshot' : ''} |`);
  lines.push(`| Document Date | ${formatDateTime(model.generatedAt)} |`);
  lines.push(`| Exported By | ${mdCell(model.exportedBy)} |`);
  lines.push(`| Client Name | ${mdCell(model.cover.clientName ?? 'Not provided')} |`);
  if (model.cover.companyName) {
    lines.push(`| Company / Consultancy | ${mdCell(model.cover.companyName)} |`);
  }
  lines.push(`| Approval Status | ${mdCell(model.cover.approvalStatusLabel)} |`);
  if (model.cover.approvedVersionNumber !== null) {
    lines.push(`| Approved Baseline Version | v${model.cover.approvedVersionNumber} |`);
  }
  lines.push('');

  if (model.isHistoricalVersion) {
    lines.push(
      `> **Historical Snapshot Notice:** This document reflects saved **Version ${model.versionNumber}** (${formatDateTime(model.versionCreatedAt)}). Newer project versions (up to v${model.latestVersionNumber}) are not included.`
    );
    lines.push('');
  }

  if (model.sections.length > 1) {
    lines.push('## Table of Contents');
    model.sections.forEach((sec, idx) => {
      const title = SECTION_TITLES[sec];
      const anchor = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      lines.push(`${idx + 1}. [${title}](#${anchor})`);
    });
    lines.push('');
  }

  for (const sec of model.sections) {
    if (sec === 'overview') {
      lines.push(`## ${SECTION_TITLES.overview}`);
      lines.push(model.overview.description || 'Project description not provided.');
      lines.push('');
      if (model.overview.businessObjectives) {
        lines.push('### Business Objectives', model.overview.businessObjectives, '');
      }
      if (model.overview.targetAudience) {
        lines.push('### Target Audience', model.overview.targetAudience, '');
      }
      if (model.overview.projectGoals) {
        lines.push('### Project Goals', model.overview.projectGoals, '');
      }
      lines.push(
        `- **Total Requirements:** ${model.overview.totalRequirements}`,
        `- **Confirmed (Quote Verified):** ${model.overview.confirmedCount}`,
        `- **Unclear:** ${model.overview.unclearCount}`,
        `- **Missing:** ${model.overview.missingCount}`,
        `- **Conflicts:** ${model.overview.conflictCount}`,
        `- **Source Messages:** ${model.overview.sourceMessageCount}`,
        ''
      );
    }

    if (sec === 'requirements') {
      lines.push(`## ${SECTION_TITLES.requirements}`);
      if (model.requirements.length === 0) {
        lines.push('_No requirements recorded in this version._', '');
      } else {
        for (const group of model.requirementGroups) {
          lines.push(`### ${group.group}`);
          lines.push('| Requirement | Status | Description | Source Quote | Attribution |');
          lines.push('| --- | --- | --- | --- | --- |');
          for (const r of group.items) {
            const attribution = r.isDeveloperEdited
              ? 'Developer edited'
              : r.aiSuggested
                ? 'AI suggested'
                : 'Client sourced';
            lines.push(
              `| ${mdCell(r.title)} | **${r.evidenceStatus}** | ${mdCell(r.description)} | ${r.sourceQuote ? `"${mdCell(r.sourceQuote)}"` : '—'} | ${attribution} |`
            );
          }
          lines.push('');
        }
      }
    }

    if (sec === 'evidence') {
      lines.push(`## ${SECTION_TITLES.evidence}`);
      lines.push(`- Verified client quotations: **${model.evidence.verifiedQuotes.length}**`);
      lines.push(`- Unclear / unsupported requirements: **${model.evidence.unclearOrUnsupported.length}**`);
      lines.push(`- Active contradictions: **${model.evidence.contradictions.length}**`);
      lines.push('');
      if (model.evidence.contradictions.length > 0) {
        lines.push('### Contradictions Requiring Resolution');
        for (const c of model.evidence.contradictions) {
          lines.push(
            `- **${c.title}**: "${c.contradiction?.quoteA}" vs. "${c.contradiction?.quoteB}" — ${c.contradiction?.explanation}`
          );
        }
        lines.push('');
      }
      if (model.requirements.length > 0) {
        lines.push('### Evidence Verification Table');
        lines.push('| Requirement | Status | Supporting Quote | Source Msg | Verification Note |');
        lines.push('| --- | --- | --- | --- | --- |');
        for (const r of model.requirements) {
          lines.push(
            `| ${mdCell(r.title)} | ${r.evidenceStatus} | ${r.sourceQuote ? `"${mdCell(r.sourceQuote)}"` : 'No quote'} | \`${r.sourceMessageId ?? '—'}\` | ${mdCell(r.verificationExplanation ?? (r.quoteVerified ? 'Exact quote matched in source text.' : 'Downgraded: missing exact quote.'))} |`
          );
        }
        lines.push('');
      }
    }

    if (sec === 'planning') {
      lines.push(`## ${SECTION_TITLES.planning}`);
      lines.push('### Budget & Timeline');
      lines.push(
        `- **Budget:** ${model.planning.budget ? `${model.planning.budget.value} (${model.planning.budget.confirmed ? 'Confirmed' : 'Unconfirmed'})` : 'Not provided'}`
      );
      lines.push(
        `- **Timeline:** ${model.planning.timeline ? `${model.planning.timeline.value} (${model.planning.timeline.confirmed ? 'Confirmed' : 'Unconfirmed'})` : 'Not provided'}`
      );
      lines.push('');
      lines.push(`### Deliverables (${model.planning.deliverables.length})`);
      if (model.planning.deliverables.length === 0) {
        lines.push('_No deliverables recorded in this version._', '');
      } else {
        lines.push('| Deliverable | Description | Status | Client Dependency |');
        lines.push('| --- | --- | --- | --- |');
        for (const d of model.planning.deliverables) {
          lines.push(
            `| ${mdCell(d.name)} | ${mdCell(d.description)} | ${d.isUnresolved ? 'Unresolved' : d.completed ? 'Completed' : 'Confirmed'} | ${mdCell(d.clientDependency)} |`
          );
        }
        lines.push('');
      }
      if (model.planning.dependencies.length > 0) {
        lines.push('### Dependencies');
        model.planning.dependencies.forEach((dep) => lines.push(`- ${dep}`));
        lines.push('');
      }
      if (model.planning.missingInformation.length > 0) {
        lines.push('### Missing Information');
        model.planning.missingInformation.forEach((m) =>
          lines.push(`- **${m.category}:** ${m.detail}`)
        );
        lines.push('');
      }
    }

    if (sec === 'clarifications') {
      lines.push(`## ${SECTION_TITLES.clarifications}`);
      if (model.clarifications.items.length === 0) {
        lines.push('_No clarification questions recorded._', '');
      } else {
        lines.push('| Category | Question | Client Response | Status |');
        lines.push('| --- | --- | --- | --- |');
        for (const q of model.clarifications.items) {
          lines.push(
            `| ${mdCell(q.category)} | ${mdCell(q.question)} | ${mdCell(q.clientResponse ?? 'Awaiting client response')} | ${q.status === 'answered' ? 'Answered' : 'Unresolved'} |`
          );
        }
        lines.push('');
      }
      if (model.clarifications.clientFeedbackEntries.length > 0) {
        lines.push('### Client Portal Feedback Log');
        lines.push('| Item | Client Status | Comment / Suggested Wording | Developer Resolution |');
        lines.push('| --- | --- | --- | --- |');
        for (const fb of model.clarifications.clientFeedbackEntries) {
          const text = [fb.comment, fb.suggestedWording ? `Suggested: "${fb.suggestedWording}"` : '']
            .filter(Boolean)
            .join(' · ');
          lines.push(
            `| ${mdCell(fb.targetLabel)} | ${fb.status.replace(/_/g, ' ')} | ${mdCell(text || '—')} | ${mdCell(fb.developerResolution ?? 'pending')} |`
          );
        }
        lines.push('');
      }
    }

    if (sec === 'approval') {
      lines.push(`## ${SECTION_TITLES.approval}`);
      lines.push(`> ${model.approval.distinctionNotice}`);
      lines.push('');
      lines.push('| Attribute | Value |');
      lines.push('| --- | --- |');
      lines.push(`| Approval Status | **${model.approval.approvalStatusLabel}** |`);
      lines.push(`| Exported Brief Version | v${model.versionNumber} (\`${model.versionId}\`) |`);
      lines.push(`| Approved Version Reference | ${model.approval.approvedVersionNumber !== null ? `v${model.approval.approvedVersionNumber}${model.approval.approvedVersionId ? ` (\`${model.approval.approvedVersionId}\`)` : ''}` : 'None — Not yet client approved'} |`);
      lines.push(`| Approval Timestamp | ${model.approval.approvalTimestamp ? formatDateTime(model.approval.approvalTimestamp) : 'Not approved'} |`);
      lines.push(`| Approved By | ${mdCell(model.approval.approvedByName ?? 'Pending client approval')} |`);
      lines.push(`| Unresolved Items at Version | ${model.approval.unresolvedAtApprovalCount} |`);
      if (model.approval.approvalNote) {
        lines.push(`| Client Approval Note | ${mdCell(model.approval.approvalNote)} |`);
      }
      lines.push('');
    }

    if (sec === 'scope_changes') {
      lines.push(`## ${SECTION_TITLES.scope_changes}`);
      if (model.scopeChanges.hasApprovedBaseline) {
        lines.push(
          `**Original Approved Baseline:** v${model.scopeChanges.baselineVersionNumber} (${formatDateTime(model.scopeChanges.baselineApprovedAt)})`
        );
        if (model.scopeChanges.baselineScopeSummary.length > 0) {
          model.scopeChanges.baselineScopeSummary.forEach((b) => lines.push(`- ${b}`));
        }
      } else {
        lines.push('_No client-approved baseline has been locked yet for this project._');
      }
      lines.push('');
      if (model.scopeChanges.entries.length === 0) {
        lines.push('_No scope change requests have been submitted for this project._', '');
      } else {
        lines.push('| Requested Change | Classification | Developer-Approved Estimate | Client Decision | Final Status |');
        lines.push('| --- | --- | --- | --- | --- |');
        for (const ch of model.scopeChanges.entries) {
          const est = ch.developerEstimateApproved
            ? [ch.estimatedHours, ch.estimatedCost, ch.timelineAdjustment].filter(Boolean).join(' · ') || 'Approved (blank)'
            : 'Not yet approved / unestimated';
          lines.push(
            `| ${mdCell(ch.requestedFeature)} | **${ch.classificationLabel}** | ${mdCell(est)} | ${ch.clientDecision} | ${mdCell(ch.finalStatus)} |`
          );
        }
        lines.push('');
      }
    }

    if (sec === 'ai_trust' && model.aiTrustReport) {
      const tr = model.aiTrustReport;
      lines.push(`## ${SECTION_TITLES.ai_trust}`);
      lines.push(`Executed at ${formatDateTime(tr.executedAt)} · Engine: \`${tr.engine}\``);
      lines.push('');
      lines.push('| Metric | Count |');
      lines.push('| --- | --- |');
      lines.push(`| Total Tests Executed | ${tr.totalTests} |`);
      lines.push(`| Passed Tests | ${tr.passedCount} |`);
      lines.push(`| Failed Tests | ${tr.failedCount} |`);
      lines.push(`| Verification Failures Caught | ${tr.verificationFailures ?? 0} |`);
      lines.push(`| Unsupported Claims Detected | ${tr.unsupportedClaimDetections ?? 0} |`);
      lines.push(`| Contradictions Detected | ${tr.contradictionDetections ?? 0} |`);
      lines.push('');
      lines.push('_Note: Metrics reflect exact live test executions. No accuracy percentages are fabricated._');
      lines.push('');
      lines.push('| # | Scenario | Result | Category | Actual Result | Evidence Check |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      tr.cases.forEach((tc, i) => {
        lines.push(
          `| ${tc.testNumber ?? i + 1} | ${mdCell(tc.name)} | **${tc.passed ? 'PASS' : 'FAIL'}** | ${mdCell(tc.category)} | ${mdCell(tc.actualResult)} | ${mdCell(tc.evidenceVerification)} |`
        );
      });
      lines.push('');
    }
  }

  if (model.links.length > 0) {
    lines.push('## Referenced Links');
    model.links.forEach((l) => lines.push(`- [${l.label}](${safeHref(l.url)}) — ${l.url}`));
    lines.push('');
  }

  lines.push('---');
  lines.push(`Generated by **BriefReady** · Core rule: *AI can suggest. Evidence must prove. Humans decide.*`);

  return lines.join('\n');
}

/**
 * Generates canonical, traceable JSON strictly from DocumentModel.
 */
export function renderDocumentJson(model: DocumentModel): string {
  return JSON.stringify(model, null, 2);
}

function statusBadgeHtml(status: string): string {
  const upper = status.toUpperCase();
  if (upper === 'CONFIRMED' || upper === 'IN SCOPE' || upper === 'PASS' || upper === 'APPROVED' || upper === 'ANSWERED') {
    return `<span class="badge badge-confirmed">${escapeHtml(upper)}</span>`;
  }
  if (upper === 'CONFLICT' || upper === 'OUT OF SCOPE' || upper === 'POSSIBLE CONFLICT' || upper === 'FAIL' || upper === 'REJECTED') {
    return `<span class="badge badge-danger">${escapeHtml(upper)}</span>`;
  }
  if (upper === 'MISSING') {
    return `<span class="badge badge-missing">${escapeHtml(upper)}</span>`;
  }
  return `<span class="badge badge-unclear">${escapeHtml(upper)}</span>`;
}

/**
 * Generates a standalone, XSS-safe, print-friendly consultancy HTML document.
 * Styled to mirror BriefReady's Warm Ivory editorial + cobalt design system.
 */
export function renderDocumentHtml(model: DocumentModel): string {
  const tocHtml =
    model.sections.length > 1
      ? `<nav class="toc">
          <div class="eyebrow">Contents</div>
          <ol>
            ${model.sections
              .map(
                (sec, idx) =>
                  `<li><a href="#sec-${escapeHtml(sec)}"><span class="toc-num">0${idx + 1}</span><span>${escapeHtml(SECTION_TITLES[sec])}</span></a></li>`
              )
              .join('')}
          </ol>
        </nav>`
      : '';

  const sectionBlocks: string[] = [];

  for (const sec of model.sections) {
    if (sec === 'overview') {
      sectionBlocks.push(`
        <section id="sec-overview" class="doc-section">
          <div class="eyebrow">Section</div>
          <h2>${escapeHtml(SECTION_TITLES.overview)}</h2>
          <p class="lead">${escapeHtml(model.overview.description)}</p>
          ${model.overview.businessObjectives ? `<h3>Business Objectives</h3><p>${escapeHtml(model.overview.businessObjectives)}</p>` : ''}
          ${model.overview.targetAudience ? `<h3>Target Audience</h3><p>${escapeHtml(model.overview.targetAudience)}</p>` : ''}
          ${model.overview.projectGoals ? `<h3>Project Goals</h3><p>${escapeHtml(model.overview.projectGoals)}</p>` : ''}
          <div class="metric-grid">
            <div class="metric"><span class="metric-label">Requirements</span><span class="metric-value">${model.overview.totalRequirements}</span></div>
            <div class="metric"><span class="metric-label">Confirmed</span><span class="metric-value text-confirmed">${model.overview.confirmedCount}</span></div>
            <div class="metric"><span class="metric-label">Unclear</span><span class="metric-value text-unclear">${model.overview.unclearCount}</span></div>
            <div class="metric"><span class="metric-label">Missing</span><span class="metric-value text-missing">${model.overview.missingCount}</span></div>
            <div class="metric"><span class="metric-label">Conflicts</span><span class="metric-value text-danger">${model.overview.conflictCount}</span></div>
            <div class="metric"><span class="metric-label">Source Messages</span><span class="metric-value">${model.overview.sourceMessageCount}</span></div>
          </div>
        </section>
      `);
    }

    if (sec === 'requirements') {
      const groupsHtml =
        model.requirementGroups.length === 0
          ? `<div class="empty-box">No requirements are recorded in brief version v${model.versionNumber}.</div>`
          : model.requirementGroups
              .map(
                (grp) => `
                <div class="req-group">
                  <h3>${escapeHtml(grp.group)}</h3>
                  <table>
                    <thead>
                      <tr>
                        <th style="width:18%">Requirement</th>
                        <th style="width:12%">Status</th>
                        <th style="width:32%">Description</th>
                        <th style="width:26%">Supporting Client Quote</th>
                        <th style="width:12%">Origin</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${grp.items
                        .map(
                          (r) => `
                          <tr>
                            <td><strong>${escapeHtml(r.title)}</strong></td>
                            <td>${statusBadgeHtml(r.evidenceStatus)}</td>
                            <td>${escapeHtml(r.description)}</td>
                            <td class="quote-cell">${r.sourceQuote ? `&ldquo;${escapeHtml(r.sourceQuote)}&rdquo;` : '<span class="muted">—</span>'}</td>
                            <td class="mono-sm">${r.isDeveloperEdited ? 'Developer edit' : r.aiSuggested ? 'AI suggestion' : 'Client text'}</td>
                          </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              )
              .join('');

      sectionBlocks.push(`
        <section id="sec-requirements" class="doc-section">
          <div class="eyebrow">Specification</div>
          <h2>${escapeHtml(SECTION_TITLES.requirements)}</h2>
          ${groupsHtml}
        </section>
      `);
    }

    if (sec === 'evidence') {
      const conflictHtml =
        model.evidence.contradictions.length > 0
          ? `<div class="callout callout-danger">
              <strong>Active Contradictions (${model.evidence.contradictions.length})</strong>
              <ul>
                ${model.evidence.contradictions
                  .map(
                    (c) =>
                      `<li><strong>${escapeHtml(c.title)}:</strong> &ldquo;${escapeHtml(c.contradiction?.quoteA)}&rdquo; conflicts with &ldquo;${escapeHtml(c.contradiction?.quoteB)}&rdquo; — ${escapeHtml(c.contradiction?.explanation)}</li>`
                  )
                  .join('')}
              </ul>
            </div>`
          : '';

      const evRows =
        model.requirements.length === 0
          ? `<div class="empty-box">No evidence records present in this version.</div>`
          : `<table>
              <thead>
                <tr>
                  <th style="width:18%">Requirement</th>
                  <th style="width:12%">Status</th>
                  <th style="width:28%">Exact Quote</th>
                  <th style="width:14%">Source Ref</th>
                  <th style="width:28%">Verification Explanation</th>
                </tr>
              </thead>
              <tbody>
                ${model.requirements
                  .map(
                    (r) => `
                    <tr>
                      <td><strong>${escapeHtml(r.title)}</strong></td>
                      <td>${statusBadgeHtml(r.evidenceStatus)}</td>
                      <td class="quote-cell">${r.sourceQuote ? `&ldquo;${escapeHtml(r.sourceQuote)}&rdquo;` : '<span class="muted">No quote supplied</span>'}</td>
                      <td class="mono-sm">${escapeHtml(r.sourceMessageId ?? '—')}</td>
                      <td>${escapeHtml(r.verificationExplanation ?? (r.quoteVerified ? 'Verified verbatim in client message.' : 'Downgraded: no exact supporting quotation.'))}</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`;

      sectionBlocks.push(`
        <section id="sec-evidence" class="doc-section">
          <div class="eyebrow">Traceability</div>
          <h2>${escapeHtml(SECTION_TITLES.evidence)}</h2>
          <p class="muted">Rule enforced: No exact quotation from the client message, no CONFIRMED status.</p>
          ${conflictHtml}
          ${evRows}
        </section>
      `);
    }

    if (sec === 'planning') {
      const budgetCard = model.planning.budget
        ? `<div class="meta-card">
            <div class="meta-label">Budget (${model.planning.budget.confirmed ? 'Confirmed' : 'Unconfirmed'})</div>
            <div class="meta-value">${escapeHtml(model.planning.budget.value)}</div>
            ${model.planning.budget.sourceQuote ? `<div class="quote-cell">&ldquo;${escapeHtml(model.planning.budget.sourceQuote)}&rdquo;</div>` : ''}
          </div>`
        : `<div class="meta-card"><div class="meta-label">Budget</div><div class="meta-value muted">Not provided by client</div></div>`;

      const timelineCard = model.planning.timeline
        ? `<div class="meta-card">
            <div class="meta-label">Timeline (${model.planning.timeline.confirmed ? 'Confirmed' : 'Unconfirmed'})</div>
            <div class="meta-value">${escapeHtml(model.planning.timeline.value)}</div>
            ${model.planning.timeline.sourceQuote ? `<div class="quote-cell">&ldquo;${escapeHtml(model.planning.timeline.sourceQuote)}&rdquo;</div>` : ''}
          </div>`
        : `<div class="meta-card"><div class="meta-label">Timeline</div><div class="meta-value muted">Not provided by client</div></div>`;

      sectionBlocks.push(`
        <section id="sec-planning" class="doc-section">
          <div class="eyebrow">Delivery</div>
          <h2>${escapeHtml(SECTION_TITLES.planning)}</h2>
          <div class="two-col">${budgetCard}${timelineCard}</div>
          <h3>Deliverables (${model.planning.deliverables.length})</h3>
          ${
            model.planning.deliverables.length === 0
              ? `<div class="empty-box">No deliverables recorded yet.</div>`
              : `<table>
                  <thead><tr><th>Deliverable</th><th>Description</th><th>Status</th><th>Client Dependency</th></tr></thead>
                  <tbody>
                    ${model.planning.deliverables
                      .map(
                        (d) => `
                        <tr>
                          <td><strong>${escapeHtml(d.name)}</strong></td>
                          <td>${escapeHtml(d.description)}</td>
                          <td>${statusBadgeHtml(d.isUnresolved ? 'UNCLEAR' : d.completed ? 'CONFIRMED' : 'CONFIRMED')}</td>
                          <td>${escapeHtml(d.clientDependency)}</td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
          ${
            model.planning.dependencies.length > 0
              ? `<h3>Dependencies</h3><ul>${model.planning.dependencies.map((dep) => `<li>${escapeHtml(dep)}</li>`).join('')}</ul>`
              : ''
          }
          ${
            model.planning.missingInformation.length > 0
              ? `<h3>Missing Information (${model.planning.missingInformation.length})</h3>
                <ul>${model.planning.missingInformation.map((m) => `<li><strong>${escapeHtml(m.category)}:</strong> ${escapeHtml(m.detail)}</li>`).join('')}</ul>`
              : ''
          }
        </section>
      `);
    }

    if (sec === 'clarifications') {
      const qHtml =
        model.clarifications.items.length === 0
          ? `<div class="empty-box">No clarification questions recorded.</div>`
          : `<table>
              <thead><tr><th style="width:18%">Category</th><th style="width:36%">Question Asked</th><th style="width:32%">Client Response</th><th style="width:14%">Status</th></tr></thead>
              <tbody>
                ${model.clarifications.items
                  .map(
                    (q) => `
                    <tr>
                      <td><strong>${escapeHtml(q.category)}</strong></td>
                      <td>${escapeHtml(q.question)}</td>
                      <td>${q.clientResponse ? escapeHtml(q.clientResponse) : '<span class="muted">Unresolved — awaiting client reply</span>'}</td>
                      <td>${statusBadgeHtml(q.status === 'answered' ? 'ANSWERED' : 'UNCLEAR')}</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`;

      const fbHtml =
        model.clarifications.clientFeedbackEntries.length > 0
          ? `<h3>Client Portal Feedback</h3>
            <table>
              <thead><tr><th>Item</th><th>Client Status</th><th>Comment / Suggestion</th><th>Developer Resolution</th></tr></thead>
              <tbody>
                ${model.clarifications.clientFeedbackEntries
                  .map(
                    (fb) => `
                    <tr>
                      <td><strong>${escapeHtml(fb.targetLabel)}</strong></td>
                      <td>${escapeHtml(fb.status.replace(/_/g, ' '))}</td>
                      <td>${escapeHtml(fb.comment || '—')}${fb.suggestedWording ? `<div class="quote-cell">Suggested wording: &ldquo;${escapeHtml(fb.suggestedWording)}&rdquo;</div>` : ''}</td>
                      <td>${escapeHtml(fb.developerResolution ?? 'pending')}</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
          : '';

      sectionBlocks.push(`
        <section id="sec-clarifications" class="doc-section">
          <div class="eyebrow">Alignment</div>
          <h2>${escapeHtml(SECTION_TITLES.clarifications)}</h2>
          ${qHtml}
          ${fbHtml}
        </section>
      `);
    }

    if (sec === 'approval') {
      sectionBlocks.push(`
        <section id="sec-approval" class="doc-section">
          <div class="eyebrow">Governance</div>
          <h2>${escapeHtml(SECTION_TITLES.approval)}</h2>
          <div class="callout ${model.approval.isVerifiedClientApproved ? 'callout-confirmed' : 'callout-unclear'}">
            <strong>${escapeHtml(model.approval.approvalStatusLabel)}</strong>
            <p>${escapeHtml(model.approval.distinctionNotice)}</p>
          </div>
          <table>
            <tbody>
              <tr><th style="width:32%">Exported Brief Version</th><td>Version v${model.versionNumber} (<span class="mono-sm">${escapeHtml(model.versionId)}</span>)</td></tr>
              <tr><th>Approved Baseline Version</th><td>${model.approval.approvedVersionNumber !== null ? `Version v${model.approval.approvedVersionNumber}${model.approval.approvedVersionId ? ` (<span class="mono-sm">${escapeHtml(model.approval.approvedVersionId)}</span>)` : ''}` : 'None — Not yet client approved'}</td></tr>
              <tr><th>Client Approval Timestamp</th><td>${model.approval.approvalTimestamp ? escapeHtml(formatDateTime(model.approval.approvalTimestamp)) : 'Not approved'}</td></tr>
              <tr><th>Approved By</th><td>${escapeHtml(model.approval.approvedByName ?? 'Pending client approval')}${model.approval.approvedByEmail ? ` (${escapeHtml(model.approval.approvedByEmail)})` : ''}</td></tr>
              <tr><th>Unresolved Requirements</th><td>${model.approval.unresolvedAtApprovalCount}</td></tr>
              ${model.approval.approvalNote ? `<tr><th>Client Note</th><td class="quote-cell">&ldquo;${escapeHtml(model.approval.approvalNote)}&rdquo;</td></tr>` : ''}
            </tbody>
          </table>
        </section>
      `);
    }

    if (sec === 'scope_changes') {
      const baselineHtml = model.scopeChanges.hasApprovedBaseline
        ? `<div class="callout callout-confirmed">
            <strong>Original Approved Baseline: Version v${model.scopeChanges.baselineVersionNumber}</strong>
            <p>Locked on ${escapeHtml(formatDateTime(model.scopeChanges.baselineApprovedAt))}.</p>
            ${
              model.scopeChanges.baselineScopeSummary.length > 0
                ? `<ul>${model.scopeChanges.baselineScopeSummary.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`
                : ''
            }
          </div>`
        : `<div class="callout callout-unclear"><strong>No approved baseline locked yet.</strong><p>Requests below are compared against the current saved brief snapshot.</p></div>`;

      const changesHtml =
        model.scopeChanges.entries.length === 0
          ? `<div class="empty-box">No scope change requests have been recorded for this project.</div>`
          : `<table>
              <thead>
                <tr>
                  <th style="width:20%">Requested Change</th>
                  <th style="width:14%">Classification</th>
                  <th style="width:22%">Differences &amp; Deliverables</th>
                  <th style="width:18%">Developer Estimate</th>
                  <th style="width:12%">Client Decision</th>
                  <th style="width:14%">Final Status</th>
                </tr>
              </thead>
              <tbody>
                ${model.scopeChanges.entries
                  .map((ch) => {
                    const estText = ch.developerEstimateApproved
                      ? [ch.estimatedHours, ch.estimatedCost, ch.timelineAdjustment].filter(Boolean).join(' · ') || 'Approved (no figure)'
                      : 'Not yet estimated / pending approval';
                    return `
                      <tr>
                        <td><strong>${escapeHtml(ch.requestedFeature)}</strong><div class="quote-cell">&ldquo;${escapeHtml(ch.sourceQuote)}&rdquo;</div></td>
                        <td>${statusBadgeHtml(ch.classificationLabel)}</td>
                        <td>${escapeHtml(ch.differenceSummary)}${ch.affectedDeliverables.length > 0 ? `<div class="mono-sm">Affected: ${escapeHtml(ch.affectedDeliverables.join(', '))}</div>` : ''}</td>
                        <td>${escapeHtml(estText)}</td>
                        <td>${escapeHtml(ch.clientDecision)}</td>
                        <td>${escapeHtml(ch.finalStatus)}</td>
                      </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>`;

      sectionBlocks.push(`
        <section id="sec-scope_changes" class="doc-section">
          <div class="eyebrow">Scope Guard</div>
          <h2>${escapeHtml(SECTION_TITLES.scope_changes)}</h2>
          ${baselineHtml}
          ${changesHtml}
        </section>
      `);
    }

    if (sec === 'ai_trust' && model.aiTrustReport) {
      const tr = model.aiTrustReport;
      sectionBlocks.push(`
        <section id="sec-ai_trust" class="doc-section">
          <div class="eyebrow">Verification Suite</div>
          <h2>${escapeHtml(SECTION_TITLES.ai_trust)}</h2>
          <p class="muted">Executed ${escapeHtml(formatDateTime(tr.executedAt))} · Engine: ${escapeHtml(tr.engine)}. Counts reflect actual live tests with zero fabricated accuracy percentages.</p>
          <div class="metric-grid">
            <div class="metric"><span class="metric-label">Total Tests</span><span class="metric-value">${tr.totalTests}</span></div>
            <div class="metric"><span class="metric-label">Passed</span><span class="metric-value text-confirmed">${tr.passedCount}</span></div>
            <div class="metric"><span class="metric-label">Failed</span><span class="metric-value ${tr.failedCount > 0 ? 'text-danger' : ''}">${tr.failedCount}</span></div>
            <div class="metric"><span class="metric-label">Verif. Failures</span><span class="metric-value text-unclear">${tr.verificationFailures ?? 0}</span></div>
            <div class="metric"><span class="metric-label">Unsupported Claims</span><span class="metric-value">${tr.unsupportedClaimDetections ?? 0}</span></div>
            <div class="metric"><span class="metric-label">Contradictions</span><span class="metric-value text-danger">${tr.contradictionDetections ?? 0}</span></div>
          </div>
          <table>
            <thead><tr><th>#</th><th>Scenario</th><th>Result</th><th>Actual Output</th><th>Evidence Verification</th></tr></thead>
            <tbody>
              ${tr.cases
                .map(
                  (tc, i) => `
                  <tr>
                    <td class="mono-sm">${tc.testNumber ?? i + 1}</td>
                    <td><strong>${escapeHtml(tc.name)}</strong><div class="mono-sm">${escapeHtml(tc.category)}</div></td>
                    <td>${statusBadgeHtml(tc.passed ? 'PASS' : 'FAIL')}</td>
                    <td>${escapeHtml(tc.actualResult)}</td>
                    <td>${escapeHtml(tc.evidenceVerification)}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </section>
      `);
    }
  }

  const linksHtml =
    model.links.length > 0
      ? `<section class="doc-section">
          <div class="eyebrow">Appendix</div>
          <h2>Referenced Links</h2>
          <ul>
            ${model.links
              .map(
                (l) =>
                  `<li><a href="${escapeHtml(safeHref(l.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.url)}</a> <span class="muted">— ${escapeHtml(l.label)}</span></li>`
              )
              .join('')}
          </ul>
        </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(model.documentTitle)}</title>
  <style>
    @page {
      size: A4;
      margin: 18mm 16mm 20mm 16mm;
    }
    :root {
      --ink: #141517;
      --ink-muted: #4b4f58;
      --ink-subtle: #6e727c;
      --accent: #1d4ed8;
      --ivory: #f6f3ed;
      --hairline: #dfd9cd;
      --confirmed: #047857;
      --confirmed-bg: #dcfce7;
      --unclear: #b45309;
      --unclear-bg: #fef3c7;
      --missing: #be123c;
      --missing-bg: #ffe4e6;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "DM Sans", "Noto Sans", system-ui, -apple-system, sans-serif;
      color: var(--ink);
      background: #f4f1ea;
      line-height: 1.52;
      font-size: 13px;
    }
    .page-shell {
      max-width: 860px;
      margin: 24px auto;
      background: #ffffff;
      border: 1px solid var(--hairline);
      border-radius: 10px;
      padding: 44px 48px;
      box-shadow: 0 8px 30px rgba(20, 21, 23, 0.06);
    }
    .cover {
      border-bottom: 2px solid var(--ink);
      padding-bottom: 28px;
      margin-bottom: 28px;
      page-break-after: always;
    }
    .cover-bar {
      width: 56px;
      height: 4px;
      background: var(--accent);
      margin-bottom: 20px;
    }
    .eyebrow {
      font-family: "JetBrains Mono", "DejaVu Sans Mono", ui-monospace, monospace;
      font-size: 10px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--accent);
      font-weight: 600;
    }
    h1 {
      font-family: "Fraunces", "Noto Serif", Georgia, serif;
      font-size: 32px;
      line-height: 1.15;
      margin: 10px 0 6px 0;
      letter-spacing: -0.02em;
    }
    h2 {
      font-family: "Fraunces", "Noto Serif", Georgia, serif;
      font-size: 21px;
      margin: 6px 0 12px 0;
      border-bottom: 1px solid var(--hairline);
      padding-bottom: 6px;
    }
    h3 {
      font-size: 13px;
      margin: 16px 0 6px 0;
      color: var(--ink);
    }
    .subtitle {
      font-size: 15px;
      color: var(--ink-muted);
      margin: 0 0 22px 0;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px 24px;
      background: var(--ivory);
      border: 1px solid var(--hairline);
      border-radius: 8px;
      padding: 16px 18px;
    }
    .meta-label {
      font-family: "JetBrains Mono", "DejaVu Sans Mono", ui-monospace, monospace;
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink-subtle);
    }
    .meta-value { font-size: 13px; font-weight: 600; margin-top: 2px; }
    .meta-card {
      background: var(--ivory);
      border: 1px solid var(--hairline);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
    .toc {
      margin: 18px 0 28px 0;
      padding: 16px 18px;
      background: #faf8f4;
      border: 1px solid var(--hairline);
      border-radius: 8px;
      break-inside: avoid;
    }
    .toc ol { list-style: none; padding: 0; margin: 10px 0 0 0; }
    .toc li { margin: 5px 0; }
    .toc a { color: var(--ink); text-decoration: none; display: flex; gap: 10px; font-weight: 500; }
    .toc a:hover { color: var(--accent); }
    .toc-num { font-family: ui-monospace, monospace; font-size: 11px; color: var(--accent); }
    .doc-section { margin-top: 28px; }
    .lead { font-size: 14px; color: var(--ink); }
    .muted { color: var(--ink-subtle); font-size: 12px; }
    .mono-sm { font-family: "JetBrains Mono", "DejaVu Sans Mono", ui-monospace, monospace; font-size: 10px; color: var(--ink-subtle); }
    .quote-cell { font-style: italic; color: var(--ink-muted); }
    .metric-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin: 14px 0 18px 0;
    }
    .metric {
      border: 1px solid var(--hairline);
      border-radius: 8px;
      padding: 10px 12px;
      background: #fcfaf6;
    }
    .metric-label {
      display: block;
      font-family: ui-monospace, monospace;
      font-size: 9px;
      text-transform: uppercase;
      color: var(--ink-subtle);
    }
    .metric-value { display: block; font-size: 20px; font-weight: 700; margin-top: 2px; }
    .text-confirmed { color: var(--confirmed); }
    .text-unclear { color: var(--unclear); }
    .text-missing, .text-danger { color: var(--missing); }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0 16px 0;
      font-size: 12px;
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td {
      border-bottom: 1px solid var(--hairline);
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
      word-break: break-word;
    }
    th {
      background: var(--ivory);
      font-family: ui-monospace, monospace;
      font-size: 9.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-muted);
      font-weight: 600;
    }
    .badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-family: ui-monospace, monospace;
      font-size: 9.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    .badge-confirmed { background: var(--confirmed-bg); color: var(--confirmed); }
    .badge-unclear { background: var(--unclear-bg); color: var(--unclear); }
    .badge-missing, .badge-danger { background: var(--missing-bg); color: var(--missing); }
    .callout {
      border-left: 3px solid var(--accent);
      background: var(--ivory);
      padding: 12px 14px;
      border-radius: 0 6px 6px 0;
      margin: 12px 0;
      break-inside: avoid;
    }
    .callout p { margin: 4px 0 0 0; font-size: 12px; color: var(--ink-muted); }
    .callout-confirmed { border-left-color: var(--confirmed); background: #effaf3; }
    .callout-unclear { border-left-color: var(--unclear); background: #fdf8e7; }
    .callout-danger { border-left-color: var(--missing); background: #fff1f2; }
    .empty-box {
      padding: 14px;
      border: 1px dashed var(--hairline);
      border-radius: 6px;
      color: var(--ink-subtle);
      font-size: 12px;
      background: #faf8f4;
    }
    .doc-footer {
      margin-top: 36px;
      border-top: 1px solid var(--hairline);
      padding-top: 12px;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: var(--ink-subtle);
    }
    @media print {
      body { background: #fff; }
      .page-shell { margin: 0; border: none; box-shadow: none; padding: 0; max-width: 100%; }
      a { color: var(--accent); text-decoration: underline; }
    }
  </style>
</head>
<body>
  <div class="page-shell">
    <header class="cover">
      <div class="cover-bar"></div>
      <div class="eyebrow">BriefReady · ${escapeHtml(model.documentTypeLabel)}</div>
      <h1>${escapeHtml(model.cover.projectName)}</h1>
      <p class="subtitle">Evidence-backed project specification generated from saved version <strong>v${model.versionNumber}</strong> (${escapeHtml(model.versionId)}).</p>
      <div class="meta-grid">
        <div><div class="meta-label">Client Name</div><div class="meta-value">${escapeHtml(model.cover.clientName ?? 'Not provided')}</div></div>
        <div><div class="meta-label">Approval Status</div><div class="meta-value ${model.cover.isVerifiedClientApproved ? 'text-confirmed' : 'text-unclear'}">${escapeHtml(model.cover.approvalStatusLabel)}</div></div>
        <div><div class="meta-label">Prepared By</div><div class="meta-value">${escapeHtml([model.cover.developerName, model.cover.companyName].filter(Boolean).join(' · ') || 'BriefReady Workspace')}</div></div>
        <div><div class="meta-label">Document Created</div><div class="meta-value">${escapeHtml(formatDate(model.cover.createdDate))}</div></div>
        <div><div class="meta-label">Brief Version</div><div class="meta-value">Version v${model.versionNumber}${model.isHistoricalVersion ? ' (Historical Snapshot)' : ''}</div></div>
        <div><div class="meta-label">Project ID</div><div class="meta-value mono-sm">${escapeHtml(model.projectId)}</div></div>
      </div>
      ${
        model.isHistoricalVersion
          ? `<div class="callout callout-unclear" style="margin-top:16px;"><strong>Historical Version Snapshot</strong><p>Generated strictly from saved Version ${model.versionNumber} (${escapeHtml(formatDateTime(model.versionCreatedAt))}). Newer versions (up to v${model.latestVersionNumber}) are excluded.</p></div>`
          : ''
      }
    </header>

    ${tocHtml}
    ${sectionBlocks.join('\n')}
    ${linksHtml}

    <footer class="doc-footer">
      <span>BriefReady · ${escapeHtml(model.cover.projectName)} (v${model.versionNumber})</span>
      <span>Document ID: ${escapeHtml(model.documentId)} · AI can suggest. Evidence must prove. Humans decide.</span>
    </footer>
  </div>
</body>
</html>`;
}
