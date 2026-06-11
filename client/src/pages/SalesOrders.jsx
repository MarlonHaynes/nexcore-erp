import { useState, useEffect, useMemo } from 'react';
import { salesOrdersService, customersService, productsService } from '../services/db';
import { fmtCurrency, fmtDate, SO_FLOW, SO_ACTION, STATUS_COLORS } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Input, Select, Textarea,
  SearchBar, FilterPill, Modal, Confirm, EmptyState, StatCard, Tabs
} from '../components/ui/index.jsx';
import { LineItems } from '../components/ui/LineItems.jsx';
import { Plus, ShoppingCart, Eye, Trash2, ChevronRight, FileText, CheckCircle, Truck, PackageCheck } from 'lucide-react';

function validate(form, items) {
  const e = {};
  if (!form.customerId) e.customerId = 'Select a customer.';
  if (!items.length || !items.some(i => i.productId && +i.qty > 0)) e.items = 'Add at least one line item.';
  return e;
}

const STATUS_ICONS = { draft: FileText, confirmed: CheckCircle, shipped: Truck, invoiced: PackageCheck };

export default function SalesOrders() {
  const toast = useToast();
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ customerId:'', notes:'' });
  const [lineItems, setLineItems] = useState([{ productId:'', qty:1, unitPrice:0 }]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  function refresh() { setOrders(salesOrdersService.all()); }
  useEffect(() => {
    refresh();
    setCustomers(customersService.all());
    setProducts(productsService.all());
  }, []);

  const custMap = Object.fromEntries(customers.map(c=>[c.id,c]));
  const prodMap = Object.fromEntries(products.map(p=>[p.id,p]));

  const filtered = useMemo(() =>
    salesOrdersService.all({ search, status: statusFilter||undefined }),
  [orders, search, statusFilter]);

  const counts = useMemo(() => ({
    all: orders.length,
    draft: orders.filter(o=>o.status==='draft').length,
    confirmed: orders.filter(o=>o.status==='confirmed').length,
    shipped: orders.filter(o=>o.status==='shipped').length,
    invoiced: orders.filter(o=>o.status==='invoiced').length,
  }), [orders]);

  function openCreate() {
    setForm({ customerId:'', notes:'' });
    setLineItems([{ productId:'', qty:1, unitPrice:0 }]);
    setErrors({});
    setModal(true);
  }

  async function handleCreate() {
    const e = validate(form, lineItems);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    await new Promise(r=>setTimeout(r,350));
    const items = lineItems.filter(l=>l.productId&&+l.qty>0).map(l=>({
      productId:+l.productId, qty:+l.qty, unitPrice:+l.unitPrice,
    }));
    const order = salesOrdersService.create({ customerId:+form.customerId, notes:form.notes }, items);
    toast.success(`SO-${order.id} created successfully.`, 'Order Created');
    refresh();
    setModal(false);
    setSaving(false);
  }

  async function advanceStatus(order) {
    const next = SO_FLOW[order.status];
    if (!next) return;
    setAdvancing(true);
    await new Promise(r=>setTimeout(r,350));
    salesOrdersService.updateStatus(order.id, next);
    const msg = {
      confirmed: 'Order confirmed and ready for fulfillment.',
      shipped: 'Order marked as shipped.',
      invoiced: 'Invoice generated and added to Finance.',
    }[next];
    toast.success(msg, `SO-${order.id} Updated`);
    refresh();
    if (detail?.id === order.id) setDetail(prev=>({...prev, status:next}));
    setAdvancing(false);
  }

  function handleDelete() {
    salesOrdersService.delete(deleteTarget.id);
    toast.success(`SO-${deleteTarget.id} has been deleted.`);
    refresh();
    setDeleteTarget(null);
    if (detail?.id === deleteTarget.id) setDetail(null);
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
                  {['Order #','Customer','Date','Items','Total','Status','Actions'].map(h=>(
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(o=>{
                  const itemCount = salesOrdersService.items(o.id).length;
                  return (
                    <tr key={o.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                      <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">SO-{o.id}</td>
                      <td className="px-4 py-3 text-sm font-medium text-zinc-200">{custMap[o.customerId]?.name||'—'}</td>
                      <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                      <td className="px-4 py-3 text-sm text-zinc-500">{itemCount} item{itemCount!==1?'s':''}</td>
                      <td className="px-4 py-3 text-sm font-semibold text-emerald-400">{fmtCurrency(o.total)}</td>
                      <td className="px-4 py-3"><Badge status={o.status}/></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={()=>setDetail(o)}><Eye size={13}/></Button>
                          {SO_FLOW[o.status] && (
                            <Button size="sm" onClick={()=>advanceStatus(o)} loading={advancing}>
                              {SO_ACTION[o.status]} <ChevronRight size={12}/>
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

      {/* Detail Modal */}
      {detail && (
        <Modal
          open={!!detail}
          onClose={()=>setDetail(null)}
          title={`SO-${detail.id}`}
          subtitle={`${custMap[detail.customerId]?.name} · Created ${fmtDate(detail.date)}`}
          maxWidth="max-w-2xl"
          footer={
            SO_FLOW[detail.status] && (
              <>
                <Button variant="secondary" onClick={()=>setDetail(null)}>Close</Button>
                <Button onClick={()=>advanceStatus(detail)} loading={advancing}>
                  {SO_ACTION[detail.status]} <ChevronRight size={13}/>
                </Button>
              </>
            )
          }
        >
          {/* Status timeline */}
          <div className="flex items-center gap-1 mb-5">
            {['draft','confirmed','shipped','invoiced'].map((s,i,arr)=>{
              const reached = ['draft','confirmed','shipped','invoiced'].indexOf(detail.status) >= i;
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
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Product','SKU','Qty','Unit Price','Subtotal'].map(h=>(
                    <th key={h} className="px-3 py-2.5 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {salesOrdersService.items(detail.id).map(item=>{
                  const p = prodMap[item.productId];
                  return (
                    <tr key={item.id} className="border-b border-zinc-800 last:border-0">
                      <td className="px-3 py-2.5 text-sm text-zinc-300">{p?.name||'—'}</td>
                      <td className="px-3 py-2.5 text-xs font-mono text-zinc-500">{p?.sku}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{item.qty}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-400">{fmtCurrency(item.unitPrice)}</td>
                      <td className="px-3 py-2.5 text-sm font-semibold text-emerald-400">{fmtCurrency(item.qty*item.unitPrice)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-between items-center">
            <div>
              {detail.notes && <p className="text-sm text-zinc-500 italic">"{detail.notes}"</p>}
            </div>
            <div className="text-right">
              <p className="text-xs text-zinc-600 uppercase tracking-wider mb-0.5">Order Total</p>
              <p className="text-xl font-bold text-zinc-100">{fmtCurrency(detail.total)}</p>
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
          <Select label="Customer" required value={form.customerId} onChange={e=>setForm(f=>({...f,customerId:e.target.value}))} error={errors.customerId}>
            <option value="">— Select customer —</option>
            {customers.filter(c=>c.status==='active').map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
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
