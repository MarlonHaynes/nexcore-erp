import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, fieldErrors } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { fmtCurrency, fmtCost, fmtDate, fmtNumber, MOVEMENT_LABELS, movementRef } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, StatCard, Badge, Button, Input, Select, Textarea,
  SearchBar, FilterPill, Modal, Confirm, EmptyState, Table, PageLoader, LoadError, Spinner, Tabs,
} from '../components/ui/index.jsx';
import {
  Plus, Package, Edit2, Trash2, AlertTriangle, TrendingUp, Eye, ArrowLeftRight, SlidersHorizontal, Warehouse, History, ShoppingBag,
} from 'lucide-react';

const EMPTY = { name:'', sku:'', category:'', price:'', cost:'', minStock:'', reorderQty:'0', supplierId:'', description:'', barcode:'', openingStock:'0', warehouseId:'' };
const TH = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600';

function validate(form, creating) {
  const e = {};
  if (!form.name.trim())    e.name = 'Product name is required.';
  if (!form.sku.trim())     e.sku  = 'SKU is required.';
  if (!form.category.trim())e.category = 'Category is required.';
  if (form.price === '' || isNaN(form.price) || +form.price < 0) e.price = 'Enter a valid price.';
  if (form.cost === ''  || isNaN(form.cost)  || +form.cost  < 0) e.cost  = 'Enter a valid cost.';
  if (form.minStock === '' || isNaN(form.minStock) || +form.minStock < 0) e.minStock = 'Enter a reorder point.';
  if (form.reorderQty === '' || isNaN(form.reorderQty) || +form.reorderQty < 0) e.reorderQty = 'Enter a reorder quantity.';
  if (creating && (form.openingStock === '' || isNaN(form.openingStock) || +form.openingStock < 0)) e.openingStock = 'Enter 0 or more.';
  return e;
}

const qtyClass = (n) => (n > 0 ? 'text-emerald-400' : n < 0 ? 'text-red-400' : 'text-zinc-500');
const signed = (n) => (n > 0 ? `+${fmtNumber(n)}` : fmtNumber(n));

