import { db } from '../db/pool.js';
import { conflict, notFound } from '../lib/httpError.js';
import {
  createDocument, drawHeader, drawParties, drawSection, drawSignatureLines, drawTable,
  finalize, fmtDate, getCompany,
} from './layout.js';

// A packing slip travels in the box, so it deliberately shows NO prices —
// only what was ordered and what is in the shipment.
export async function streamPackingSlipPdf(res, id) {
  const so = await db.one(
    `SELECT so.*, c.name AS customer_name, c.address, c.phone, c.email,
            w.code AS warehouse_code, w.name AS warehouse_name, w.address AS warehouse_address
       FROM sales_orders so
       JOIN customers c ON c.id = so.customer_id
       JOIN warehouses w ON w.id = so.warehouse_id
      WHERE so.id = $1`,
    [id],
  );
  if (!so) throw notFound('Sales order');
  if (so.status === 'draft') throw conflict('Confirm the order before printing a packing slip.');

  const [items, company] = await Promise.all([
    db.query(
      `SELECT p.sku, p.name, sum(i.qty)::int AS qty
         FROM sales_order_items i JOIN products p ON p.id = i.product_id
        WHERE i.sales_order_id = $1
        GROUP BY p.id ORDER BY p.sku`,
      [id],
    ),
    getCompany(),
  ]);
  const number = `SO-${so.id}`;
  const shipped = so.status === 'shipped' || so.status === 'invoiced';

  const doc = createDocument(res, { filename: `PackingSlip-${number}.pdf`, title: `Packing Slip ${number}`, author: company.companyName });
  drawHeader(doc, company, {
    title: 'PACKING SLIP',
    number,
    meta: [
      ['Order date', fmtDate(so.orderDate)],
      ['Ship date', shipped ? fmtDate(so.shippedOn) : 'Pending'],
      ['Total units', String(items.reduce((s, i) => s + i.qty, 0))],
      ['Line items', String(items.length)],
    ],
  });
  drawParties(doc, [
    { label: 'Ship to', lines: [so.customerName, so.address, so.phone] },
    { label: `Ship from (${so.warehouseCode})`, lines: [company.companyName, so.warehouseName, so.warehouseAddress || company.companyAddress, company.companyPhone] },
  ]);

  drawTable(
    doc,
    [
      { header: 'SKU', width: 0.16 },
      { header: 'Description', width: 0.46 },
      { header: 'Ordered', width: 0.12, align: 'right' },
      { header: 'Shipped', width: 0.12, align: 'right' },
      { header: 'Checked', width: 0.14, align: 'center' },
    ],
    // "[   ]" gives warehouse staff a box to tick by hand.
    items.map((i) => [i.sku, i.name, String(i.qty), shipped ? String(i.qty) : '', '[      ]']),
  );

  drawSection(doc, 'Order notes', so.notes);
  drawSection(doc, 'Receiving', 'Please count items on arrival and report any shortages or damage within 5 business days, quoting the order number above.');
  drawSignatureLines(doc, ['Packed by', 'Received by (print & sign)', 'Date received']);

  finalize(doc, `${company.companyName}  ·  Packing slip for ${number}  ·  This is not an invoice.`);
}
