import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import type { DocumentModel, ExportSectionKey } from '../shared/types.js';

const FONT_PATHS = {
  sans: '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
  sansBold: '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
  sansItalic: '/usr/share/fonts/truetype/noto/NotoSans-Italic.ttf',
  serif: '/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf',
  serifBold: '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf',
  mono: '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  devanagari: '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
};

const COLORS = {
  ink: '#141517',
  inkMuted: '#4b4f58',
  inkSubtle: '#6e727c',
  accent: '#1d4ed8',
  ivory: '#f6f3ed',
  ivoryAlt: '#faf8f4',
  hairline: '#dfd9cd',
  confirmed: '#047857',
  confirmedBg: '#dcfce7',
  unclear: '#b45309',
  unclearBg: '#fef3c7',
  missing: '#be123c',
  missingBg: '#ffe4e6',
  white: '#ffffff',
};

const SECTION_TITLES: Record<ExportSectionKey, string> = {
  overview: 'Project Overview',
  requirements: 'Requirements Specification',
  evidence: 'Evidence Verification',
  planning: 'Project Planning & Deliverables',
  clarifications: 'Client Clarifications & Feedback',
  approval: 'Client Approval & Sign-Off Record',
  scope_changes: 'Scope Change Report',
  ai_trust: 'AI Trust Lab Report',
};

interface FontSet {
  sans: string;
  sansBold: string;
  sansItalic: string;
  serifBold: string;
  mono: string;
  unicodeLoaded: boolean;
  devanagariLoaded: boolean;
}

function registerFonts(doc: PDFKit.PDFDocument): FontSet {
  try {
    if (
      fs.existsSync(FONT_PATHS.sans) &&
      fs.existsSync(FONT_PATHS.sansBold) &&
      fs.existsSync(FONT_PATHS.serifBold)
    ) {
      doc.registerFont('BRSans', FONT_PATHS.sans);
      doc.registerFont('BRSansBold', FONT_PATHS.sansBold);
      doc.registerFont(
        'BRSansItalic',
        fs.existsSync(FONT_PATHS.sansItalic) ? FONT_PATHS.sansItalic : FONT_PATHS.sans
      );
      doc.registerFont('BRSerifBold', FONT_PATHS.serifBold);
      doc.registerFont(
        'BRMono',
        fs.existsSync(FONT_PATHS.mono) ? FONT_PATHS.mono : FONT_PATHS.sans
      );
      let devanagariLoaded = false;
      if (fs.existsSync(FONT_PATHS.devanagari)) {
        doc.registerFont('BRDeva', FONT_PATHS.devanagari);
        devanagariLoaded = true;
      }
      return {
        sans: 'BRSans',
        sansBold: 'BRSansBold',
        sansItalic: 'BRSansItalic',
        serifBold: 'BRSerifBold',
        mono: 'BRMono',
        unicodeLoaded: true,
        devanagariLoaded,
      };
    }
  } catch {
    // Fallback cleanly to built-in PDF fonts
  }
  return {
    sans: 'Helvetica',
    sansBold: 'Helvetica-Bold',
    sansItalic: 'Helvetica-Oblique',
    serifBold: 'Times-Bold',
    mono: 'Courier',
    unicodeLoaded: false,
    devanagariLoaded: false,
  };
}

