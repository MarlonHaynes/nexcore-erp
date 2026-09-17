export const fmtCurrency = (n, currency = 'CAD') =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n ?? 0);

export const fmtNumber = (n) =>
  new Intl.NumberFormat('en-CA').format(n ?? 0);

// The API sends calendar dates as 'YYYY-MM-DD' and timestamps as full ISO
// strings. A bare date must be parsed as LOCAL midnight; `new Date('2026-09-17')`
// would be UTC midnight and display as the previous day in Toronto.
const toDate = (d) => new Date(d.length === 10 ? `${d}T00:00:00` : d);

export const fmtDate = (d) => {
  if (!d) return '—';
  return toDate(d).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
};

export const fmtDateShort = (d) => {
  if (!d) return '—';
  return toDate(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
};

/** Today as 'YYYY-MM-DD' in the browser's local timezone (for date inputs). */
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const STATUS_COLORS = {
  // Sales orders
  draft:     { bg: 'bg-zinc-800',   text: 'text-zinc-400',   dot: 'bg-zinc-500'   },
  confirmed: { bg: 'bg-blue-950',   text: 'text-blue-400',   dot: 'bg-blue-500'   },
  shipped:   { bg: 'bg-violet-950', text: 'text-violet-400', dot: 'bg-violet-500' },
  invoiced:  { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  // POs
  sent:      { bg: 'bg-amber-950',  text: 'text-amber-400',  dot: 'bg-amber-500'  },
  received:  { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  // Invoices
  paid:      { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  unpaid:    { bg: 'bg-amber-950',  text: 'text-amber-400',  dot: 'bg-amber-500'  },
  overdue:   { bg: 'bg-red-950',    text: 'text-red-400',    dot: 'bg-red-500'    },
  partial:   { bg: 'bg-sky-950',    text: 'text-sky-400',    dot: 'bg-sky-500'    },
  // Customers/Suppliers
  active:    { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  inactive:  { bg: 'bg-zinc-800',   text: 'text-zinc-400',   dot: 'bg-zinc-500'   },
  // Stock
  ok:        { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  low:       { bg: 'bg-red-950',    text: 'text-red-400',    dot: 'bg-red-500'    },
  // TX
  income:    { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  expense:   { bg: 'bg-red-950',    text: 'text-red-400',    dot: 'bg-red-500'    },
  // Quotes ('draft' and 'sent' shared above)
  accepted:  { bg: 'bg-emerald-950',text: 'text-emerald-400',dot: 'bg-emerald-500'},
  declined:  { bg: 'bg-red-950',    text: 'text-red-400',    dot: 'bg-red-500'    },
  expired:   { bg: 'bg-orange-950', text: 'text-orange-400', dot: 'bg-orange-500' },
  converted: { bg: 'bg-indigo-950', text: 'text-indigo-400', dot: 'bg-indigo-500' },
};

export const fmtCost = (n) =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n ?? 0);

export const MOVEMENT_LABELS = {
  opening: 'Opening stock',
  adjustment: 'Adjustment',
  purchase_receipt: 'PO receipt',
  sales_shipment: 'Shipment',
  transfer_in: 'Transfer in',
  transfer_out: 'Transfer out',
};

/** Human reference for a stock movement, e.g. "PO-2001", "SO-1004", "TR-5001". */
export const movementRef = (m) =>
  m.refType === 'purchase_order' ? `PO-${m.refId}`
    : m.refType === 'sales_order' ? `SO-${m.refId}`
    : m.refType === 'stock_transfer' ? `TR-${m.refId}`
    : '—';

export const SO_FLOW   = { draft:'confirmed', confirmed:'shipped', shipped:'invoiced' };
export const SO_ACTION = { draft:'Confirm Order', confirmed:'Mark Shipped', shipped:'Generate Invoice' };
export const PO_FLOW   = { draft:'sent', sent:'received' };
export const PO_ACTION = { draft:'Send to Supplier', sent:'Mark Received' };
