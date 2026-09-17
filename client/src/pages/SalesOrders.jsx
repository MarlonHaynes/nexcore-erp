import { useState, useMemo } from 'react';
import { api, errorMessage, openPdf } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { fmtCurrency, fmtDate, SO_FLOW, SO_ACTION, STATUS_COLORS } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Select, Textarea,
  SearchBar, Modal, Confirm, EmptyState, Tabs, PageLoader, LoadError, Spinner,
} from '../components/ui/index.jsx';
import { LineItems } from '../components/ui/LineItems.jsx';
import { Plus, ShoppingCart, Eye, Trash2, ChevronRight, FileText, CheckCircle, Truck, PackageCheck, Printer } from 'lucide-react';

function validate(form, items) {
  const e = {};
  if (!form.customerId) e.customerId = 'Select a customer.';
  if (!items.length || !items.some(i => i.productId && +i.qty > 0)) e.items = 'Add at least one line item.';
  return e;
}

const STATUS_ICONS = { draft: FileText, confirmed: CheckCircle, shipped: Truck, invoiced: PackageCheck };
// Each transition is a dedicated endpoint on the server (POST /sales-orders/:id/<action>).
const TRANSITION_ENDPOINT = { draft: 'confirm', confirmed: 'ship', shipped: 'invoice' };
const TRANSITION_MESSAGE = {
  confirmed: 'Order confirmed and ready for fulfillment.',
  shipped: 'Order shipped — stock reduced and cost of goods posted.',
  invoiced: 'Invoice generated and posted to Accounts Receivable.',
};