function cleanPdfText(raw: string | null | undefined, unicodeLoaded: boolean): string {
  const s = String(raw ?? '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n');
  if (unicodeLoaded) {
    // Strip supplementary-plane emojis that NotoSans TTF does not contain so PDFKit never drops glyphs
    return s.replace(/[\u{1F000}-\u{1FFFF}]/gu, '');
  }
  return s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/→/g, '->')
    .replace(/·/g, ' - ')
    .replace(/₹/g, 'INR ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}

function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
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
  return `${d.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function statusPalette(status: string): { fg: string; bg: string } {
  const up = status.toUpperCase();
  if (up === 'CONFIRMED' || up === 'IN SCOPE' || up === 'PASS' || up === 'APPROVED' || up === 'ANSWERED') {
    return { fg: COLORS.confirmed, bg: COLORS.confirmedBg };
  }
  if (up === 'CONFLICT' || up === 'OUT OF SCOPE' || up === 'POSSIBLE CONFLICT' || up === 'FAIL' || up === 'REJECTED') {
    return { fg: COLORS.missing, bg: COLORS.missingBg };
  }
  if (up === 'MISSING') {
    return { fg: COLORS.missing, bg: COLORS.missingBg };
  }
  return { fg: COLORS.unclear, bg: COLORS.unclearBg };
}

/**
 * Generates a real, multi-page, consultancy-grade PDF Buffer using PDFKit.
 * Includes cover page, clickable Table of Contents with exact resolved page numbers,
 * repeating headers on multi-page tables, status badges, running headers/footers,
 * and full Unicode support via system Noto fonts.
 */
export function generateDocumentPdfBuffer(model: DocumentModel): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    try {
      const PAGE_W = 595.28; // A4 width pt
      const PAGE_H = 841.89; // A4 height pt
      const MARGIN_X = 46;
      const TOP_Y = 58;
      const BOTTOM_LIMIT = PAGE_H - 54;
      const CONTENT_W = PAGE_W - MARGIN_X * 2;

      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: TOP_Y, bottom: 52, left: MARGIN_X, right: MARGIN_X },
        bufferPages: true,
        info: {
          Title: model.documentTitle,
          Author: model.cover.developerName || model.exportedBy || 'BriefReady',
          Subject: `${model.documentTypeLabel} — Version v${model.versionNumber}`,
          Creator: 'BriefReady Document Engine',
          Keywords: `BriefReady, ${model.projectId}, v${model.versionNumber}, ${model.documentType}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const fonts = registerFonts(doc);
      const t = (val: string | null | undefined) => cleanPdfText(val, fonts.unicodeLoaded);
      const pickBodyFont = (text: string) =>
        fonts.devanagariLoaded && hasDevanagari(text) ? 'BRDeva' : fonts.sans;

      // Track section start pages (0-based buffered page indices) for Table of Contents
      const sectionStartPages = new Map<ExportSectionKey, number>();
      const tocEntriesPlaceholder: Array<{
        key: ExportSectionKey;
        title: string;
        tocPageIdx: number;
        y: number;
      }> = [];

      const getCurrentPageIndex = () => doc.bufferedPageRange().count - 1;

      const ensureSpace = (neededHeight: number) => {
        if (doc.y + neededHeight > BOTTOM_LIMIT) {
          doc.addPage();
          doc.y = TOP_Y;
        }
      };

      const drawSectionHeading = (key: ExportSectionKey, eyebrow: string, title: string) => {
        if (doc.y > BOTTOM_LIMIT - 110) {
          doc.addPage();
          doc.y = TOP_Y;
        }
        const pageIdx = getCurrentPageIndex();
        sectionStartPages.set(key, pageIdx);

        // Register clickable internal PDF destination for TOC links
        doc.addNamedDestination(`sec_${key}`);

        doc.font(fonts.mono).fontSize(7.5).fillColor(COLORS.accent).text(t(eyebrow.toUpperCase()), MARGIN_X, doc.y, {
          width: CONTENT_W,
        });
        doc.y += 2;
        doc.font(fonts.serifBold).fontSize(17).fillColor(COLORS.ink).text(t(title), MARGIN_X, doc.y, {
          width: CONTENT_W,
        });
        doc.y += 4;
        doc
          .moveTo(MARGIN_X, doc.y)
          .lineTo(MARGIN_X + CONTENT_W, doc.y)
          .lineWidth(1)
          .strokeColor(COLORS.hairline)
          .stroke();
        doc.y += 10;
      };

      const drawSubheading = (title: string) => {
        ensureSpace(28);
        doc.y += 6;
        doc.font(fonts.sansBold).fontSize(10.5).fillColor(COLORS.ink).text(t(title), MARGIN_X, doc.y, {
          width: CONTENT_W,
        });
        doc.y += 5;
      };

      const drawParagraph = (text: string, color = COLORS.inkMuted, size = 9) => {
        const cleaned = t(text);
        if (!cleaned.trim()) return;
        const font = pickBodyFont(cleaned);
        doc.font(font).fontSize(size);
        const h = doc.heightOfString(cleaned, { width: CONTENT_W, lineGap: 2 });
        ensureSpace(Math.min(h + 8, BOTTOM_LIMIT - TOP_Y));
        doc.font(font).fontSize(size).fillColor(color).text(cleaned, MARGIN_X, doc.y, {
          width: CONTENT_W,
          lineGap: 2,
        });
        doc.y += 6;
      };

      const drawCallout = (
        title: string,
        body: string,
        borderColor: string,
        bgColor: string
      ) => {
        const tTitle = t(title);
        const tBody = t(body);
        doc.font(fonts.sansBold).fontSize(9);
        const th = doc.heightOfString(tTitle, { width: CONTENT_W - 24 });
        doc.font(pickBodyFont(tBody)).fontSize(8.2);
        const bh = tBody ? doc.heightOfString(tBody, { width: CONTENT_W - 24, lineGap: 1.5 }) : 0;
        const boxH = th + bh + 18;
        ensureSpace(boxH + 8);
        const y0 = doc.y;
        doc.roundedRect(MARGIN_X, y0, CONTENT_W, boxH, 4).fillAndStroke(bgColor, COLORS.hairline);
        doc.rect(MARGIN_X, y0, 3.5, boxH).fill(borderColor);
        doc.font(fonts.sansBold).fontSize(9).fillColor(borderColor).text(tTitle, MARGIN_X + 12, y0 + 7, {
          width: CONTENT_W - 24,
        });
        if (tBody) {
          doc
            .font(pickBodyFont(tBody))
            .fontSize(8.2)
            .fillColor(COLORS.inkMuted)
            .text(tBody, MARGIN_X + 12, y0 + 9 + th, {
              width: CONTENT_W - 24,
              lineGap: 1.5,
            });
        }
        doc.y = y0 + boxH + 10;
      };

      const drawMetricRow = (metrics: Array<{ label: string; value: string; color?: string }>) => {
        const gap = 8;
        const cardW = (CONTENT_W - gap * (metrics.length - 1)) / metrics.length;
        const cardH = 44;
        ensureSpace(cardH + 12);
        const y0 = doc.y;
        metrics.forEach((m, idx) => {
          const x = MARGIN_X + idx * (cardW + gap);
          doc.roundedRect(x, y0, cardW, cardH, 4).fillAndStroke(COLORS.ivoryAlt, COLORS.hairline);
          doc.font(fonts.mono).fontSize(6.2).fillColor(COLORS.inkSubtle).text(t(m.label.toUpperCase()), x + 8, y0 + 7, {
            width: cardW - 14,
            ellipsis: true,
            lineBreak: false,
          });
          doc
            .font(fonts.sansBold)
            .fontSize(13)
            .fillColor(m.color ?? COLORS.ink)
            .text(t(m.value), x + 8, y0 + 19, {
              width: cardW - 14,
              lineBreak: false,
            });
        });
        doc.y = y0 + cardH + 10;
      };

      interface TableColumn {
        header: string;
        width: number; // fraction summing to ~1
        isBadge?: boolean;
        isItalic?: boolean;
        isBold?: boolean;
        isMono?: boolean;
      }

      const drawTable = (columns: TableColumn[], rows: string[][]) => {
        if (rows.length === 0) return;
        const colWidths = columns.map((c) => c.width * CONTENT_W);
        const padX = 6;
        const padY = 5.5;

        const drawHeaderRow = () => {
          const h = 21;
          ensureSpace(h + 24);
          const y0 = doc.y;
          doc.rect(MARGIN_X, y0, CONTENT_W, h).fill(COLORS.ivory);
          doc
            .moveTo(MARGIN_X, y0 + h)
            .lineTo(MARGIN_X + CONTENT_W, y0 + h)
            .lineWidth(0.75)
            .strokeColor(COLORS.ink)
            .stroke();
          let x = MARGIN_X;
          columns.forEach((col, i) => {
            doc
              .font(fonts.mono)
              .fontSize(6.8)
              .fillColor(COLORS.inkMuted)
              .text(t(col.header.toUpperCase()), x + padX, y0 + 7, {
                width: colWidths[i] - padX * 2,
                lineBreak: false,
                ellipsis: true,
              });
            x += colWidths[i];
          });
          doc.y = y0 + h;
        };

        drawHeaderRow();

        rows.forEach((row, rIdx) => {
          // Compute max cell height safely
          let maxH = 18;
          row.forEach((cellVal, i) => {
            const col = columns[i];
            const cleaned = t(cellVal);
            const f = col.isBadge || col.isMono ? fonts.mono : col.isBold ? fonts.sansBold : col.isItalic ? fonts.sansItalic : pickBodyFont(cleaned);
            const sz = col.isBadge ? 6.5 : col.isMono ? 6.8 : 7.8;
            doc.font(f).fontSize(sz);
            const h = doc.heightOfString(cleaned, {
              width: Math.max(20, colWidths[i] - padX * 2),
              lineGap: 1.5,
            });
            if (h + padY * 2 > maxH) maxH = h + padY * 2;
          });
          const rowH = Math.min(maxH, 180);

          if (doc.y + rowH > BOTTOM_LIMIT) {
            doc.addPage();
            doc.y = TOP_Y;
            drawHeaderRow();
          }

          const y0 = doc.y;
          if (rIdx % 2 === 1) {
            doc.rect(MARGIN_X, y0, CONTENT_W, rowH).fill('#fbfaf7');
          }

          let x = MARGIN_X;
          row.forEach((cellVal, i) => {
            const col = columns[i];
            const cleaned = t(cellVal);
            const cellW = Math.max(20, colWidths[i] - padX * 2);

            if (col.isBadge) {
              const pal = statusPalette(cleaned);
              doc.font(fonts.mono).fontSize(6.2);
              const badgeText = cleaned.toUpperCase().slice(0, 22);
              const bw = Math.min(cellW, doc.widthOfString(badgeText) + 9);
              doc.roundedRect(x + padX, y0 + padY, bw, 13, 2.5).fill(pal.bg);
              doc.fillColor(pal.fg).text(badgeText, x + padX + 4.5, y0 + padY + 3.2, {
                width: Math.max(10, bw - 8),
                lineBreak: false,
                ellipsis: true,
              });
            } else {
              const f = col.isMono
                ? fonts.mono
                : col.isBold
                  ? fonts.sansBold
                  : col.isItalic
                    ? fonts.sansItalic
                    : pickBodyFont(cleaned);
              const sz = col.isMono ? 6.8 : 7.8;
              const color = col.isMono ? COLORS.inkSubtle : col.isItalic ? COLORS.inkMuted : COLORS.ink;
              doc.font(f).fontSize(sz).fillColor(color).text(cleaned, x + padX, y0 + padY, {
                width: cellW,
                height: rowH - padY,
                lineGap: 1.5,
                ellipsis: true,
              });
            }
            x += colWidths[i];
          });

          doc
            .moveTo(MARGIN_X, y0 + rowH)
            .lineTo(MARGIN_X + CONTENT_W, y0 + rowH)
            .lineWidth(0.5)
            .strokeColor(COLORS.hairline)
            .stroke();
          doc.y = y0 + rowH;
        });

        doc.y += 10;
      };

      // ================================================================
      // 1. COVER PAGE
      // ================================================================
      doc.rect(0, 0, PAGE_W, PAGE_H).fill(COLORS.white);
      // Architectural left cobalt accent strip
      doc.rect(0, 0, 10, PAGE_H).fill(COLORS.accent);
      // Soft top ivory band
      doc.rect(10, 0, PAGE_W - 10, 290).fill(COLORS.ivory);

      // Eyebrow & Brand
      doc.font(fonts.mono).fontSize(8.5).fillColor(COLORS.accent).text('BRIEFREADY  ·  CLIENT-READY DOCUMENTATION', MARGIN_X + 4, 62, {
        width: CONTENT_W,
      });
      doc.font(fonts.mono).fontSize(8).fillColor(COLORS.inkSubtle).text(t(model.documentTypeLabel.toUpperCase()), MARGIN_X + 4, 84, {
        width: CONTENT_W,
      });

      // Short cobalt rule
      doc.rect(MARGIN_X + 4, 106, 48, 3.5).fill(COLORS.accent);

      // Project Title
      doc.font(fonts.serifBold).fontSize(30).fillColor(COLORS.ink).text(t(model.cover.projectName), MARGIN_X + 4, 124, {
        width: CONTENT_W - 12,
        lineGap: 3,
      });

      // Subtitle
      const coverSub = `Version v${model.versionNumber} (${model.versionId})${model.isHistoricalVersion ? '  ·  Historical Snapshot' : ''}  ·  ${model.cover.approvalStatusLabel}`;
      doc.font(fonts.sans).fontSize(10.5).fillColor(COLORS.inkMuted).text(t(coverSub), MARGIN_X + 4, Math.min(252, doc.y + 12), {
        width: CONTENT_W - 12,
      });

      // Metadata Panel
      const metaY = 328;
      const metaRows: Array<[string, string, string, string]> = [
        [
          'CLIENT NAME',
          model.cover.clientName ?? 'Not provided',
          'APPROVAL STATUS',
          model.cover.approvalStatusLabel,
        ],
        [
          'DEVELOPER / COMPANY',
          [model.cover.developerName, model.cover.companyName].filter(Boolean).join(' · ') || 'BriefReady Workspace',
          'BRIEF VERSION',
          `Version v${model.versionNumber} (${model.versionId})`,
        ],
        [
          'DOCUMENT CREATED',
          formatDateTime(model.cover.createdDate),
          'APPROVED BASELINE',
          model.cover.approvedVersionNumber !== null
            ? `Version v${model.cover.approvedVersionNumber}`
            : 'Pending client approval',
        ],
        [
          'PROJECT ID',
          model.projectId,
          'DOCUMENT ID',
          model.documentId,
        ],
      ];

      doc.roundedRect(MARGIN_X, metaY, CONTENT_W, metaRows.length * 52 + 16, 6).fillAndStroke(COLORS.ivoryAlt, COLORS.hairline);
      metaRows.forEach(([l1, v1, l2, v2], i) => {
        const ry = metaY + 14 + i * 52;
        doc.font(fonts.mono).fontSize(6.8).fillColor(COLORS.inkSubtle).text(l1, MARGIN_X + 16, ry);
        doc.font(fonts.sansBold).fontSize(10).fillColor(COLORS.ink).text(t(v1), MARGIN_X + 16, ry + 11, {
          width: CONTENT_W / 2 - 26,
          ellipsis: true,
          lineBreak: false,
        });
        doc.font(fonts.mono).fontSize(6.8).fillColor(COLORS.inkSubtle).text(l2, MARGIN_X + CONTENT_W / 2 + 8, ry);
        const valColor = l2 === 'APPROVAL STATUS'
          ? model.cover.isVerifiedClientApproved
            ? COLORS.confirmed
            : COLORS.unclear
          : COLORS.ink;
        doc.font(fonts.sansBold).fontSize(10).fillColor(valColor).text(t(v2), MARGIN_X + CONTENT_W / 2 + 8, ry + 11, {
          width: CONTENT_W / 2 - 26,
          ellipsis: true,
          lineBreak: false,
        });
        if (i < metaRows.length - 1) {
          doc
            .moveTo(MARGIN_X + 14, ry + 36)
            .lineTo(MARGIN_X + CONTENT_W - 14, ry + 36)
            .lineWidth(0.5)
            .strokeColor(COLORS.hairline)
            .stroke();
        }
      });

      // Executive Snapshot Summary Strip on Cover
      if (model.documentType !== 'ai_trust_report') {
        const sumY = metaY + metaRows.length * 52 + 36;
        doc.font(fonts.mono).fontSize(7).fillColor(COLORS.inkSubtle).text('DOCUMENT SUMMARY', MARGIN_X, sumY);
        doc.y = sumY + 12;
        drawMetricRow([
          { label: 'Requirements', value: String(model.overview.totalRequirements) },
          { label: 'Confirmed', value: String(model.overview.confirmedCount), color: COLORS.confirmed },
          { label: 'Unclear', value: String(model.overview.unclearCount), color: COLORS.unclear },
          { label: 'Missing / Conflict', value: String(model.overview.missingCount + model.overview.conflictCount), color: COLORS.missing },
        ]);
      } else if (model.aiTrustReport) {
        const sumY = metaY + metaRows.length * 52 + 36;
        doc.font(fonts.mono).fontSize(7).fillColor(COLORS.inkSubtle).text('LIVE TEST EXECUTION SUMMARY', MARGIN_X, sumY);
        doc.y = sumY + 12;
        drawMetricRow([
          { label: 'Total Tests', value: String(model.aiTrustReport.totalTests) },
          { label: 'Passed', value: String(model.aiTrustReport.passedCount), color: COLORS.confirmed },
          { label: 'Failed', value: String(model.aiTrustReport.failedCount), color: model.aiTrustReport.failedCount > 0 ? COLORS.missing : COLORS.ink },
          { label: 'Detections', value: String((model.aiTrustReport.unsupportedClaimDetections ?? 0) + (model.aiTrustReport.contradictionDetections ?? 0)), color: COLORS.accent },
        ]);
      }

      if (model.isHistoricalVersion) {
        doc.y += 6;
        drawCallout(
          `Historical Snapshot Notice — Version v${model.versionNumber}`,
          `This document was generated strictly from saved Version v${model.versionNumber} (${formatDateTime(model.versionCreatedAt)}). Changes added in later versions (up to v${model.latestVersionNumber}) are intentionally excluded.`,
          COLORS.unclear,
          COLORS.unclearBg
        );
      }

      // Cover Footer Principle
      doc
        .moveTo(MARGIN_X, PAGE_H - 72)
        .lineTo(MARGIN_X + CONTENT_W, PAGE_H - 72)
        .lineWidth(0.75)
        .strokeColor(COLORS.hairline)
        .stroke();
      doc
        .font(fonts.sansItalic)
        .fontSize(8)
        .fillColor(COLORS.inkSubtle)
        .text('Every exported project document must be accurate, traceable, and client-ready.  ·  No exact quote, no Confirmed status.', MARGIN_X, PAGE_H - 60, {
          width: CONTENT_W,
          align: 'center',
        });

      // ================================================================
      // 2. TABLE OF CONTENTS (for multi-section documents)
      // ================================================================
      doc.addPage();
      doc.y = TOP_Y;
      if (model.sections.length > 1) {
        doc.font(fonts.mono).fontSize(7.5).fillColor(COLORS.accent).text('NAVIGATION', MARGIN_X, doc.y);
        doc.y += 2;
        doc.font(fonts.serifBold).fontSize(20).fillColor(COLORS.ink).text('Table of Contents', MARGIN_X, doc.y);
        doc.y += 6;
        doc
          .moveTo(MARGIN_X, doc.y)
          .lineTo(MARGIN_X + CONTENT_W, doc.y)
          .lineWidth(1)
          .strokeColor(COLORS.hairline)
          .stroke();
        doc.y += 14;

        const tocPageIdx = getCurrentPageIndex();
        model.sections.forEach((sec, idx) => {
          const rowY = doc.y;
          const label = `0${idx + 1}   ${SECTION_TITLES[sec]}`;
          doc.font(fonts.sansBold).fontSize(10).fillColor(COLORS.ink).text(label, MARGIN_X, rowY, {
            width: CONTENT_W - 60,
            goTo: `sec_${sec}`,
            underline: false,
          });
          tocEntriesPlaceholder.push({
            key: sec,
            title: SECTION_TITLES[sec],
            tocPageIdx,
            y: rowY,
          });
          doc
            .moveTo(MARGIN_X, rowY + 18)
            .lineTo(MARGIN_X + CONTENT_W, rowY + 18)
            .lineWidth(0.4)
            .dash(2, { space: 2 })
            .strokeColor(COLORS.hairline)
            .stroke()
            .undash();
          doc.y = rowY + 26;
        });
        doc.y += 12;
        drawCallout(
          'Document Integrity & Attribution',
          model.approval.distinctionNotice,
          COLORS.accent,
          COLORS.ivory
        );
        doc.addPage();
        doc.y = TOP_Y;
      }

      // ================================================================
      // 3. CONTENT SECTIONS
      // ================================================================
      for (const sec of model.sections) {
        if (sec === 'overview') {
          drawSectionHeading('overview', '01 · Overview', SECTION_TITLES.overview);
          drawParagraph(model.overview.description, COLORS.ink, 9.5);
          if (model.overview.businessObjectives) {
            drawSubheading('Business Objectives');
            drawParagraph(model.overview.businessObjectives);
          }
          if (model.overview.targetAudience) {
            drawSubheading('Target Audience');
            drawParagraph(model.overview.targetAudience);
          }
          if (model.overview.projectGoals) {
            drawSubheading('Project Goals');
            drawParagraph(model.overview.projectGoals);
          }
          doc.y += 4;
          drawMetricRow([
            { label: 'Total Req.', value: String(model.overview.totalRequirements) },
            { label: 'Confirmed', value: String(model.overview.confirmedCount), color: COLORS.confirmed },
            { label: 'Unclear', value: String(model.overview.unclearCount), color: COLORS.unclear },
            { label: 'Missing', value: String(model.overview.missingCount), color: COLORS.missing },
            { label: 'Conflicts', value: String(model.overview.conflictCount), color: COLORS.missing },
            { label: 'Messages', value: String(model.overview.sourceMessageCount) },
          ]);
        }

        if (sec === 'requirements') {
          drawSectionHeading('requirements', 'Specification', SECTION_TITLES.requirements);
          if (model.requirements.length === 0) {
            drawCallout(
              'No Requirements Recorded',
              `Version v${model.versionNumber} does not contain any saved requirement entries yet.`,
              COLORS.unclear,
              COLORS.unclearBg
            );
          } else {
            for (const grp of model.requirementGroups) {
              drawSubheading(grp.group);
              drawTable(
                [
                  { header: 'Requirement', width: 0.19, isBold: true },
                  { header: 'Status', width: 0.14, isBadge: true },
                  { header: 'Description', width: 0.30 },
                  { header: 'Client Quote', width: 0.25, isItalic: true },
                  { header: 'Origin', width: 0.12, isMono: true },
                ],
                grp.items.map((r) => [
                  r.title,
                  r.evidenceStatus,
                  r.description,
                  r.sourceQuote ? `"${r.sourceQuote}"` : '—',
                  r.isDeveloperEdited ? 'Dev edit' : r.aiSuggested ? 'AI suggest' : 'Client',
                ])
              );
            }
          }
        }

        if (sec === 'evidence') {
          drawSectionHeading('evidence', 'Traceability', SECTION_TITLES.evidence);
          drawParagraph(
            'Every requirement labeled CONFIRMED is verified verbatim against original client messages. Claims lacking exact quotes are downgraded automatically.'
          );
          if (model.evidence.contradictions.length > 0) {
            drawCallout(
              `Active Contradictions (${model.evidence.contradictions.length})`,
              model.evidence.contradictions
                .map(
                  (c) =>
                    `${c.title}: "${c.contradiction?.quoteA}" vs. "${c.contradiction?.quoteB}" — ${c.contradiction?.explanation}`
                )
                .join('\n'),
              COLORS.missing,
              COLORS.missingBg
            );
          }
          if (model.requirements.length === 0) {
            drawCallout('No Evidence Items', 'No requirements or source quotes recorded.', COLORS.unclear, COLORS.unclearBg);
          } else {
            drawTable(
              [
                { header: 'Requirement', width: 0.18, isBold: true },
                { header: 'Status', width: 0.13, isBadge: true },
                { header: 'Supporting Quote', width: 0.28, isItalic: true },
                { header: 'Source ID', width: 0.13, isMono: true },
                { header: 'Verification Note', width: 0.28 },
              ],
              model.requirements.map((r) => [
                r.title,
                r.evidenceStatus,
                r.sourceQuote ? `"${r.sourceQuote}"` : 'No exact quote',
                r.sourceMessageId ?? '—',
                r.verificationExplanation ?? (r.quoteVerified ? 'Exact quote matched.' : 'Downgraded: missing exact quote.'),
              ])
            );
          }
        }

        if (sec === 'planning') {
          drawSectionHeading('planning', 'Delivery', SECTION_TITLES.planning);
          drawTable(
            [
              { header: 'Planning Field', width: 0.25, isBold: true },
              { header: 'Status', width: 0.15, isBadge: true },
              { header: 'Value / Evidence', width: 0.60 },
            ],
            [
              [
                'Budget',
                model.planning.budget ? (model.planning.budget.confirmed ? 'CONFIRMED' : 'UNCLEAR') : 'MISSING',
                model.planning.budget
                  ? `${model.planning.budget.value}${model.planning.budget.sourceQuote ? ` ("${model.planning.budget.sourceQuote}")` : ''}`
                  : 'Not provided by client — no figure invented.',
              ],
              [
                'Timeline',
                model.planning.timeline ? (model.planning.timeline.confirmed ? 'CONFIRMED' : 'UNCLEAR') : 'MISSING',
                model.planning.timeline
                  ? `${model.planning.timeline.value}${model.planning.timeline.sourceQuote ? ` ("${model.planning.timeline.sourceQuote}")` : ''}`
                  : 'Not provided by client — no date invented.',
              ],
            ]
          );

          drawSubheading(`Deliverables (${model.planning.deliverables.length})`);
          if (model.planning.deliverables.length === 0) {
            drawParagraph('No deliverables recorded in this version.');
          } else {
            drawTable(
              [
                { header: 'Deliverable', width: 0.22, isBold: true },
                { header: 'Description', width: 0.36 },
                { header: 'Status', width: 0.16, isBadge: true },
                { header: 'Dependency', width: 0.26 },
              ],
              model.planning.deliverables.map((d) => [
                d.name,
                d.description,
                d.isUnresolved ? 'UNCLEAR' : d.completed ? 'CONFIRMED' : 'CONFIRMED',
                d.clientDependency,
              ])
            );
          }

          if (model.planning.dependencies.length > 0) {
            drawSubheading('Dependencies');
            model.planning.dependencies.forEach((dep) => drawParagraph(`• ${dep}`, COLORS.inkMuted, 8.5));
          }
          if (model.planning.missingInformation.length > 0) {
            drawSubheading(`Missing Information (${model.planning.missingInformation.length})`);
            model.planning.missingInformation.forEach((m) =>
              drawParagraph(`• ${m.category}: ${m.detail}`, COLORS.inkMuted, 8.5)
            );
          }
        }

        if (sec === 'clarifications') {
          drawSectionHeading('clarifications', 'Alignment', SECTION_TITLES.clarifications);
          if (model.clarifications.items.length === 0) {
            drawParagraph('No clarification questions recorded for this brief.');
          } else {
            drawTable(
              [
                { header: 'Category', width: 0.19, isBold: true },
                { header: 'Question Asked', width: 0.36 },
                { header: 'Client Response', width: 0.31 },
                { header: 'Status', width: 0.14, isBadge: true },
              ],
              model.clarifications.items.map((q) => [
                q.category,
                q.question,
                q.clientResponse ?? 'Awaiting client response',
                q.status === 'answered' ? 'ANSWERED' : 'UNCLEAR',
              ])
            );
          }

          if (model.clarifications.clientFeedbackEntries.length > 0) {
            drawSubheading('Client Portal Feedback Log');
            drawTable(
              [
                { header: 'Item', width: 0.20, isBold: true },
                { header: 'Client Status', width: 0.17, isMono: true },
                { header: 'Comment / Suggestion', width: 0.43 },
                { header: 'Resolution', width: 0.20, isMono: true },
              ],
              model.clarifications.clientFeedbackEntries.map((fb) => [
                fb.targetLabel,
                fb.status.replace(/_/g, ' '),
                [fb.comment, fb.suggestedWording ? `Suggested: "${fb.suggestedWording}"` : ''].filter(Boolean).join(' · ') || '—',
                fb.developerResolution ?? 'pending',
              ])
            );
          }
        }

        if (sec === 'approval') {
          drawSectionHeading('approval', 'Governance', SECTION_TITLES.approval);
          drawCallout(
            model.approval.approvalStatusLabel,
            model.approval.distinctionNotice,
            model.approval.isVerifiedClientApproved ? COLORS.confirmed : COLORS.unclear,
            model.approval.isVerifiedClientApproved ? COLORS.confirmedBg : COLORS.unclearBg
          );
          drawTable(
            [
              { header: 'Attribute', width: 0.34, isBold: true },
              { header: 'Recorded Value', width: 0.66 },
            ],
            [
              ['Approval Status', model.approval.approvalStatusLabel],
              ['Exported Brief Version', `Version v${model.versionNumber} (${model.versionId})`],
              [
                'Approved Version Reference',
                model.approval.approvedVersionNumber !== null
                  ? `Version v${model.approval.approvedVersionNumber}${model.approval.approvedVersionId ? ` (${model.approval.approvedVersionId})` : ''}`
                  : 'None — Not yet client approved',
              ],
              ['Client Approval Timestamp', model.approval.approvalTimestamp ? formatDateTime(model.approval.approvalTimestamp) : 'Not approved'],
              ['Approved By', model.approval.approvedByName ? `${model.approval.approvedByName}${model.approval.approvedByEmail ? ` (${model.approval.approvedByEmail})` : ''}` : 'Pending client approval'],
              ['Unresolved Requirements', String(model.approval.unresolvedAtApprovalCount)],
              ...(model.approval.approvalNote ? [['Client Approval Note', `"${model.approval.approvalNote}"`]] : []),
            ]
          );
        }

        if (sec === 'scope_changes') {
          drawSectionHeading('scope_changes', 'Scope Guard', SECTION_TITLES.scope_changes);
          if (model.scopeChanges.hasApprovedBaseline) {
            drawCallout(
              `Original Approved Baseline: Version v${model.scopeChanges.baselineVersionNumber}`,
              `Locked on ${formatDateTime(model.scopeChanges.baselineApprovedAt)}.${model.scopeChanges.baselineScopeSummary.length > 0 ? '\n' + model.scopeChanges.baselineScopeSummary.slice(0, 8).map((b) => `• ${b}`).join('\n') : ''}`,
              COLORS.confirmed,
              COLORS.confirmedBg
            );
          } else {
            drawCallout(
              'No Approved Baseline Locked',
              'Scope change comparisons below reference the latest saved brief snapshot until a client explicitly approves a baseline version.',
              COLORS.unclear,
              COLORS.unclearBg
            );
          }

          if (model.scopeChanges.entries.length === 0) {
            drawParagraph('No scope change requests have been submitted for this project.');
          } else {
            drawTable(
              [
                { header: 'Requested Change', width: 0.21, isBold: true },
                { header: 'Classification', width: 0.16, isBadge: true },
                { header: 'Differences / Impact', width: 0.24 },
                { header: 'Dev-Approved Est.', width: 0.16 },
                { header: 'Client', width: 0.10, isMono: true },
                { header: 'Final Status', width: 0.13 },
              ],
              model.scopeChanges.entries.map((ch) => [
                `${ch.requestedFeature}\n"${ch.sourceQuote.slice(0, 70)}"`,
                ch.classificationLabel,
                [ch.differenceSummary, ch.affectedDeliverables.length > 0 ? `Affected: ${ch.affectedDeliverables.join(', ')}` : ''].filter(Boolean).join('\n'),
                ch.developerEstimateApproved
                  ? [ch.estimatedHours, ch.estimatedCost, ch.timelineAdjustment].filter(Boolean).join(' · ') || 'Approved (blank)'
                  : 'Unestimated',
                ch.clientDecision,
                ch.finalStatus,
              ])
            );
          }
        }

        if (sec === 'ai_trust' && model.aiTrustReport) {
          const tr = model.aiTrustReport;
          drawSectionHeading('ai_trust', 'Verification Suite', SECTION_TITLES.ai_trust);
          drawParagraph(
            `Executed at ${formatDateTime(tr.executedAt)} · Engine: ${tr.engine}. All counts reflect live executed test runs — no accuracy percentages are fabricated.`
          );
          drawMetricRow([
            { label: 'Total Tests', value: String(tr.totalTests) },
            { label: 'Passed', value: String(tr.passedCount), color: COLORS.confirmed },
            { label: 'Failed', value: String(tr.failedCount), color: tr.failedCount > 0 ? COLORS.missing : COLORS.ink },
            { label: 'Verif. Failures', value: String(tr.verificationFailures ?? 0), color: COLORS.unclear },
            { label: 'Unsupported', value: String(tr.unsupportedClaimDetections ?? 0), color: COLORS.accent },
            { label: 'Conflicts', value: String(tr.contradictionDetections ?? 0), color: COLORS.missing },
          ]);
          drawTable(
            [
              { header: '#', width: 0.05, isMono: true },
              { header: 'Scenario', width: 0.25, isBold: true },
              { header: 'Result', width: 0.10, isBadge: true },
              { header: 'Actual Result', width: 0.30 },
              { header: 'Evidence Verification', width: 0.30 },
            ],
            tr.cases.map((tc, i) => [
              String(tc.testNumber ?? i + 1),
              `${tc.name}\n(${tc.category})`,
              tc.passed ? 'PASS' : 'FAIL',
              tc.actualResult,
              tc.evidenceVerification,
            ])
          );
        }
      }

      // Optional Referenced Clickable Links Appendix
      if (model.links.length > 0) {
        drawSubheading('Referenced Links');
        for (const l of model.links) {
          ensureSpace(16);
          doc.font(fonts.sans).fontSize(8.2).fillColor(COLORS.accent).text(t(l.url), MARGIN_X, doc.y, {
            width: CONTENT_W,
            link: l.url,
            underline: true,
          });
          doc.y += 2;
        }
      }

      // ================================================================
      // 4. TWO-PASS STAMPING: TOC page numbers + Running Headers & Footers
      // ================================================================
      const pageRange = doc.bufferedPageRange();
      const totalPages = pageRange.count;

      // Fill exact page numbers into the Table of Contents
      for (const entry of tocEntriesPlaceholder) {
        const targetIdx = sectionStartPages.get(entry.key);
        if (targetIdx === undefined) continue;
        doc.switchToPage(pageRange.start + entry.tocPageIdx);
        doc
          .font(fonts.mono)
          .fontSize(9)
          .fillColor(COLORS.accent)
          .text(`p. ${targetIdx + 1}`, MARGIN_X + CONTENT_W - 48, entry.y + 1, {
            width: 48,
            align: 'right',
            goTo: `sec_${entry.key}`,
            lineBreak: false,
          });
      }

      // Running header & footer on all pages except cover page (index 0)
      for (let i = 1; i < totalPages; i++) {
        doc.switchToPage(pageRange.start + i);

        // Header
        doc
          .font(fonts.mono)
          .fontSize(6.8)
          .fillColor(COLORS.inkSubtle)
          .text(t(`${model.cover.projectName}  ·  ${model.documentTypeLabel}`), MARGIN_X, 24, {
            width: CONTENT_W - 90,
            lineBreak: false,
            ellipsis: true,
          });
        doc
          .font(fonts.mono)
          .fontSize(6.8)
          .fillColor(COLORS.accent)
          .text(`v${model.versionNumber}`, MARGIN_X + CONTENT_W - 80, 24, {
            width: 80,
            align: 'right',
            lineBreak: false,
          });
        doc
          .moveTo(MARGIN_X, 36)
          .lineTo(MARGIN_X + CONTENT_W, 36)
          .lineWidth(0.5)
          .strokeColor(COLORS.hairline)
          .stroke();

        // Footer
        doc
          .moveTo(MARGIN_X, PAGE_H - 40)
          .lineTo(MARGIN_X + CONTENT_W, PAGE_H - 40)
          .lineWidth(0.5)
          .strokeColor(COLORS.hairline)
          .stroke();
        doc
          .font(fonts.sans)
          .fontSize(7)
          .fillColor(COLORS.inkSubtle)
          .text(t(`BriefReady · ${model.documentId} · Exported ${formatDate(model.generatedAt)}`), MARGIN_X, PAGE_H - 32, {
            width: CONTENT_W - 90,
            lineBreak: false,
            ellipsis: true,
          });
        doc
          .font(fonts.mono)
          .fontSize(7)
          .fillColor(COLORS.inkMuted)
          .text(`Page ${i + 1} of ${totalPages}`, MARGIN_X + CONTENT_W - 85, PAGE_H - 32, {
            width: 85,
            align: 'right',
            lineBreak: false,
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
