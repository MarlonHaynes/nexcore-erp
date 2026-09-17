import { useState, useMemo } from 'react';
import { api, errorMessage, openPdf } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { fmtCurrency, fmtDate, PO_FLOW, PO_ACTION } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Select, Textarea,
  SearchBar, Modal, Confirm, EmptyState, Tabs, PageLoader, LoadError, Spinner,
} from '../components/ui/index.jsx';
import { LineItems } from '../components/ui/LineItems.jsx';
import { Plus, Truck, Eye, Trash2, ChevronRight, PackageCheck, FileText } from 'lucide-react';

function validate(form, items) {
  const e = {};
  if (!form.supplierId) e.supplierId = 'Select a supplier.';
  if (!items.some(i=>i.productId&&+i.qty>0)) e.items = 'Add at least one item.';
  return e;
}

const TRANSITION_ENDPOINT = { draft: 'send', sent: 'receive' };

export default function Purchasing() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/purchase-orders');
  const { data: suppliersData } = useApi('/suppliers');
  const { data: productsData } = useApi('/products');
  const { data: warehousesData } = useApi('/warehouses');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ supplierId:'', warehouseId:'', notes:'' });
  const [lineItems, setLineItems] = useState([{ productId:'', qty:1, unitCost:0 }]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [advancing, setAdvancing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [receiveTarget, setReceiveTarget] = useState(null);

  const orders = useMemo(() => data ?? [], [data]);
  const suppliers = suppliersData ?? [];
  const products = productsData ?? [];

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return orders.filter(o =>
      (!statusFilter || o.status === statusFilter) &&
      (!q || String(o.id).includes(q) || o.supplierName.toLowerCase().includes(q)));
  }, [orders, search, statusFilter]);

  const counts = useMemo(() => ({
    all: orders.length,
    draft: orders.filter(o=>o.status==='draft').length,
    sent: orders.filter(o=>o.status==='sent').length,
    received: orders.filter(o=>o.status==='received').length,
  }), [orders]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  function openCreate() {
    setForm({ supplierId:'', warehouseId:String((warehousesData ?? []).find(w=>w.isDefault)?.id ?? ''), notes:'' });
    setLineItems([{ productId:'', qty:1, unitCost:0 }]);
    setErrors({});
    setModal(true);
  }

  async function openDetail(po) {
    setDetail({ ...po, items: null });
    try {
      const res = await api.get(`/purchase-orders/${po.id}`);
      setDetail(res.data);
    } catch (err) {
      toast.error(errorMessage(err));
      setDetail(null);
    }
  }

  async function handleCreate() {
    const e = validate(form, lineItems);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    const items = lineItems.filter(l=>l.productId&&+l.qty>0).map(l=>({
      productId:+l.productId, qty:+l.qty, unitCost:+l.unitCost,
    }));
    try {
      const res = await api.post('/purchase-orders', {
        supplierId:+form.supplierId, warehouseId: form.warehouseId ? +form.warehouseId : undefined, notes:form.notes, items,
      });
      toast.success(`PO-${res.data.id} created successfully.`,'Purchase Order Created');
      reload(); setModal(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function advanceStatus(order, skipConfirm=false) {
    const next = PO_FLOW[order.status];
    if (!next) return;
    if (next==='received' && !skipConfirm) { setReceiveTarget(order); return; }
    setReceiveTarget(null);
    setAdvancing(order.id);
    try {
      const res = await api.post(`/purchase-orders/${order.id}/${TRANSITION_ENDPOINT[order.status]}`);
      toast.success(
        next === 'sent' ? 'PO sent to supplier.' : 'Goods received — stock increased and payable posted.',
        `PO-${order.id} Updated`,
      );
      reload();
      if (detail?.id===order.id) setDetail(res.data);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAdvancing(null);
    }
  }

  async function handleDelete() {
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.delete(`/purchase-orders/${target.id}`);
      toast.success(`PO-${target.id} deleted.`);
      reload();
      if (detail?.id===target.id) setDetail(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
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
                  {['PO #','Supplier','Date','Receive Into','Items','Total','Status','Actions'].map(h=>(
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(o=>(
                  <tr key={o.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                    <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">PO-{o.id}</td>
                    <td className="px-4 py-3 text-sm font-medium text-zinc-200">{o.supplierName}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                    <td className="px-4 py-3 text-xs font-mono text-zinc-500">{o.warehouseCode}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{o.itemCount} item{o.itemCount!==1?'s':''}</td>
                    <td className="px-4 py-3 text-sm font-semibold text-amber-400">{fmtCurrency(o.total)}</td>
                    <td className="px-4 py-3"><Badge status={o.status}/></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={()=>openDetail(o)}><Eye size={13}/></Button>
                        <Button variant="ghost" size="sm" onClick={()=>openPdf(`/purchase-orders/${o.id}/pdf`)}><FileText size={13}/></Button>
                        {PO_FLOW[o.status]&&(
                          <Button size="sm" onClick={()=>advanceStatus(o)} loading={advancing===o.id} disabled={advancing!==null}
                            variant={PO_FLOW[o.status]==='received'?'success':'primary'}>
                            {PO_ACTION[o.status]}{PO_FLOW[o.status]==='received'&&<PackageCheck size={12}/>}
                          </Button>
                        )}
                        {o.status==='draft'&&isAdmin&&(
                          <Button variant="danger" size="sm" onClick={()=>setDeleteTarget(o)}><Trash2 size={13}/></Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Detail */}
      {detail&&(
        <Modal open={!!detail} onClose={()=>setDetail(null)} title={`PO-${detail.id}`}
          subtitle={`${detail.supplierName} · ${fmtDate(detail.date)} · Receive into ${detail.warehouseCode}`}
          maxWidth="max-w-2xl"
          footer={
            <>
              <Button variant="secondary" onClick={()=>openPdf(`/purchase-orders/${detail.id}/pdf`)}><FileText size={13}/>PDF</Button>
              {PO_FLOW[detail.status]&&(
                <Button variant={PO_FLOW[detail.status]==='received'?'success':'primary'}
                  onClick={()=>advanceStatus(detail)} loading={advancing===detail.id} disabled={advancing!==null}>
                  {PO_ACTION[detail.status]} <ChevronRight size={13}/>
                </Button>
              )}
            </>
          }
        >
          <div className="bg-zinc-900 rounded-lg overflow-hidden mb-4">
            {!detail.items ? (
              <div className="flex justify-center py-8"><Spinner /></div>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800">
                    {['Product','SKU','Qty','Unit Cost','Line Total'].map(h=>(
                      <th key={h} className="px-3 py-2.5 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map(item=>(
                    <tr key={item.id} className="border-b border-zinc-800 last:border-0">
                      <td className="px-3 py-2.5 text-sm text-zinc-300">{item.productName}</td>
                      <td className="px-3 py-2.5 text-xs font-mono text-zinc-500">{item.sku}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{item.qty}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{fmtCurrency(item.unitCost)}</td>
                      <td className="px-3 py-2.5 text-sm font-semibold text-amber-400">{fmtCurrency(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="flex justify-between items-center">
            <div>
              {detail.notes&&<p className="text-sm text-zinc-500 italic">"{detail.notes}"</p>}
              {detail.status==='received' && (
                <p className="text-xs text-zinc-500 mt-1">
                  Paid {fmtCurrency(detail.amountPaid)} · Owing <span className={detail.balance>0?'text-amber-400':'text-emerald-400'}>{fmtCurrency(detail.balance)}</span>
                </p>
              )}
            </div>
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
          <div className="grid grid-cols-2 gap-4">
            <Select label="Supplier" required value={form.supplierId} onChange={e=>setForm(f=>({...f,supplierId:e.target.value}))} error={errors.supplierId}>
              <option value="">— Select supplier —</option>
              {suppliers.filter(s=>s.status==='active').map(s=>(
                <option key={s.id} value={s.id}>{s.name} (Lead: {s.leadTime} days)</option>
              ))}
            </Select>
            <Select label="Receive Into" value={form.warehouseId} onChange={e=>setForm(f=>({...f,warehouseId:e.target.value}))}>
              {(warehousesData ?? []).filter(w=>w.active).map(w=><option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </Select>
          </div>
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
        message={`This adds stock for every item on PO-${receiveTarget?.id} and records ${fmtCurrency(receiveTarget?.total)} owed to the supplier. Continue?`}
        confirmLabel="Confirm Receipt" variant="success"
      />
      <Confirm open={!!deleteTarget} onClose={()=>setDeleteTarget(null)} onConfirm={handleDelete}
        title="Delete Purchase Order" message={`Delete PO-${deleteTarget?.id}? This cannot be undone.`}
        confirmLabel="Delete PO"
      />
    </div>
  );
}
