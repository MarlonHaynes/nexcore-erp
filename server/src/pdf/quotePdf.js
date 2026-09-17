import { db } from '../db/pool.js';
import { notFound } from '../lib/httpError.js';
import {
  createDocument, drawHeader, drawParties, drawSection, drawSignatureLines, drawStamp, drawTable, drawTotals,
  finalize, fmtDate, fmtMoney, getCompany,
} from './layout.js';

const STAMPS = {
  expired: ['EXPIRED', '#71717a'],
  declined: ['DECLINED', '#dc2626'],
  accepted: ['ACCEPTED', '#059669'],
  converted: ['ACCEPTED', '#059669'],
};

/** Renders a quote version (the current one unless `version` is given). */
export async function streamQuotePdf(res, id, version) {
  const q = await db.one(
    `SELECT q.id, q.current_version, qs.effective_status, q.created_at,
            c.name AS customer_name, c.email, c.phone, c.address, u.name AS created_by_name
       FROM quotes q
       JOIN quote_summaries qs ON qs.quote_id = q.id
       JOIN customers c ON c.id = q.customer_id
       LEFT JOIN users u ON u.id = q.created_by
      WHERE q.id = $1`,
    [id],
  );
  if (!q) throw notFound('Quote');
  const v = await db.one(
    `SELECT version, valid_until, notes, sent_on, created_at::date AS created_on
       FROM quote_versions WHERE quote_id = $1 AND version = $2`,
    [id, version ?? q.currentVersion],
  );
  if (!v) throw notFound('Quote version');

  const [items, totals, company] = await Promise.all([
    db.query(
      `SELECT p.name, p.sku, i.qty, i.unit_price, i.line_total
         FROM quote_items i JOIN products p ON p.id = i.product_id
        WHERE i.quote_id = $1 AND i.version = $2 ORDER BY i.id`,
      [id, v.version],
    ),
    // Tax shown on a quote is an estimate at today's rate; the invoice fixes it.
    db.one(
      `SELECT COALESCE(sum(i.line_total), 0)::numeric(14,2) AS subtotal, s.tax_rate,
              round(COALESCE(sum(i.line_total), 0) * s.tax_rate / 100, 2) AS tax,
              (COALESCE(sum(i.line_total), 0) + round(COALESCE(sum(i.line_total), 0) * s.tax_rate / 100, 2))::numeric(14,2) AS total
         FROM settings s LEFT JOIN quote_items i ON i.quote_id = $1 AND i.version = $2
        GROUP BY s.tax_rate`,
      [id, v.version],
    ),
    getCompany(),
  ]);
  const money = (n) => fmtMoney(n, company.currency);
  const isCurrent = v.version === q.currentVersion;
  const number = `Q-${q.id}`;

  const doc = createDocument(res, { filename: `${number}-v${v.version}.pdf`, title: `Quotation ${number} v${v.version}`, author: company.companyName });
  if (!isCurrent) drawStamp(doc, 'SUPERSEDED', '#71717a');
  else if (STAMPS[q.effectiveStatus]) drawStamp(doc, ...STAMPS[q.effectiveStatus]);

  drawHeader(doc, company, {
    title: 'QUOTATION',
    number: `${number}  ·  Version ${v.version}`,
    meta: [
      ['Date', fmtDate(v.sentOn ?? v.createdOn)],
      ['Valid until', fmtDate(v.validUntil)],
      ['Prepared by', q.createdByName ?? company.companyName],
      ['Status', isCurrent ? q.effectiveStatus.toUpperCase() : `SUPERSEDED BY v${q.currentVersion}`],
    ],
  });
  drawParties(doc, [
    { label: 'Prepared for', lines: [q.customerName, q.address, q.email, q.phone] },
    { label: 'Quote total', lines: [money(totals.total), `Valid until ${fmtDate(v.validUntil)}`] },
  ]);

  drawTable(
    doc,
    [
      { header: 'Description', width: 0.52 },
      { header: 'Qty', width: 0.1, align: 'right' },
      { header: 'Unit price', width: 0.18, align: 'right' },
      { header: 'Amount', width: 0.2, align: 'right' },
    ],
    items.map((i) => [{ text: i.name, sub: `SKU ${i.sku}` }, String(i.qty), money(i.unitPrice), money(i.lineTotal)]),
  );

  drawTotals(doc, [
    ['Subtotal', money(totals.subtotal)],
    [`HST (${Number(totals.taxRate)}%, estimated)`, money(totals.tax)],
    ['Quote total', money(totals.total), { highlight: true }],
  ]);

  drawSection(doc, 'Notes', v.notes);
  drawSection(doc, 'Terms',
    `Prices are valid until ${fmtDate(v.validUntil)} and subject to stock availability at the time of order. ` +
    `Applicable taxes are calculated on the final invoice. To accept, reply quoting ${number} v${v.version} or sign below.`);
  drawSignatureLines(doc, ['Accepted by (name & signature)', 'Date', 'Customer PO #']);

  finalize(doc, `${company.companyName}  ·  ${number} v${v.version}`);
}
