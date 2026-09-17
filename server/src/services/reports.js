// Financial reports built from the general ledger — not from invoices or
// orders — so they reflect exactly what was posted. All sums happen in SQL.

/**
 * Trial balance as of a date: every account's net balance shown in its debit
 * or credit column. In a correct double-entry ledger the two columns are
 * equal; `balanced` proves it.
 */
export async function trialBalance(db, asOf) {
  const accounts = await db.query(
    `WITH totals AS (
       SELECT a.id, a.code, a.name, a.type,
              COALESCE(sum(l.debit), 0)  AS debits,
              COALESCE(sum(l.credit), 0) AS credits
         FROM accounts a
         LEFT JOIN (journal_lines l JOIN journal_entries e ON e.id = l.entry_id AND e.entry_date <= $1)
                ON l.account_id = a.id
        GROUP BY a.id)
     SELECT id, code, name, type,
            GREATEST(debits - credits, 0)::numeric(14,2) AS debit,
            GREATEST(credits - debits, 0)::numeric(14,2) AS credit
       FROM totals
      ORDER BY code`,
    [asOf],
  );
  const totals = await db.one(
    `SELECT COALESCE(sum(l.debit), 0)::numeric(14,2) AS debit, COALESCE(sum(l.credit), 0)::numeric(14,2) AS credit,
            COALESCE(sum(l.debit), 0) = COALESCE(sum(l.credit), 0) AS balanced
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE e.entry_date <= $1`,
    [asOf],
  );
  return { asOf, accounts, totals: { debit: totals.debit, credit: totals.credit }, balanced: totals.balanced };
}

/**
 * Profit & loss for a period:
 *   Revenue − Cost of sales (5xxx) = Gross profit − Operating expenses (6xxx) = Net income
 */
export async function profitAndLoss(db, from, to) {
  const lines = await db.query(
    `SELECT a.code, a.name,
            CASE WHEN a.type = 'revenue' THEN 'revenue'
                 WHEN a.code LIKE '5%'     THEN 'costOfSales'
                 ELSE 'operatingExpenses' END AS section,
            CASE WHEN a.type = 'revenue' THEN sum(l.credit - l.debit)
                 ELSE sum(l.debit - l.credit) END::numeric(14,2) AS amount
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id
       JOIN accounts a ON a.id = l.account_id
      WHERE a.type IN ('revenue', 'expense') AND e.entry_date BETWEEN $1 AND $2
      GROUP BY a.id
     HAVING sum(l.debit - l.credit) <> 0
      ORDER BY a.code`,
    [from, to],
  );
  const t = await db.one(
    `WITH s AS (
       SELECT COALESCE(sum(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit END), 0) AS revenue,
              COALESCE(sum(CASE WHEN a.code LIKE '5%' THEN l.debit - l.credit END), 0)    AS cost_of_sales,
              COALESCE(sum(CASE WHEN a.code LIKE '6%' THEN l.debit - l.credit END), 0)    AS operating_expenses
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l.entry_id
         JOIN accounts a ON a.id = l.account_id
        WHERE e.entry_date BETWEEN $1 AND $2)
     SELECT revenue::numeric(14,2), cost_of_sales::numeric(14,2), operating_expenses::numeric(14,2),
            (revenue - cost_of_sales)::numeric(14,2) AS gross_profit,
            (revenue - cost_of_sales - operating_expenses)::numeric(14,2) AS net_income
       FROM s`,
    [from, to],
  );
  const section = (name) => lines.filter((l) => l.section === name).map(({ code, name: n, amount }) => ({ code, name: n, amount }));
  return {
    from, to,
    revenue: section('revenue'),
    costOfSales: section('costOfSales'),
    operatingExpenses: section('operatingExpenses'),
    totals: t,
  };
}

/**
 * Accounts receivable aging as of a date. Payments made after `asOf` are
 * excluded, so you can see what was outstanding on any past date.
 * The report total is reconciled against the ledger's AR account balance:
 * if the invoice subledger and the GL ever disagree, `reconciles` is false.
 */
