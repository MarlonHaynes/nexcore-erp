import { PlusCircle, Trash2 } from 'lucide-react';
import { fmtCurrency } from '../../utils/format';

export function LineItems({ items, products, onChange, type = 'sale' }) {
  const priceField = type === 'sale' ? 'unitPrice' : 'unitCost';
  // New purchase lines default to the last price paid for the product.
  const productPrice = (p) => (type === 'sale' ? p.price : p.lastCost);

  function addLine() {
    onChange([...items, { productId: '', qty: 1, [priceField]: 0 }]);
  }

  function removeLine(i) {
    onChange(items.filter((_, idx) => idx !== i));
  }

  function updateLine(i, field, val) {
    onChange(items.map((item, idx) => {
      if (idx !== i) return item;
      const updated = { ...item, [field]: val };
      if (field === 'productId' && val) {
        const p = products.find(p => p.id === parseInt(val));
        if (p) updated[priceField] = productPrice(p);
      }
      return updated;
    }));
  }

  const total = items.reduce((s, l) => {
    const qty = parseInt(l.qty) || 0;
    const price = parseFloat(l[priceField]) || 0;
    return s + qty * price;
  }, 0);

  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Line Items</div>

      {/* Header row */}
      <div className="grid grid-cols-[1fr_80px_110px_32px] gap-2 mb-1.5 px-1">
        <p className="text-[10px] text-zinc-600 uppercase tracking-wider">Product</p>
        <p className="text-[10px] text-zinc-600 uppercase tracking-wider">Qty</p>
        <p className="text-[10px] text-zinc-600 uppercase tracking-wider">{type === 'sale' ? 'Unit Price' : 'Unit Cost'}</p>
        <span />
      </div>

      {items.map((line, i) => {
        const qty = parseInt(line.qty) || 0;
        const price = parseFloat(line[priceField]) || 0;
        const subtotal = qty * price;
        return (
          <div key={i} className="grid grid-cols-[1fr_80px_110px_32px] gap-2 mb-2 items-start">
            <div>
              <select
                value={line.productId}
                onChange={e => updateLine(i, 'productId', e.target.value)}
                className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-2 text-sm text-zinc-200 w-full outline-none focus:border-indigo-600 transition-colors"
              >
                <option value="">— Select product —</option>
                {products.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
              {subtotal > 0 && (
                <p className="text-[10px] text-zinc-600 mt-0.5 px-1">{fmtCurrency(subtotal)}</p>
              )}
            </div>
            <input
              type="number"
              min="1"
              value={line.qty}
              onChange={e => updateLine(i, 'qty', e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-2 text-sm text-zinc-200 outline-none focus:border-indigo-600 transition-colors w-full"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={line[priceField]}
              onChange={e => updateLine(i, priceField, e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-2 text-sm text-zinc-200 outline-none focus:border-indigo-600 transition-colors w-full"
            />
            <button
              onClick={() => removeLine(i)}
              className="w-8 h-9 flex items-center justify-center text-zinc-700 hover:text-red-400 transition-colors rounded-lg hover:bg-red-950/30"
            >
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}

      <button
        onClick={addLine}
        className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 transition-colors mt-1"
      >
        <PlusCircle size={13} />
        Add line item
      </button>

      {items.length > 0 && (
        <div className="mt-3 pt-3 border-t border-zinc-800 flex justify-end">
          <div className="text-right">
            <p className="text-xs text-zinc-500 uppercase tracking-wider mb-0.5">
              {type === 'sale' ? 'Subtotal (before tax)' : 'PO Total'}
            </p>
            <p className="text-lg font-bold text-zinc-100">{fmtCurrency(total)}</p>
          </div>
        </div>
      )}
    </div>
  );
}
