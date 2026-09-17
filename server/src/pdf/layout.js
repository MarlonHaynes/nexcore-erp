import PDFDocument from 'pdfkit';
import { db } from '../db/pool.js';

// Shared building blocks for all business documents. PDFKit draws with
// absolute coordinates (points; US Letter = 612 × 792), so this module owns
// layout concerns — header, tables with page breaks, totals, footers — and the
// individual documents only describe their content.

const COLORS = {
  brand: '#4f46e5',
  ink: '#18181b',
  muted: '#71717a',
  line: '#e4e4e7',
  fill: '#f4f4f5',
};
const MARGIN = 50;
const PAGE_WIDTH = 612;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_SPACE = 70;

export const fmtMoney = (n, currency = 'CAD') =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(Number(n ?? 0));

export const fmtDate = (iso) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—';

export const getCompany = () => db.one('SELECT * FROM settings');

/**
 * Creates a PDF streamed straight into the HTTP response (no temp files).
 * Call this only AFTER all database reads succeed, so a 404 can still be sent
 * as JSON before any PDF headers go out.
 */
export function createDocument(res, { filename, title, author }) {
  const doc = new PDFDocument({
    size: 'LETTER',
    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    bufferPages: true, // keep pages in memory so footers can say "Page 1 of 3"
    info: { Title: title, Author: author, Creator: 'NexCore ERP' },
  });
  res.setHeader('Content-Type', 'application/pdf');
  // inline: opens in the browser's PDF viewer; the user can still download it.
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);
  return doc;
}

function drawLogo(doc, x, y, size = 30) {
  // Same 2×2 tile mark as the web app's logo, drawn as vectors (crisp at any zoom).
  doc.roundedRect(x, y, size, size, 6).fill(COLORS.brand);
  const tile = size * 0.3;
  const gap = size * 0.1;
  const start = (size - tile * 2 - gap) / 2;
  [[0, 0, 0.95], [1, 0, 0.55], [0, 1, 0.55], [1, 1, 0.95]].forEach(([cx, cy, opacity]) => {
    doc.save().fillOpacity(opacity)
      .roundedRect(x + start + cx * (tile + gap), y + start + cy * (tile + gap), tile, tile, 1.5)
      .fill('#ffffff').restore();
  });
}

/** Company block on the left, document title + key facts on the right. */
export function drawHeader(doc, company, { title, number, meta }) {
  const top = MARGIN;
  drawLogo(doc, MARGIN, top);
  doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(14).text(company.companyName, MARGIN + 40, top + 2, { width: 250 });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
    .text([company.companyAddress, company.companyPhone, company.companyEmail].filter(Boolean).join('\n'), MARGIN + 40, top + 20, { width: 250, lineGap: 1.5 });

  const rightX = MARGIN + CONTENT_WIDTH - 220;
  doc.fillColor(COLORS.brand).font('Helvetica-Bold').fontSize(20).text(title, rightX, top, { width: 220, align: 'right' });
  doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(11).text(number, rightX, top + 26, { width: 220, align: 'right' });

  let y = top + 46;
  for (const [label, value] of meta) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5).text(label, rightX, y, { width: 110 });
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8.5).text(value, rightX + 110, y, { width: 110, align: 'right' });
    y += 14;
  }

  const bottom = Math.max(y, top + 80) + 10;
  doc.moveTo(MARGIN, bottom).lineTo(MARGIN + CONTENT_WIDTH, bottom).lineWidth(1).strokeColor(COLORS.line).stroke();
  doc.y = bottom + 16;
}