export async function arAging(db, asOf) {
  const OPEN_INVOICES = `
    SELECT inv.id, inv.customer_id, c.name AS customer_name, inv.issue_date, inv.due_date, inv.total,
           (inv.total - COALESCE(p.paid, 0))::numeric(14,2) AS balance,
           GREATEST($1::date - inv.due_date, 0) AS days_overdue,
           CASE WHEN $1::date <= inv.due_date     THEN 'current'
                WHEN $1::date - inv.due_date <= 30 THEN 'days1to30'
                WHEN $1::date - inv.due_date <= 60 THEN 'days31to60'
                WHEN $1::date - inv.due_date <= 90 THEN 'days61to90'
                ELSE 'over90' END AS bucket
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payments
                          WHERE invoice_id = inv.id AND payment_date <= $1) p ON true
     WHERE inv.issue_date <= $1 AND inv.total - COALESCE(p.paid, 0) > 0`;

  const invoices = await db.query(`${OPEN_INVOICES} ORDER BY days_overdue DESC, inv.id`, [asOf]);

  // GROUPING SETS returns one row per customer plus a grand-total row
  // (where customer_id IS NULL) from a single scan.
  const rows = await db.query(
    `WITH open AS (${OPEN_INVOICES})
     SELECT customer_id, customer_name,
            COALESCE(sum(balance) FILTER (WHERE bucket = 'current'), 0)::numeric(14,2)    AS current,
            COALESCE(sum(balance) FILTER (WHERE bucket = 'days1to30'), 0)::numeric(14,2)  AS days1to30,
            COALESCE(sum(balance) FILTER (WHERE bucket = 'days31to60'), 0)::numeric(14,2) AS days31to60,
            COALESCE(sum(balance) FILTER (WHERE bucket = 'days61to90'), 0)::numeric(14,2) AS days61to90,
            COALESCE(sum(balance) FILTER (WHERE bucket = 'over90'), 0)::numeric(14,2)     AS over90,
            COALESCE(sum(balance), 0)::numeric(14,2) AS total
       FROM open
      GROUP BY GROUPING SETS ((customer_id, customer_name), ())
      ORDER BY customer_id IS NULL, total DESC`,
    [asOf],
  );
  const grand = rows.find((r) => r.customerId === null) ?? { current: 0, days1to30: 0, days31to60: 0, days61to90: 0, over90: 0, total: 0 };
  const customers = rows.filter((r) => r.customerId !== null);

  const recon = await db.one(
    `SELECT COALESCE(sum(l.debit - l.credit), 0)::numeric(14,2) AS gl_balance,
            COALESCE(sum(l.debit - l.credit), 0) = $2::numeric AS reconciles
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id
       JOIN accounts a ON a.id = l.account_id
      WHERE a.code = '1200' AND e.entry_date <= $1`,
    [asOf, grand.total],
  );

  const { customerId: _c, customerName: _n, ...totals } = grand;
  return { asOf, customers, invoices, totals, glBalance: recon.glBalance, reconciles: recon.reconciles };
}

/** Revenue / expenses / profit per month for the last `months` months (from the GL). */
export function monthlyTrend(db, months = 8) {
  return db.query(
    `SELECT to_char(m.month, 'Mon') AS month, to_char(m.month, 'YYYY-MM') AS key,
            COALESCE(sum(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit END), 0)::numeric(14,2) AS revenue,
            COALESCE(sum(CASE WHEN a.type = 'expense' THEN l.debit - l.credit END), 0)::numeric(14,2) AS expenses,
            (COALESCE(sum(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit END), 0)
             - COALESCE(sum(CASE WHEN a.type = 'expense' THEN l.debit - l.credit END), 0))::numeric(14,2) AS profit
       FROM generate_series(date_trunc('month', CURRENT_DATE) - make_interval(months => $1 - 1),
                            date_trunc('month', CURRENT_DATE), interval '1 month') AS m(month)
       LEFT JOIN journal_entries e ON date_trunc('month', e.entry_date) = m.month
       LEFT JOIN journal_lines l ON l.entry_id = e.id
       LEFT JOIN accounts a ON a.id = l.account_id
      GROUP BY m.month
      ORDER BY m.month`,
    [months],
  );
}

