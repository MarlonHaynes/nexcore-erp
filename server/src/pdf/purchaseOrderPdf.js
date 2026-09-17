import { db } from '../db/pool.js';
import { notFound } from '../lib/httpError.js';
import {
  createDocument, drawHeader, drawParties, drawSection, drawSignatureLines, drawTable, drawTotals,
  finalize, fmtDate, fmtMoney, getCompany,
} from './layout.js';

export async function streamPurchaseOrderPdf(res, id) {
  const po = await db.one(
    `SELECT po.*, t.total, u.name AS created_by_name,
            w.code AS warehouse_code, w.name AS warehouse_name, w.address AS warehouse_address,
            s.name AS supplier_name, s.contact, s.email, s.phone, s.address, s.payment_terms, s.lead_time_days,
            (COALESCE(po.sent_on, po.order_date) + s.lead_time_days) AS expected_on
       FROM purchase_orders po
       JOIN purchase_order_totals t ON t.purchase_order_id = po.id
       JOIN suppliers s ON s.id = po.supplier_id
       JOIN warehouses w ON w.id = po.warehouse_id
       LEFT JOIN users u ON u.id = po.created_by
      WHERE po.id = $1`,
    [id],
  );
  if (!po) throw notFound('Purchase order');
  const [items, company] = await Promise.all([
    db.query(
      `SELECT p.name, p.sku, i.qty, i.unit_cost, i.line_total
         FROM purchase_order_items i JOIN products p ON p.id = i.product_id
        WHERE i.purchase_order_id = $1 ORDER BY i.id`,
      [id],
    ),
    getCompany(),
  ]);
  const money = (n) => fmtMoney(n, company.currency);
  const number = `PO-${po.id}`;

  const doc = createDocument(res, { filename: `${number}.pdf`, title: `Purchase Order ${number}`, author: company.companyName });
  drawHeader(doc, company, {
    title: 'PURCHASE ORDER',
    number,
    meta: [
      ['Order date', fmtDate(po.orderDate)],
      ['Expected by', fmtDate(po.expectedOn)],
      ['Payment terms', po.paymentTerms],
      ['Status', po.status.toUpperCase()],
    ],
  });
  drawParties(doc, [
    { label: 'Vendor', lines: [po.supplierName, `Attn: ${po.contact}`, po.address, po.email, po.phone] },
    { label: `Ship to (${po.warehouseCode})`, lines: [company.companyName, `${po.warehouseName} — receiving dock`, po.warehouseAddress || company.companyAddress, company.companyPhone] },
  ]);

  drawTable(
    doc,
    [
      { header: 'SKU', width: 0.14 },
      { header: 'Description', width: 0.42 },
      { header: 'Qty', width: 0.1, align: 'right' },
      { header: 'Unit cost', width: 0.16, align: 'right' },
      { header: 'Amount', width: 0.18, align: 'right' },
    ],
    items.map((i) => [i.sku, i.name, String(i.qty), money(i.unitCost), money(i.lineTotal)]),
  );

  drawTotals(doc, [['PO total', money(po.total), { highlight: true }]]);
  drawSection(doc, 'Notes', po.notes);
  drawSection(doc, 'Instructions',
    `Please reference ${number} on all packing slips and invoices. Notify us of any substitutions or delays before shipping.`);
  drawSignatureLines(doc, [`Authorized by${po.createdByName ? ` (${po.createdByName})` : ''}`, 'Date']);

  finalize(doc, `${company.companyName}  ·  ${number}`);
}