export default function SalesOrders() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/sales-orders');
  const { data: customersData } = useApi('/customers');
  const { data: productsData } = useApi('/products');
  const { data: warehousesData } = useApi('/warehouses');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ customerId:'', warehouseId:'', notes:'' });
  const [lineItems, setLineItems] = useState([{ productId:'', qty:1, unitPrice:0 }]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [advancing, setAdvancing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const orders = useMemo(() => data ?? [], [data]);
  const customers = customersData ?? [];
  const products = productsData ?? [];

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return orders.filter(o =>
      (!statusFilter || o.status === statusFilter) &&
      (!q || String(o.id).includes(q) || o.customerName.toLowerCase().includes(q)));
  }, [orders, search, statusFilter]);

  const counts = useMemo(() => ({
    all: orders.length,
    draft: orders.filter(o=>o.status==='draft').length,
    confirmed: orders.filter(o=>o.status==='confirmed').length,
    shipped: orders.filter(o=>o.status==='shipped').length,
    invoiced: orders.filter(o=>o.status==='invoiced').length,
  }), [orders]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  function openCreate() {
    setForm({ customerId:'', warehouseId:String((warehousesData ?? []).find(w=>w.isDefault)?.id ?? ''), notes:'' });
    setLineItems([{ productId:'', qty:1, unitPrice:0 }]);
    setErrors({});
    setModal(true);
  }

  async function openDetail(order) {
    setDetail({ ...order, items: null });
    try {
      const res = await api.get(`/sales-orders/${order.id}`);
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
      productId:+l.productId, qty:+l.qty, unitPrice:+l.unitPrice,
    }));
    try {
      const res = await api.post('/sales-orders', {
        customerId:+form.customerId, warehouseId: form.warehouseId ? +form.warehouseId : undefined, notes:form.notes, items,
      });
      toast.success(`SO-${res.data.id} created successfully.`, 'Order Created');
      reload();
      setModal(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function advanceStatus(order) {
    const next = SO_FLOW[order.status];
    if (!next) return;
    setAdvancing(order.id);
    try {
      const res = await api.post(`/sales-orders/${order.id}/${TRANSITION_ENDPOINT[order.status]}`);
      toast.success(TRANSITION_MESSAGE[next], `SO-${order.id} Updated`);
      reload();
      if (detail?.id === order.id) setDetail(res.data);
    } catch (err) {
      // e.g. 409 "insufficient stock" — list the short SKUs from the server's details.
      const shortages = err.response?.data?.details;
      const extra = Array.isArray(shortages)
        ? ' ' + shortages.map(s => `${s.sku}: need ${s.required}, have ${s.onHand}`).join('; ')
        : '';
      toast.error(errorMessage(err) + extra);
    } finally {
      setAdvancing(null);
    }
  }

  async function handleDelete() {
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.delete(`/sales-orders/${target.id}`);
      toast.success(`SO-${target.id} has been deleted.`);
      reload();
      if (detail?.id === target.id) setDetail(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const tabItems = [
    { value:'',         label:'All',       count:counts.all },
    { value:'draft',    label:'Draft',     count:counts.draft },
    { value:'confirmed',label:'Confirmed', count:counts.confirmed },
    { value:'shipped',  label:'Shipped',   count:counts.shipped },
    { value:'invoiced', label:'Invoiced',  count:counts.invoiced },
  ];

  return (
    <div>
      <PageHeader
        title="Sales Orders"
        subtitle={`${counts.all} total · ${counts.all - counts.invoiced} active`}
        actions={<Button onClick={openCreate}><Plus size={14}/>New Order</Button>}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs tabs={tabItems} active={statusFilter} onChange={setStatusFilter} />
        <SearchBar value={search} onChange={setSearch} placeholder="Search by order # or customer…" className="w-64" />
      </div>

      {/* Table */}
      <Card>
        {filtered.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="No orders found" message="Create your first sales order to get started."
            action={<Button onClick={openCreate}><Plus size={14}/>New Order</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Order #','Customer','Date','Ship From','Items','Subtotal','Status','Actions'].map(h=>(
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(o=>(
                  <tr key={o.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                    <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">SO-{o.id}</td>
                    <td className="px-4 py-3">
                      <p className="text-sm font-medium text-zinc-200">{o.customerName}</p>
                      {o.quoteId && <p className="text-xs font-mono text-zinc-600">from Q-{o.quoteId} v{o.quoteVersion}</p>}
                    </td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                    <td className="px-4 py-3 text-xs font-mono text-zinc-500">{o.warehouseCode}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{o.itemCount} item{o.itemCount!==1?'s':''}</td>
                    <td className="px-4 py-3 text-sm font-semibold text-emerald-400">{fmtCurrency(o.subtotal)}</td>
                    <td className="px-4 py-3"><Badge status={o.status}/></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={()=>openDetail(o)}><Eye size={13}/></Button>
                        {SO_FLOW[o.status] && (
                          <Button size="sm" onClick={()=>advanceStatus(o)} loading={advancing===o.id} disabled={advancing!==null}>
                            {SO_ACTION[o.status]} <ChevronRight size={12}/>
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

      {/* Detail Modal */}
      {detail && (
        <Modal
          open={!!detail}
          onClose={()=>setDetail(null)}
          title={`SO-${detail.id}`}
          subtitle={`${detail.customerName} · Created ${fmtDate(detail.date)} · Ships from ${detail.warehouseCode}${detail.quoteId ? ` · From quote Q-${detail.quoteId} v${detail.quoteVersion}` : ''}`}
          maxWidth="max-w-2xl"
          footer={
            <>
              {detail.status !== 'draft' && (
                <Button variant="secondary" onClick={()=>openPdf(`/sales-orders/${detail.id}/packing-slip.pdf`)}>
                  <Printer size={13}/>Packing Slip
                </Button>
              )}
              {detail.invoiceId && (
                <Button variant="secondary" onClick={()=>openPdf(`/invoices/${detail.invoiceId}/pdf`)}>
                  <FileText size={13}/>Invoice INV-{detail.invoiceId}
                </Button>
              )}
              {SO_FLOW[detail.status] && (
                <Button onClick={()=>advanceStatus(detail)} loading={advancing===detail.id} disabled={advancing!==null}>
                  {SO_ACTION[detail.status]} <ChevronRight size={13}/>
                </Button>
              )}
            </>
          }
        >
          {/* Status timeline */}
          <div className="flex items-center gap-1 mb-5">
            {['draft','confirmed','shipped','invoiced'].map((s,i,arr)=>{
              const reached = arr.indexOf(detail.status) >= i;
              const Icon = STATUS_ICONS[s];
              return (
                <div key={s} className="flex items-center gap-1 flex-1">
                  <div className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium flex-1 justify-center
                    ${reached ? `${STATUS_COLORS[s].bg} ${STATUS_COLORS[s].text}` : 'bg-zinc-900 text-zinc-600'}`}>
                    <Icon size={11}/>{s}
                  </div>
                  {i < arr.length-1 && <ChevronRight size={12} className="text-zinc-700 shrink-0"/>}
                </div>
              );
            })}
          </div>

          {/* Line items */}
          <div className="bg-zinc-900 rounded-lg overflow-hidden mb-4">
            {!detail.items ? (
              <div className="flex justify-center py-8"><Spinner /></div>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800">
                    {['Product','SKU','Qty','Unit Price','Line Total'].map(h=>(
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
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{fmtCurrency(item.unitPrice)}</td>
                      <td className="px-3 py-2.5 text-sm font-semibold text-emerald-400">{fmtCurrency(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex justify-between items-center">
            <div>
              {detail.notes && <p className="text-sm text-zinc-500 italic">"{detail.notes}"</p>}
            </div>
            <div className="text-right">
              <p className="text-xs text-zinc-600 uppercase tracking-wider mb-0.5">Subtotal (before tax)</p>
              <p className="text-xl font-bold text-zinc-100">{fmtCurrency(detail.subtotal)}</p>
            </div>
          </div>
        </Modal>
      )}

      {/* Create Modal */}
      <Modal
        open={modal}
        onClose={()=>setModal(false)}
        title="New Sales Order"
        subtitle="Create a new order for a customer."
        maxWidth="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={()=>setModal(false)}>Cancel</Button>
            <Button onClick={handleCreate} loading={saving}>Create Order</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Select label="Customer" required value={form.customerId} onChange={e=>setForm(f=>({...f,customerId:e.target.value}))} error={errors.customerId}>
              <option value="">— Select customer —</option>
              {customers.filter(c=>c.status==='active').map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select label="Ship From" value={form.warehouseId} onChange={e=>setForm(f=>({...f,warehouseId:e.target.value}))}>
              {(warehousesData ?? []).filter(w=>w.active).map(w=><option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </Select>
          </div>
          <Textarea label="Notes" value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} placeholder="Order notes, special instructions…" rows={2} />
          <div className="border-t border-zinc-800 pt-4">
            <LineItems items={lineItems} products={products} onChange={setLineItems} type="sale" />
            {errors.items && <p className="text-xs text-red-400 mt-1">{errors.items}</p>}
          </div>
        </div>
      </Modal>

      <Confirm
        open={!!deleteTarget}
        onClose={()=>setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Sales Order"
        message={`Delete SO-${deleteTarget?.id}? This cannot be undone.`}
        confirmLabel="Delete Order"
      />
    </div>
  );
}
