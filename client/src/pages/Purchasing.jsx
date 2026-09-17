import { useState, useMemo } from 'react';
import { purchaseOrdersService, suppliersService, productsService } from '../services/db';
import { fmtCurrency, fmtDate, PO_FLOW, PO_ACTION } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Select, Textarea,
  SearchBar, Modal, Confirm, EmptyState, Tabs
} from '../components/ui/index.jsx';
import { LineItems } from '../components/ui/LineItems.jsx';
import { Plus, Truck, Eye, Trash2, ChevronRight, PackageCheck } from 'lucide-react';

function validate(form, items) {
  const e = {};
  if (!form.supplierId) e.supplierId = 'Select a supplier.';
  if (!items.some(i=>i.productId&&+i.qty>0)) e.items = 'Add at least one item.';
  return e;
}

export default function Purchasing() {
  const toast = useToast();
  const [orders, setOrders] = useState(() => purchaseOrdersService.all());
  // Lookup lists are loaded once on mount (same as before), so no setters.
  const [suppliers] = useState(() => suppliersService.all());
  const [products] = useState(() => productsService.all());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ supplierId:'', notes:'' });
  const [lineItems, setLineItems] = useState([{ productId:'', qty:1, unitCost:0 }]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [receiveTarget, setReceiveTarget] = useState(null);

  function refresh() { setOrders(purchaseOrdersService.all()); }

  const suppMap = Object.fromEntries(suppliers.map(s=>[s.id,s]));
  const prodMap = Object.fromEntries(products.map(p=>[p.id,p]));

  const filtered = useMemo(() =>
    purchaseOrdersService.all({ search, status: statusFilter||undefined }),
  [orders, search, statusFilter]);

  const counts = useMemo(() => ({
    all: orders.length,
    draft: orders.filter(o=>o.status==='draft').length,
    sent: orders.filter(o=>o.status==='sent').length,
    received: orders.filter(o=>o.status==='received').length,
  }), [orders]);

  function openCreate() {
    setForm({ supplierId:'', notes:'' });
    setLineItems([{ productId:'', qty:1, unitCost:0 }]);
    setErrors({});
    setModal(true);
  }

  async function handleCreate() {
    const e = validate(form, lineItems);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    await new Promise(r=>setTimeout(r,350));
    const items = lineItems.filter(l=>l.productId&&+l.qty>0).map(l=>({
      productId:+l.productId, qty:+l.qty, unitCost:+l.unitCost,
    }));
    const po = purchaseOrdersService.create({ supplierId:+form.supplierId, notes:form.notes }, items);
    toast.success(`PO-${po.id} created successfully.`,'Purchase Order Created');
    refresh(); setModal(false); setSaving(false);
  }

  async function advanceStatus(order, skipConfirm=false) {
    const next = PO_FLOW[order.status];
    if (!next) return;
    if (next==='received' && !skipConfirm) { setReceiveTarget(order); return; }
    setAdvancing(true);
    await new Promise(r=>setTimeout(r,400));
    purchaseOrdersService.updateStatus(order.id, next);
    const msg = {
      sent: 'PO sent to supplier.',
      received: 'PO received — inventory has been updated.',
    }[next];
    toast.success(msg, `PO-${order.id} Updated`);
    refresh();
    if (detail?.id===order.id) setDetail(prev=>({...prev,status:next}));
    setAdvancing(false);
    setReceiveTarget(null);
  }

  function handleDelete() {
    purchaseOrdersService.delete(deleteTarget.id);
    toast.success(`PO-${deleteTarget.id} deleted.`);
    refresh(); setDeleteTarget(null);
    if (detail?.id===deleteTarget.id) setDetail(null);
  }

  const tabs = [
    { value:'',        label:'All',      count:counts.all },
    { value:'draft',   label:'Draft',    count:counts.draft },
    { value:'sent',    label:'Sent',     count:counts.sent },
    { value:'received',label:'Received', count:counts.received },
  ];

  return (
    <div>
      <PageHeader
        title="Purchasing"
        subtitle={`${counts.all} purchase orders · ${counts.draft+counts.sent} open`}
        actions={<Button onClick={openCreate}><Plus size={14}/>New PO</Button>}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs tabs={tabs} active={statusFilter} onChange={setStatusFilter} />
        <SearchBar value={search} onChange={setSearch} placeholder="Search by PO # or supplier…" className="w-64" />
      </div>

      <Card>
        {filtered.length===0 ? (
          <EmptyState icon={Truck} title="No purchase orders found"
            message="Create purchase orders to restock inventory."
            action={<Button onClick={openCreate}><Plus size={14}/>New PO</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['PO #','Supplier','Date','Items','Total','Status','Actions'].map(h=>(
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(o=>{
                  const itemCount = purchaseOrdersService.items(o.id).length;
                  return (
                    <tr key={o.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                      <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">PO-{o.id}</td>
                      <td className="px-4 py-3 text-sm font-medium text-zinc-200">{suppMap[o.supplierId]?.name||'—'}</td>
                      <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                      <td className="px-4 py-3 text-sm text-zinc-500">{itemCount} item{itemCount!==1?'s':''}</td>
                      <td className="px-4 py-3 text-sm font-semibold text-amber-400">{fmtCurrency(o.total)}</td>
                      <td className="px-4 py-3"><Badge status={o.status}/></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={()=>setDetail(o)}><Eye size={13}/></Button>
                          {PO_FLOW[o.status]&&(
                            <Button size="sm" onClick={()=>advanceStatus(o)} loading={advancing} variant={PO_FLOW[o.status]==='received'?'success':'primary'}>
                              {PO_ACTION[o.status]}{PO_FLOW[o.status]==='received'&&<PackageCheck size={12}/>}
                            </Button>
                          )}
                          {o.status==='draft'&&(
                            <Button variant="danger" size="sm" onClick={()=>setDeleteTarget(o)}><Trash2 size={13}/></Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Detail */}
      {detail&&(
        <Modal open={!!detail} onClose={()=>setDetail(null)} title={`PO-${detail.id}`}
          subtitle={`${suppMap[detail.supplierId]?.name} · ${fmtDate(detail.date)}`}
          maxWidth="max-w-2xl"
          footer={PO_FLOW[detail.status]&&(
            <>
              <Button variant="secondary" onClick={()=>setDetail(null)}>Close</Button>
              <Button variant={PO_FLOW[detail.status]==='received'?'success':'primary'}
                onClick={()=>advanceStatus(detail)} loading={advancing}>
                {PO_ACTION[detail.status]} <ChevronRight size={13}/>
              </Button>
            </>
          )}
        >
          <div className="bg-zinc-900 rounded-lg overflow-hidden mb-4">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Product','SKU','Qty','Unit Cost','Subtotal'].map(h=>(
                    <th key={h} className="px-3 py-2.5 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {purchaseOrdersService.items(detail.id).map(item=>{
                  const p = prodMap[item.productId];
                  return (
                    <tr key={item.id} className="border-b border-zinc-800 last:border-0">
                      <td className="px-3 py-2.5 text-sm text-zinc-300">{p?.name||'—'}</td>
                      <td className="px-3 py-2.5 text-xs font-mono text-zinc-500">{p?.sku}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{item.qty}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{fmtCurrency(item.unitCost)}</td>
                      <td className="px-3 py-2.5 text-sm font-semibold text-amber-400">{fmtCurrency(item.qty*item.unitCost)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex justify-between items-center">
            <div>{detail.notes&&<p className="text-sm text-zinc-500 italic">"{detail.notes}"</p>}</div>
            <div className="text-right">
              <p className="text-xs text-zinc-600 uppercase tracking-wider mb-0.5">PO Total</p>
              <p className="text-xl font-bold text-zinc-100">{fmtCurrency(detail.total)}</p>
            </div>
          </div>
        </Modal>
      )}

      {/* Create */}
      <Modal open={modal} onClose={()=>setModal(false)} title="New Purchase Order"
        subtitle="Order products from a supplier." maxWidth="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={()=>setModal(false)}>Cancel</Button>
            <Button onClick={handleCreate} loading={saving}>Create PO</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Supplier" required value={form.supplierId} onChange={e=>setForm(f=>({...f,supplierId:e.target.value}))} error={errors.supplierId}>
            <option value="">— Select supplier —</option>
            {suppliers.filter(s=>s.status==='active').map(s=>(
              <option key={s.id} value={s.id}>{s.name} (Lead: {s.leadTime} days)</option>
            ))}
          </Select>
          <Textarea label="Notes" value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} placeholder="Notes for supplier…" rows={2} />
          <div className="border-t border-zinc-800 pt-4">
            <LineItems items={lineItems} products={products} onChange={setLineItems} type="purchase" />
            {errors.items&&<p className="text-xs text-red-400 mt-1">{errors.items}</p>}
          </div>
        </div>
      </Modal>

      <Confirm open={!!receiveTarget} onClose={()=>setReceiveTarget(null)}
        onConfirm={()=>advanceStatus(receiveTarget,true)}
        title="Mark PO as Received"
        message={`This will increase inventory stock for all items in PO-${receiveTarget?.id}. Continue?`}
        confirmLabel="Confirm Receipt" variant="success"
      />
      <Confirm open={!!deleteTarget} onClose={()=>setDeleteTarget(null)} onConfirm={handleDelete}
        title="Delete Purchase Order" message={`Delete PO-${deleteTarget?.id}? This cannot be undone.`}
        confirmLabel="Delete PO"
      />
    </div>
  );
}
