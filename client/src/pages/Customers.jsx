import { useState, useMemo } from 'react';
import { api, errorMessage, fieldErrors } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { fmtCurrency, fmtDate } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Input, Select, Textarea,
  SearchBar, Modal, Confirm, EmptyState, StatCard, Tabs, PageLoader, LoadError,
} from '../components/ui/index.jsx';
import { Plus, Users, Eye, Edit2, Trash2, TrendingUp } from 'lucide-react';

const EMPTY = { name:'', email:'', phone:'', address:'', industry:'', status:'active', notes:'' };

function validate(form) {
  const e = {};
  if (!form.name.trim()) e.name = 'Company name is required.';
  if (!form.email.trim()) e.email = 'Email is required.';
  else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email.';
  return e;
}

export default function Customers() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/customers');
  const { data: invoices } = useApi('/invoices');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const customers = useMemo(() => data ?? [], [data]);

  // Datasets here are small (hundreds of rows), so filtering happens in the
  // browser for instant results; very large lists would move this server-side.
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return customers.filter(c =>
      (!statusFilter || c.status === statusFilter) &&
      (!q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.phone.includes(q)));
  }, [customers, search, statusFilter]);

  const counts = useMemo(() => ({
    all: customers.length,
    active: customers.filter(c=>c.status==='active').length,
    inactive: customers.filter(c=>c.status==='inactive').length,
  }), [customers]);

  const totalRevenue = useMemo(() => (invoices ?? []).reduce((s,i)=>s+i.subtotal,0), [invoices]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  function openNew() { setEditing(null); setForm(EMPTY); setErrors({}); setModal(true); }
  function openEdit(c) {
    setEditing(c.id);
    setForm({ name:c.name, email:c.email, phone:c.phone||'', address:c.address||'',
      industry:c.industry||'', status:c.status, notes:c.notes||'' });
    setErrors({});
    setModal(true);
  }
  async function openDetail(c) {
    try {
      const res = await api.get(`/customers/${c.id}`);
      setDetail(res.data);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleSave() {
    const e = validate(form);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/customers/${editing}`, form);
        toast.success(`${form.name} updated.`);
      } else {
        await api.post('/customers', form);
        toast.success(`${form.name} added as a customer.`);
      }
      reload(); setModal(false);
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
      await api.delete(`/customers/${target.id}`);
      toast.success(`${target.name} removed.`);
      reload();
      if (detail?.id===target.id) setDetail(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const f = k => e => setForm(f=>({...f,[k]:e.target.value}));
  const tabs = [
    { value:'',       label:'All',      count:counts.all },
    { value:'active', label:'Active',   count:counts.active },
    { value:'inactive',label:'Inactive',count:counts.inactive },
  ];

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${counts.active} active · ${counts.inactive} inactive`}
        actions={<Button onClick={openNew}><Plus size={14}/>Add Customer</Button>}
      />

      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard label="Total Customers" value={counts.all} icon={Users} iconColor="text-indigo-400" iconBg="bg-indigo-950/60" />
        <StatCard label="Active Accounts" value={counts.active} icon={Users} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Total Revenue" value={fmtCurrency(totalRevenue)} sub="Invoiced, before tax" icon={TrendingUp} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs tabs={tabs} active={statusFilter} onChange={setStatusFilter} />
        <SearchBar value={search} onChange={setSearch} placeholder="Search customers…" className="w-64" />
      </div>

      <Card>
        {filtered.length===0 ? (
          <EmptyState icon={Users} title="No customers found"
            action={<Button onClick={openNew}><Plus size={14}/>Add Customer</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Company','Email','Phone','Industry','Status','Orders','Actions'].map(h=>(
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(c=>(
                  <tr key={c.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                    <td className="px-4 py-3">
                      <p className="text-sm font-medium text-zinc-200">{c.name}</p>
                      <p className="text-xs text-zinc-600 mt-0.5">Since {fmtDate(c.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3 text-sm text-zinc-400">{c.email}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500 font-mono">{c.phone||'—'}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{c.industry||'—'}</td>
                    <td className="px-4 py-3"><Badge status={c.status}/></td>
                    <td className="px-4 py-3">
                      <span className="text-xs bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded font-medium text-zinc-400">{c.orderCount}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={()=>openDetail(c)}><Eye size={13}/></Button>
                        <Button variant="ghost" size="sm" onClick={()=>openEdit(c)}><Edit2 size={13}/></Button>
                        {isAdmin && <Button variant="danger" size="sm" onClick={()=>setDeleteTarget(c)}><Trash2 size={13}/></Button>}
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
        <Modal open={!!detail} onClose={()=>setDetail(null)}
          title={detail.name} subtitle={`${detail.email} · ${detail.phone||'No phone'}`}
          maxWidth="max-w-2xl"
        >
          <div className="grid grid-cols-3 gap-3 mb-5">
            <div className="bg-zinc-900 rounded-lg p-3 text-center">
              <p className="text-xs text-zinc-600 mb-1 uppercase tracking-wider">Total Orders</p>
              <p className="text-xl font-bold text-zinc-100">{detail.stats.totalOrders}</p>
            </div>
            <div className="bg-zinc-900 rounded-lg p-3 text-center">
              <p className="text-xs text-zinc-600 mb-1 uppercase tracking-wider">Lifetime Value</p>
              <p className="text-xl font-bold text-emerald-400">{fmtCurrency(detail.stats.revenue)}</p>
            </div>
            <div className="bg-zinc-900 rounded-lg p-3 text-center">
              <p className="text-xs text-zinc-600 mb-1 uppercase tracking-wider">Outstanding</p>
              <p className="text-xl font-bold text-amber-400">{fmtCurrency(detail.stats.unpaidBalance)}</p>
            </div>
          </div>
          {detail.address&&<p className="text-sm text-zinc-500 bg-zinc-900 rounded-lg px-3 py-2 mb-4">{detail.address}</p>}
          {detail.notes&&<p className="text-sm text-zinc-600 italic mb-4">"{detail.notes}"</p>}
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">Order History</p>
          {detail.orders.length===0 ? (
            <p className="text-sm text-zinc-600">No orders yet.</p>
          ) : (
            <div className="bg-zinc-900 rounded-lg overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800">
                    {['Order #','Date','Subtotal','Status'].map(h=>(
                      <th key={h} className="px-3 py-2 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.orders.map(o=>(
                    <tr key={o.id} className="border-b border-zinc-800 last:border-0">
                      <td className="px-3 py-2.5 text-sm font-mono text-indigo-400">SO-{o.id}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                      <td className="px-3 py-2.5 text-sm font-semibold text-emerald-400">{fmtCurrency(o.subtotal)}</td>
                      <td className="px-3 py-2.5"><Badge status={o.status}/></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {/* Form */}
      <Modal open={modal} onClose={()=>setModal(false)}
        title={editing?'Edit Customer':'Add Customer'}
        maxWidth="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={()=>setModal(false)}>Cancel</Button>
            <Button onClick={handleSave} loading={saving}>{editing?'Save Changes':'Add Customer'}</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <Input label="Company Name" required value={form.name} onChange={f('name')} error={errors.name} className="col-span-2" />
          <Input label="Email" required type="email" value={form.email} onChange={f('email')} error={errors.email} />
          <Input label="Phone" value={form.phone} onChange={f('phone')} />
          <Input label="Industry" value={form.industry} onChange={f('industry')} placeholder="e.g. Retail, Manufacturing" />
          <Select label="Status" value={form.status} onChange={f('status')}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
          <Input label="Address" value={form.address} onChange={f('address')} className="col-span-2" />
          <Textarea label="Notes" value={form.notes} onChange={f('notes')} className="col-span-2" placeholder="Internal notes…" rows={2} />
        </div>
      </Modal>

      <Confirm open={!!deleteTarget} onClose={()=>setDeleteTarget(null)} onConfirm={handleDelete}
        title="Delete Customer" message={`Delete ${deleteTarget?.name}? This cannot be undone.`}
        confirmLabel="Delete Customer"
      />
    </div>
  );
}