/** Side-by-side address blocks, e.g. "Bill to" / "Ship to". */
export function drawParties(doc, blocks) {
  const y = doc.y;
  const colWidth = CONTENT_WIDTH / blocks.length;
  let maxHeight = 0;
  blocks.forEach(({ label, lines }, i) => {
    const x = MARGIN + i * colWidth;
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5).text(label.toUpperCase(), x, y, { width: colWidth - 20, characterSpacing: 0.8 });
    const [first, ...rest] = lines.filter(Boolean);
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(10).text(first ?? '', x, y + 13, { width: colWidth - 20 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(9).text(rest.join('\n'), x, doc.y + 2, { width: colWidth - 20, lineGap: 1.5 });
    maxHeight = Math.max(maxHeight, doc.y - y);
  });
  doc.y = y + maxHeight + 20;
}

/**
 * Line-item table. columns: [{ header, width (fraction of content width), align }]
 * rows: arrays of strings (or { text, sub } for a second, muted line).
 * Breaks across pages automatically and repeats the header row on each page.
 */
export function drawTable(doc, columns, rows) {
  const widths = columns.map((c) => c.width * CONTENT_WIDTH);
  const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const PAD = 6;

  const drawHeaderRow = () => {
    const y = doc.y;
    doc.rect(MARGIN, y, CONTENT_WIDTH, 20).fill(COLORS.fill);
    columns.forEach((c, i) => {
      doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
        .text(c.header.toUpperCase(), xs[i] + PAD, y + 7, { width: widths[i] - PAD * 2, align: c.align ?? 'left', characterSpacing: 0.5 });
    });
    doc.y = y + 20;
  };

  drawHeaderRow();
  for (const row of rows) {
    const cells = row.map((cell) => (typeof cell === 'object' && cell !== null ? cell : { text: String(cell) }));
    doc.font('Helvetica').fontSize(9);
    const height = Math.max(...cells.map((cell, i) => {
      const main = doc.heightOfString(cell.text, { width: widths[i] - PAD * 2 });
      const sub = cell.sub ? doc.fontSize(7.5).heightOfString(cell.sub, { width: widths[i] - PAD * 2 }) + 2 : 0;
      doc.fontSize(9);
      return main + sub;
    })) + PAD * 2;

    if (doc.y + height > doc.page.height - MARGIN - FOOTER_SPACE) {
      doc.addPage();
      doc.y = MARGIN;
      drawHeaderRow();
    }

    const y = doc.y;
    cells.forEach((cell, i) => {
      const opts = { width: widths[i] - PAD * 2, align: columns[i].align ?? 'left' };
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(9).text(cell.text, xs[i] + PAD, y + PAD, opts);
      if (cell.sub) doc.fillColor(COLORS.muted).fontSize(7.5).text(cell.sub, xs[i] + PAD, doc.y + 2, opts);
    });
    doc.moveTo(MARGIN, y + height).lineTo(MARGIN + CONTENT_WIDTH, y + height).lineWidth(0.5).strokeColor(COLORS.line).stroke();
    doc.y = y + height;
  }
  doc.y += 12;
}

/** Right-aligned totals block. rows: [[label, value, { bold, highlight }]] */
export function drawTotals(doc, rows) {
  const width = 230;
  const x = MARGIN + CONTENT_WIDTH - width;
  ensureSpace(doc, rows.length * 20 + 10);
  for (const [label, value, style = {}] of rows) {
    const y = doc.y;
    if (style.highlight) doc.rect(x, y - 4, width, 22).fill(COLORS.brand);
    const color = style.highlight ? '#ffffff' : style.bold ? COLORS.ink : COLORS.muted;
    const font = style.bold || style.highlight ? 'Helvetica-Bold' : 'Helvetica';
    doc.fillColor(color).font(font).fontSize(style.highlight ? 10.5 : 9.5).text(label, x + 8, y + 1, { width: 120 });
    doc.fillColor(style.highlight ? '#ffffff' : COLORS.ink).font(font).fontSize(style.highlight ? 10.5 : 9.5)
      .text(value, x + 120, y + 1, { width: width - 128, align: 'right' });
    doc.y = y + (style.highlight ? 24 : 18);
  }
  doc.y += 10;
}

export function drawSection(doc, heading, body) {
  if (!body) return;
  ensureSpace(doc, 50);
  doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5).text(heading.toUpperCase(), MARGIN, doc.y, { characterSpacing: 0.8 });
  doc.fillColor(COLORS.ink).font('Helvetica').fontSize(9).text(body, MARGIN, doc.y + 4, { width: CONTENT_WIDTH, lineGap: 2 });
  doc.y += 14;
}

/** Big faint diagonal word across the page, e.g. "PAID". */
export function drawStamp(doc, word, color) {
  // Scale the font so longer words ("OVERDUE") fit as well as short ones ("PAID").
  doc.font('Helvetica-Bold').fontSize(100);
  const size = Math.min(110, (100 * 440) / doc.widthOfString(word));
  doc.save();
  doc.rotate(-24, { origin: [PAGE_WIDTH / 2, 400] });
  doc.fillOpacity(0.12).fillColor(color).fontSize(size)
    .text(word, 0, 400 - size * 0.55, { width: PAGE_WIDTH, align: 'center', lineBreak: false });
  doc.restore();
}

export function drawSignatureLines(doc, labels) {
  ensureSpace(doc, 60);
  const y = doc.y + 30;
  const w = (CONTENT_WIDTH - 40) / labels.length;
  labels.forEach((label, i) => {
    const x = MARGIN + i * (w + 40 / Math.max(labels.length - 1, 1));
    doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.75).strokeColor(COLORS.muted).stroke();
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(label, x, y + 4, { width: w });
  });
  doc.y = y + 24;
}

function ensureSpace(doc, needed) {
  if (doc.y + needed > doc.page.height - MARGIN - FOOTER_SPACE) {
    doc.addPage();
    doc.y = MARGIN;
  }
}

/** Page footers are drawn last, once the total page count is known. */
export function finalize(doc, footerText) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would make PDFKit add a new page;
    // temporarily zero the margin while drawing the footer.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 40;
    doc.moveTo(MARGIN, y - 8).lineTo(MARGIN + CONTENT_WIDTH, y - 8).lineWidth(0.5).strokeColor(COLORS.line).stroke();
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(footerText, MARGIN, y, { width: CONTENT_WIDTH - 80, lineBreak: false })
      .text(`Page ${i - range.start + 1} of ${range.count}`, MARGIN + CONTENT_WIDTH - 80, y, { width: 80, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
}