export async function dashboard(db) {
  const kpis = await db.one(
    `WITH pl AS (
       SELECT COALESCE(sum(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit END), 0) AS revenue,
              COALESCE(sum(CASE WHEN a.type = 'expense' THEN l.debit - l.credit END), 0) AS expenses
         FROM journal_lines l JOIN accounts a ON a.id = l.account_id)
     SELECT
       pl.revenue::numeric(14,2)                AS total_revenue,
       pl.expenses::numeric(14,2)               AS total_expenses,
       (pl.revenue - pl.expenses)::numeric(14,2) AS net_profit,
       (SELECT count(*) FROM sales_orders WHERE status IN ('draft', 'confirmed', 'shipped'))::int AS open_orders,
       -- "Needs reordering" uses projected stock, not just what's on the shelf.
       (SELECT count(*) FROM inventory_position ip JOIN products p ON p.id = ip.product_id
         WHERE ip.projected <= p.min_stock)::int AS low_stock,
       (SELECT count(*) FROM quote_summaries WHERE effective_status = 'sent')::int AS open_quotes,
       (SELECT COALESCE(sum(subtotal), 0) FROM quote_summaries WHERE effective_status = 'sent')::numeric(14,2) AS open_quotes_value,
       (SELECT COALESCE(sum(balance), 0) FROM invoice_balances)::numeric(14,2) AS unpaid_ar,
       (SELECT count(*) FROM invoice_balances WHERE status = 'overdue')::int AS overdue_count
       FROM pl`,
  );
  const [monthlyData, topCustomers, recentOrders, statusBreakdown, lowStockItems] = await Promise.all([
    monthlyTrend(db, 8),
    db.query(
      `SELECT c.name, sum(inv.subtotal)::numeric(14,2) AS revenue
         FROM invoices inv JOIN customers c ON c.id = inv.customer_id
        GROUP BY c.id ORDER BY revenue DESC LIMIT 5`,
    ),
    db.query(
      `SELECT so.id, c.name AS customer_name, so.order_date AS date, so.status, t.subtotal
         FROM sales_orders so JOIN customers c ON c.id = so.customer_id
         JOIN sales_order_totals t ON t.sales_order_id = so.id
        ORDER BY so.id DESC LIMIT 8`,
    ),
    db.query(
      `SELECT s.status, count(so.id)::int AS count
         FROM unnest(ARRAY['draft', 'confirmed', 'shipped', 'invoiced']) WITH ORDINALITY AS s(status, ord)
         LEFT JOIN sales_orders so ON so.status = s.status
        GROUP BY s.status, s.ord ORDER BY s.ord`,
    ),
    db.query(
      `SELECT p.id, p.name, p.sku, ip.qty_on_hand AS stock, ip.projected, p.min_stock
         FROM inventory_position ip JOIN products p ON p.id = ip.product_id
        WHERE ip.projected <= p.min_stock
        ORDER BY ip.projected::numeric / GREATEST(p.min_stock, 1), p.name LIMIT 5`,
    ),
  ]);
  return { ...kpis, monthlyData, topCustomers, recentOrders, statusBreakdown, lowStockItems };
}

/**
 * Inventory valuation at weighted-average cost. Product values are the exact
 * figures the ledger was posted with, so total_value must equal GL 1300.
 * Per-warehouse values are an allocation (units × company-wide average).
 */
export async function inventoryValuation(db) {
  const products = await db.query(
    `SELECT p.id, p.name, p.sku, p.category, ps.qty_on_hand AS stock, p.min_stock, ps.avg_cost, p.price,
            p.inventory_value AS cost_value,
            (ps.qty_on_hand * p.price)::numeric(14,2) AS retail_value
       FROM products p JOIN product_stock ps ON ps.product_id = p.id
      ORDER BY p.inventory_value DESC, p.name`,
  );
  const byCategory = await db.query(
    `SELECT p.category, count(*)::int AS count, sum(ps.qty_on_hand)::int AS items,
            sum(p.inventory_value)::numeric(14,2) AS value
       FROM products p JOIN product_stock ps ON ps.product_id = p.id
      GROUP BY p.category ORDER BY value DESC`,
  );
  const byWarehouse = await db.query(
    `SELECT w.id, w.code, w.name, COALESCE(sum(sl.qty_on_hand), 0)::int AS units,
            COALESCE(sum(round(sl.qty_on_hand * ps.avg_cost, 2)), 0)::numeric(14,2) AS value
       FROM warehouses w
       LEFT JOIN stock_levels sl ON sl.warehouse_id = w.id
       LEFT JOIN product_stock ps ON ps.product_id = sl.product_id
      GROUP BY w.id ORDER BY w.is_default DESC, w.code`,
  );
  const totals = await db.one(
    `SELECT COALESCE(sum(p.inventory_value), 0)::numeric(14,2) AS total_value,
            COALESCE(sum(ps.qty_on_hand * p.price), 0)::numeric(14,2) AS retail_value,
            (SELECT COALESCE(sum(l.debit - l.credit), 0) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
              WHERE a.code = '1300')::numeric(14,2) AS gl_inventory_balance
       FROM products p JOIN product_stock ps ON ps.product_id = p.id`,
  );
  return { products, byCategory, byWarehouse, ...totals };
}