// ── Stock operations ─────────────────────────────────────────────────────────
function TransferModal({ product, warehouses, onClose, onDone }) {
  const toast = useToast();
  const withStock = product.stockByWarehouse;
  const [form, setForm] = useState(() => ({
    fromWarehouseId: String(withStock[0]?.warehouseId ?? ''),
    toWarehouseId: String(warehouses.find((w) => w.active && w.id !== withStock[0]?.warehouseId)?.id ?? ''),
    qty: '', note: '',
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const available = withStock.find((s) => String(s.warehouseId) === form.fromWarehouseId)?.qty ?? 0;

  async function submit() {
    const e = {};
    if (!(+form.qty > 0)) e.qty = 'Enter a quantity.';
    else if (+form.qty > available) e.qty = `Only ${available} available.`;
    if (form.fromWarehouseId === form.toWarehouseId) e.toWarehouseId = 'Choose a different warehouse.';
    if (Object.keys(e).length) { setErrors(e); return; }
    setBusy(true);
    try {
      const res = await api.post('/stock-transfers', { productId: product.id, fromWarehouseId: +form.fromWarehouseId, toWarehouseId: +form.toWarehouseId, qty: +form.qty, note: form.note });
      toast.success(`TR-${res.data.id}: moved ${form.qty} × ${product.sku}.`, 'Transfer Recorded');
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Transfer ${product.sku}`} subtitle="Moves stock between warehouses. Value is unchanged, so nothing posts to the ledger." maxWidth="max-w-md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={busy}><ArrowLeftRight size={13} />Transfer</Button></>}>
      {withStock.length === 0 ? <p className="text-sm text-zinc-500">No stock on hand to transfer.</p> : (
        <div className="grid grid-cols-2 gap-4">
          <Select label="From" value={form.fromWarehouseId} onChange={(e) => setForm((f) => ({ ...f, fromWarehouseId: e.target.value }))}>
            {withStock.map((s) => <option key={s.warehouseId} value={s.warehouseId}>{s.code} ({s.qty} on hand)</option>)}
          </Select>
          <Select label="To" value={form.toWarehouseId} error={errors.toWarehouseId} onChange={(e) => setForm((f) => ({ ...f, toWarehouseId: e.target.value }))}>
            {warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
          </Select>
          <Input label="Quantity" required type="number" min="1" max={available} value={form.qty} error={errors.qty}
            hint={`${available} available`} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))} />
          <Input label="Note" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Optional" />
        </div>
      )}
    </Modal>
  );
}

function AdjustModal({ product, warehouses, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({ warehouseId: String(warehouses.find((w) => w.isDefault)?.id ?? ''), direction: 'decrease', qty: '', note: '' }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const here = product.stockByWarehouse.find((s) => String(s.warehouseId) === form.warehouseId)?.qty ?? 0;
  const estimate = (+form.qty || 0) * product.avgCost;

  async function submit() {
    const e = {};
    if (!(+form.qty > 0)) e.qty = 'Enter a quantity.';
    else if (form.direction === 'decrease' && +form.qty > here) e.qty = `Only ${here} on hand here.`;
    if (!form.note.trim()) e.note = 'A reason is required for the audit trail.';
    if (Object.keys(e).length) { setErrors(e); return; }
    setBusy(true);
    try {
      const qtyChange = form.direction === 'decrease' ? -form.qty : +form.qty;
      const res = await api.post(`/products/${product.id}/adjustments`, { warehouseId: +form.warehouseId, qtyChange, note: form.note });
      toast.success(`${signed(qtyChange)} ${product.sku} · ${fmtCurrency(res.data.valueChange)} posted to 5100 Inventory Adjustments.`, 'Stock Adjusted');
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Adjust ${product.sku}`} subtitle="Cycle counts, damage, found stock. Posts the value change to the ledger." maxWidth="max-w-md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={form.direction === 'decrease' ? 'danger' : 'primary'} onClick={submit} loading={busy}>Post Adjustment</Button></>}>
      <div className="grid grid-cols-2 gap-4">
        <Select label="Warehouse" value={form.warehouseId} onChange={(e) => setForm((f) => ({ ...f, warehouseId: e.target.value }))}>
          {warehouses.filter((w) => w.active).map((w) => {
            const q = product.stockByWarehouse.find((s) => s.warehouseId === w.id)?.qty ?? 0;
            return <option key={w.id} value={w.id}>{w.code} ({q} on hand)</option>;
          })}
        </Select>
        <Select label="Direction" value={form.direction} onChange={(e) => setForm((f) => ({ ...f, direction: e.target.value }))}>
          <option value="decrease">Remove (write-down)</option>
          <option value="increase">Add (found stock)</option>
        </Select>
        <Input label="Quantity" required type="number" min="1" value={form.qty} error={errors.qty}
          hint={form.qty ? `≈ ${fmtCurrency(estimate)} at average cost` : undefined} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))} />
        <Input label="Reason" required value={form.note} error={errors.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Damaged in handling" />
      </div>
    </Modal>
  );
}

function ProductDetail({ product, warehouses, onClose, onChanged }) {
  const { isAdmin } = useAuth();
  const { data: movements, reload } = useApi(`/products/${product.id}/movements`);
  const [op, setOp] = useState(null);
  const done = () => { setOp(null); reload(); onChanged(); };

  return (
    <>
      <Modal open onClose={onClose} title={`${product.name}`} subtitle={`${product.sku} · ${product.category}${product.supplierName ? ` · ${product.supplierName}` : ''}`} maxWidth="max-w-4xl"
        footer={<>
          <Button variant="secondary" onClick={() => setOp('transfer')}><ArrowLeftRight size={13} />Transfer</Button>
          {isAdmin && <Button variant="secondary" onClick={() => setOp('adjust')}><SlidersHorizontal size={13} />Adjust Stock</Button>}
        </>}>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
          {[
            ['On hand', fmtNumber(product.stock)],
            ['Average cost', fmtCost(product.avgCost)],
            ['Last cost', fmtCurrency(product.lastCost)],
            ['Inventory value', fmtCurrency(product.inventoryValue)],
            ['Reorder at / qty', `${product.minStock} / ${product.reorderQty}`],
          ].map(([label, value]) => (
            <div key={label} className="bg-zinc-900 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-zinc-600">{label}</p>
              <p className="text-sm font-semibold text-zinc-200">{value}</p>
            </div>
          ))}
        </div>

        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">By warehouse</p>
        <div className="flex flex-wrap gap-2 mb-5">
          {warehouses.map((w) => {
            const q = product.stockByWarehouse.find((s) => s.warehouseId === w.id)?.qty ?? 0;
            return (
              <div key={w.id} className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 min-w-32">
                <p className="text-xs text-zinc-500">{w.code}{!w.active && ' (inactive)'}</p>
                <p className={`text-lg font-bold ${q > 0 ? 'text-zinc-100' : 'text-zinc-700'}`}>{fmtNumber(q)}</p>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-2 flex items-center gap-1.5"><History size={12} />Movement history</p>
        <div className="bg-zinc-900 rounded-lg overflow-hidden max-h-80 overflow-y-auto">
          {!movements ? <div className="flex justify-center py-8"><Spinner /></div> : (
            <table className="w-full">
              <thead className="sticky top-0 bg-zinc-900">
                <tr className="border-b border-zinc-800">
                  {['Date', 'Type', 'Ref', 'WH', 'Qty', 'Unit cost', 'Value', 'Balance', 'Balance value'].map((h) => (
                    <th key={h} className="px-3 py-2 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id} className="border-b border-zinc-800 last:border-0">
                    <td className="px-3 py-2 text-xs text-zinc-500 font-mono whitespace-nowrap">{fmtDate(m.movedOn)}</td>
                    <td className="px-3 py-2 text-xs text-zinc-300">{MOVEMENT_LABELS[m.reason]}</td>
                    <td className="px-3 py-2 text-xs font-mono text-indigo-400">{movementRef(m)}</td>
                    <td className="px-3 py-2 text-xs text-zinc-500">{m.warehouseCode}</td>
                    <td className={`px-3 py-2 text-xs font-mono font-semibold ${qtyClass(m.qtyChange)}`}>{signed(m.qtyChange)}</td>
                    <td className="px-3 py-2 text-xs font-mono text-zinc-500">{fmtCost(m.unitCost)}</td>
                    <td className={`px-3 py-2 text-xs font-mono ${qtyClass(m.valueChange)}`}>{m.valueChange === 0 ? '—' : fmtCurrency(m.valueChange)}</td>
                    <td className="px-3 py-2 text-xs font-mono text-zinc-200">{fmtNumber(m.balanceQty)}</td>
                    <td className="px-3 py-2 text-xs font-mono text-zinc-400">{fmtCurrency(m.balanceValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>
      {op === 'transfer' && <TransferModal product={product} warehouses={warehouses} onClose={() => setOp(null)} onDone={done} />}
      {op === 'adjust' && <AdjustModal product={product} warehouses={warehouses} onClose={() => setOp(null)} onDone={done} />}
    </>
  );
}

// ── Tabs ─────────────────────────────────────────────────────────────────────
function ReorderTab({ onChanged }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useApi('/reorder-alerts');
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;
  const alerts = data;
  const allSelected = alerts.length > 0 && alerts.every((a) => selected.has(a.productId));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function createPos() {
    setBusy(true);
    try {
      const res = await api.post('/reorder-alerts/purchase-orders', { productIds: [...selected] });
      const { created, skipped } = res.data;
      toast.success(
        `${created.length ? `Draft ${created.map((id) => `PO-${id}`).join(', ')} created.` : 'No POs created.'}${skipped.length ? ` Skipped (no active supplier): ${skipped.join(', ')}.` : ''}`,
        'Reorder',
      );
      setSelected(new Set());
      reload(); onChanged();
      if (created.length) navigate('/purchasing');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Reorder Alerts</h3>
          <p className="text-xs text-zinc-500 mt-0.5">Projected = on hand − committed to confirmed orders + on order from sent POs. Suggested qty brings it back to reorder point + reorder qty.</p>
        </div>
        <Button onClick={createPos} loading={busy} disabled={selected.size === 0}><ShoppingBag size={13} />Create Draft POs ({selected.size})</Button>
      </div>
      {alerts.length === 0 ? <EmptyState icon={Package} title="Nothing to reorder" message="Every product's projected stock is above its reorder point." /> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-800">
                <th className="pl-4 py-3 w-8">
                  <input type="checkbox" checked={allSelected} aria-label="Select all"
                    onChange={() => setSelected(allSelected ? new Set() : new Set(alerts.map((a) => a.productId)))} />
                </th>
                {['Product', 'On hand', 'Committed', 'On order', 'Projected', 'Reorder pt', 'Suggested', 'Last cost', 'Supplier'].map((h) => <th key={h} className={TH}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.productId} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40">
                  <td className="pl-4 py-3"><input type="checkbox" checked={selected.has(a.productId)} onChange={() => toggle(a.productId)} aria-label={`Select ${a.sku}`} /></td>
                  <td className="px-4 py-3"><p className="text-sm font-medium text-zinc-200">{a.name}</p><p className="text-xs font-mono text-zinc-600">{a.sku}</p></td>
                  <td className="px-4 py-3 text-sm text-zinc-300">{a.qtyOnHand}</td>
                  <td className="px-4 py-3 text-sm text-amber-400">{a.committed ? `−${a.committed}` : '—'}</td>
                  <td className="px-4 py-3 text-sm text-sky-400">{a.onOrder ? `+${a.onOrder}` : '—'}</td>
                  <td className="px-4 py-3 text-sm font-bold text-red-400">{a.projected}</td>
                  <td className="px-4 py-3 text-sm text-zinc-500">{a.reorderPoint}</td>
                  <td className="px-4 py-3 text-sm font-semibold text-indigo-400">{a.suggestedQty}</td>
                  <td className="px-4 py-3 text-sm text-zinc-500">{fmtCurrency(a.lastCost)}</td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{a.supplierName ?? <span className="text-red-400">No supplier</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function MovementsTab({ warehouses }) {
  const [warehouseId, setWarehouseId] = useState('');
  const { data, loading, error, reload } = useApi(`/stock-movements?limit=300${warehouseId ? `&warehouseId=${warehouseId}` : ''}`);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Stock Movements</h3>
          <p className="text-xs text-zinc-500 mt-0.5">Every change to stock, newest first (latest 300).</p>
        </div>
        <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="!w-auto">
          <option value="">All warehouses</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
        </Select>
      </div>
      {error && !data ? <LoadError error={error} onRetry={reload} /> : loading ? <PageLoader /> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr className="border-b border-zinc-800">{['Date', 'Product', 'WH', 'Type', 'Ref', 'Qty', 'Unit cost', 'Value', 'By'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40">
                  <td className="px-4 py-2.5 text-xs font-mono text-zinc-500 whitespace-nowrap">{fmtDate(m.movedOn)}</td>
                  <td className="px-4 py-2.5"><span className="text-sm text-zinc-300">{m.productName}</span> <span className="text-xs font-mono text-zinc-600">{m.sku}</span></td>
                  <td className="px-4 py-2.5 text-xs text-zinc-500">{m.warehouseCode}</td>
                  <td className="px-4 py-2.5 text-xs text-zinc-400">{MOVEMENT_LABELS[m.reason]}</td>
                  <td className="px-4 py-2.5 text-xs font-mono text-indigo-400">{movementRef(m)}</td>
                  <td className={`px-4 py-2.5 text-sm font-mono font-semibold ${qtyClass(m.qtyChange)}`}>{signed(m.qtyChange)}</td>
                  <td className="px-4 py-2.5 text-xs font-mono text-zinc-500">{fmtCost(m.unitCost)}</td>
                  <td className={`px-4 py-2.5 text-xs font-mono ${qtyClass(m.valueChange)}`}>{m.valueChange === 0 ? '—' : fmtCurrency(m.valueChange)}</td>
                  <td className="px-4 py-2.5 text-xs text-zinc-600">{m.createdByName ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function WarehousesTab({ warehouses, reload }) {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const [edit, setEdit] = useState(null); // null | {} (new) | warehouse
  const [form, setForm] = useState({ code: '', name: '', address: '', active: true });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  function open(w) {
    setEdit(w ?? {});
    setForm(w ? { code: w.code, name: w.name, address: w.address, active: w.active } : { code: '', name: '', address: '', active: true });
    setErrors({});
  }
  async function save() {
    setBusy(true);
    try {
      if (edit.id) await api.put(`/warehouses/${edit.id}`, form); else await api.post('/warehouses', form);
      toast.success(`Warehouse ${form.code.toUpperCase()} saved.`);
      setEdit(null); reload();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card>
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Warehouses</h3>
            <p className="text-xs text-zinc-500 mt-0.5">Sales orders ship from, and purchase orders receive into, a warehouse.</p>
          </div>
          {isAdmin && <Button size="sm" onClick={() => open(null)}><Plus size={13} />Add Warehouse</Button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr className="border-b border-zinc-800">{['Code', 'Name', 'Address', 'Products', 'Units', 'Status', ''].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
            <tbody>
              {warehouses.map((w) => (
                <tr key={w.id} className="border-b border-zinc-900 last:border-0">
                  <td className="px-4 py-3 text-sm font-mono font-semibold text-indigo-400">{w.code}</td>
                  <td className="px-4 py-3 text-sm text-zinc-200">{w.name}{w.isDefault && <span className="ml-2 text-[10px] uppercase tracking-wider text-zinc-500 border border-zinc-700 rounded px-1.5 py-0.5">Default</span>}</td>
                  <td className="px-4 py-3 text-sm text-zinc-500">{w.address || '—'}</td>
                  <td className="px-4 py-3 text-sm text-zinc-400">{w.products}</td>
                  <td className="px-4 py-3 text-sm text-zinc-300">{fmtNumber(w.units)}</td>
                  <td className="px-4 py-3"><Badge status={w.active ? 'active' : 'inactive'} /></td>
                  <td className="px-4 py-3 text-right">{isAdmin && <Button variant="ghost" size="sm" onClick={() => open(w)}><Edit2 size={13} /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? `Edit ${edit.code}` : 'Add Warehouse'} maxWidth="max-w-md"
          footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
          <div className="grid grid-cols-3 gap-4">
            <Input label="Code" required value={form.code} error={errors.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="VAN" />
            <Input label="Name" required value={form.name} error={errors.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="col-span-2" />
            <Input label="Address" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className="col-span-3" />
            <label className="col-span-3 flex items-center gap-2 text-sm text-zinc-400">
              <input type="checkbox" checked={form.active} disabled={edit.isDefault} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
              Active {edit.isDefault && <span className="text-xs text-zinc-600">(the default warehouse must stay active)</span>}
            </label>
          </div>
        </Modal>
      )}
    </>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function Inventory() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/products');
  const { data: suppliersData } = useApi('/suppliers');
  const warehousesQ = useApi('/warehouses');
  const alertsQ = useApi('/reorder-alerts');
  const [tab, setTab] = useState('products');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [detailId, setDetailId] = useState(null);

  const products = useMemo(() => data ?? [], [data]);
  const suppliers = suppliersData ?? [];
  const warehouses = useMemo(() => warehousesQ.data ?? [], [warehousesQ.data]);
  const categories = useMemo(() => [...new Set(products.map(p => p.category))].sort(), [products]);
  const detail = products.find((p) => p.id === detailId);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return products.filter(p =>
      (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) &&
      (!catFilter || p.category === catFilter) &&
      (stockFilter !== 'low' || p.stock <= p.minStock));
  }, [products, search, catFilter, stockFilter]);

  const stats = useMemo(() => ({
    total: products.length,
    // Display-only sum of server-computed values; the authoritative total
    // (reconciled to GL 1300) is on Reports → Overview.
    value: products.reduce((s,p)=>s+p.inventoryValue,0),
    lowStock: products.filter(p=>p.stock<=p.minStock).length,
  }), [products]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  const refreshAll = () => { reload(); warehousesQ.reload(); alertsQ.reload(); };

  function openNew() { setEditing(null); setForm({ ...EMPTY, warehouseId: String(warehouses.find((w) => w.isDefault)?.id ?? '') }); setErrors({}); setModal(true); }
  function openEdit(p) {
    setEditing(p.id);
    setForm({ name:p.name, sku:p.sku, category:p.category, price:String(p.price), cost:String(p.lastCost),
      minStock:String(p.minStock), reorderQty:String(p.reorderQty), supplierId:p.supplierId ? String(p.supplierId) : '',
      description:p.description||'', barcode:p.barcode||'', openingStock:'0', warehouseId:'' });
    setErrors({});
    setModal(true);
  }

  async function handleSave() {
    const e = validate(form, !editing);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    // Opening stock only applies when creating; edits never touch quantities.
    const { openingStock, warehouseId, ...details } = form;
    const update = { ...details, supplierId: form.supplierId ? +form.supplierId : null };
    try {
      if (editing) {
        await api.put(`/products/${editing}`, update);
        toast.success('Product updated successfully.');
      } else {
        await api.post('/products', { ...update, openingStock, warehouseId: warehouseId ? +warehouseId : undefined });
        toast.success('Product added to inventory.');
      }
      refreshAll(); setModal(false);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.delete(`/products/${target.id}`);
      toast.success(`${target.name} has been removed.`);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const f = (k) => e => setForm(f=>({...f,[k]:e.target.value}));

  const columns = [
    { key:'name',     label:'Product',   render:p=>(
      <div>
        <p className="font-medium text-zinc-200">{p.name}</p>
        <p className="text-xs text-zinc-600 font-mono mt-0.5">{p.sku} · {p.category}</p>
      </div>
    )},
    { key:'price',    label:'Price',     render:p=><span className="font-medium text-emerald-400">{fmtCurrency(p.price)}</span> },
    { key:'avgCost',  label:'Avg Cost',  render:p=><span className="text-zinc-400 font-mono text-xs">{fmtCost(p.avgCost)}</span> },
    { key:'margin',   label:'Margin',    render:p=>{
      const m = p.price > 0 ? ((p.price-p.avgCost)/p.price*100).toFixed(0) : 0;
      return <span className={m>=30?'text-emerald-400':m>=15?'text-amber-400':'text-red-400'}>{m}%</span>;
    }},
    { key:'stock',    label:'On Hand',   render:p=>(
      <div>
        <span className={`font-bold ${p.stock<=p.minStock?'text-red-400':p.stock<=p.minStock*2?'text-amber-400':'text-zinc-300'}`}>{fmtNumber(p.stock)}</span>
        <p className="text-[10px] text-zinc-600 font-mono">{p.stockByWarehouse.map((s) => `${s.code} ${s.qty}`).join(' · ') || '—'}</p>
      </div>
    )},
    { key:'minStock', label:'Reorder At', render:p=><span className="text-zinc-600">{p.minStock}</span> },
    { key:'value',    label:'Value',     render:p=><span className="text-zinc-300">{fmtCurrency(p.inventoryValue)}</span> },
    { key:'status',   label:'Status',    render:p=><Badge status={p.stock<=p.minStock?'low':'ok'} label={p.stock<=p.minStock?'Low Stock':'In Stock'} /> },
    { key:'actions',  label:'',          tdClass:'text-right', render:p=>(
      <div className="flex items-center justify-end gap-1">
        <Button variant="ghost" size="sm" onClick={e=>{e.stopPropagation();setDetailId(p.id)}}><Eye size={13}/></Button>
        <Button variant="ghost" size="sm" onClick={e=>{e.stopPropagation();openEdit(p)}}><Edit2 size={13}/></Button>
        {isAdmin && <Button variant="danger" size="sm" onClick={e=>{e.stopPropagation();setDeleteTarget(p)}}><Trash2 size={13}/></Button>}
      </div>
    )},
  ];

  const alertCount = alertsQ.data?.length;
  const tabs = [
    { value: 'products', label: 'Products', count: products.length },
    { value: 'reorder', label: 'Reorder Alerts', count: alertCount },
    { value: 'movements', label: 'Stock Movements' },
    { value: 'warehouses', label: 'Warehouses', count: warehouses.length },
  ];

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${stats.total} products · ${warehouses.length} warehouses · weighted-average costing`}
        actions={tab === 'products' && <Button onClick={openNew}><Plus size={14}/>Add Product</Button>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Products" value={fmtNumber(stats.total)} icon={Package} iconColor="text-indigo-400" iconBg="bg-indigo-950/60" />
        <StatCard label="Inventory Value" value={fmtCurrency(stats.value)} sub="At weighted-average cost" icon={TrendingUp} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Needs Reordering" value={alertCount ?? '—'} sub="Projected ≤ reorder point" icon={AlertTriangle} iconColor="text-red-400" iconBg="bg-red-950/60" />
        <StatCard label="Warehouses" value={warehouses.filter((w) => w.active).length} sub={warehouses.map((w) => w.code).join(' · ')} icon={Warehouse} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      <div className="mb-4"><Tabs tabs={tabs} active={tab} onChange={setTab} /></div>

      {tab === 'products' && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <SearchBar value={search} onChange={setSearch} placeholder="Search products, SKU…" className="w-72" />
            <div className="flex gap-2 flex-wrap">
              <FilterPill label="All" active={!catFilter} onClick={()=>setCatFilter('')} />
              {categories.map(c=>(
                <FilterPill key={c} label={c} active={catFilter===c} onClick={()=>setCatFilter(catFilter===c?'':c)} />
              ))}
            </div>
            <FilterPill label="⚠ Low Stock" active={stockFilter==='low'} onClick={()=>setStockFilter(stockFilter==='low' ? '' : 'low')} />
          </div>
          <Card>
            <Table
              columns={columns}
              data={filtered}
              onRowClick={(p) => setDetailId(p.id)}
              emptyState={
                <EmptyState icon={Package} title="No products found" message="Try adjusting your search or filters."
                  action={!search&&!catFilter&&<Button onClick={openNew}><Plus size={14}/>Add first product</Button>}
                />
              }
            />
          </Card>
        </>
      )}
      {tab === 'reorder' && <ReorderTab onChanged={refreshAll} />}
      {tab === 'movements' && <MovementsTab warehouses={warehouses} />}
      {tab === 'warehouses' && <WarehousesTab warehouses={warehouses} reload={warehousesQ.reload} />}

      {detail && <ProductDetail key={detail.id} product={detail} warehouses={warehouses} onClose={() => setDetailId(null)} onChanged={refreshAll} />}

      <Modal
        open={modal}
        onClose={()=>setModal(false)}
        title={editing ? 'Edit Product' : 'Add Product'}
        subtitle={editing ? 'Stock changes through receipts, shipments, transfers and adjustments — not by editing.' : 'Add a new product to inventory.'}
        maxWidth="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={()=>setModal(false)}>Cancel</Button>
            <Button onClick={handleSave} loading={saving}>{editing?'Save Changes':'Add Product'}</Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Product Name" required value={form.name} onChange={f('name')} error={errors.name} placeholder="e.g. Industrial Sensor Module" className="sm:col-span-2" />
          <Input label="SKU" required value={form.sku} onChange={f('sku')} error={errors.sku} placeholder="e.g. ISM-001" />
          <Input label="Category" required value={form.category} onChange={f('category')} error={errors.category} placeholder="e.g. Electronics" />
          <Input label="Sale Price (CAD)" required type="number" min="0" step="0.01" value={form.price} onChange={f('price')} error={errors.price} placeholder="0.00" />
          <Input label={editing ? 'Last Purchase Cost' : 'Unit Cost'} required type="number" min="0" step="0.01" value={form.cost} onChange={f('cost')} error={errors.cost} placeholder="0.00"
            hint={editing ? 'Default price on new POs. Average cost is calculated from receipts.' : 'Values the opening stock below.'} />
          <Input label="Reorder Point" required type="number" min="0" value={form.minStock} onChange={f('minStock')} error={errors.minStock} placeholder="0" hint="Alert when projected stock falls to this level." />
          <Input label="Reorder Quantity" required type="number" min="0" value={form.reorderQty} onChange={f('reorderQty')} error={errors.reorderQty} placeholder="0" hint="Extra units to order above the reorder point." />
          {!editing && (
            <>
              <Input label="Opening Stock" type="number" min="0" value={form.openingStock} onChange={f('openingStock')} error={errors.openingStock}
                disabled={!isAdmin} hint={isAdmin ? 'Posted as opening inventory in the ledger.' : 'Only admins can set opening stock.'} />
              <Select label="Into Warehouse" value={form.warehouseId} onChange={f('warehouseId')} disabled={!isAdmin || !(+form.openingStock > 0)}>
                {warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </Select>
            </>
          )}
          <Select label="Preferred Supplier" value={form.supplierId} onChange={f('supplierId')}>
            <option value="">— No supplier —</option>
            {suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Input label="Barcode / UPC" value={form.barcode} onChange={f('barcode')} placeholder="Optional" />
          <Textarea label="Description" value={form.description} onChange={f('description')} placeholder="Optional product description" className="sm:col-span-2" />
        </div>
      </Modal>

      <Confirm
        open={!!deleteTarget}
        onClose={()=>setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Product"
        message={`Delete "${deleteTarget?.name}"? Products used on quotes or orders, or with stock on hand, cannot be deleted.`}
        confirmLabel="Delete Product"
      />
    </div>
  );
}
