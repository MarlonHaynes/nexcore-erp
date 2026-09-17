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
import { Plus, Building2, Eye, Edit2, Trash2 } from 'lucide-react';

const EMPTY = { name:'', contact:'', email:'', phone:'', address:'', paymentTerms:'Net-30', leadTime:'7', status:'active', notes:'' };
function validate(form) {
  const e = {};
  if (!form.name.trim()) e.name = 'Company name is required.';
  if (!form.contact.trim()) e.contact = 'Contact person is required.';
  if (!form.email.trim()) e.email = 'Email is required.';
  else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email.';
  return e;
}

export default function Suppliers() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/suppliers');
  const { data: receivedPos } = useApi('/purchase-orders?status=received');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const suppliers = useMemo(() => data ?? [], [data]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return suppliers.filter(s =>
      (!statusFilter || s.status === statusFilter) &&
      (!q || s.name.toLowerCase().includes(q) || s.contact.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)));
  }, [suppliers, search, statusFilter]);

  const counts = useMemo(() => ({
    all: suppliers.length,
    active: suppliers.filter(s=>s.status==='active').length,
    inactive: suppliers.filter(s=>s.status==='inactive').length,
  }), [suppliers]);

  const totalSpend = useMemo(() => (receivedPos ?? []).reduce((s,o)=>s+o.total,0), [receivedPos]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  function openNew() { setEditing(null); setForm(EMPTY); setErrors({}); setModal(true); }
  function openEdit(s) {
    setEditing(s.id);
    setForm({ name:s.name, contact:s.contact, email:s.email, phone:s.phone||'',
      address:s.address||'', paymentTerms:s.paymentTerms||'Net-30',
      leadTime:String(s.leadTime ?? 7), status:s.status, notes:s.notes||'' });
    setErrors({}); setModal(true);
  }
  async function openDetail(s) {
    try {
      const res = await api.get(`/suppliers/${s.id}`);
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
      if (editing) { await api.put(`/suppliers/${editing}`, form); toast.success(`${form.name} updated.`); }
      else { await api.post('/suppliers', form); toast.success(`${form.name} added as a supplier.`); }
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
      await api.delete(`/suppliers/${target.id}`);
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
        title="Suppliers"
        subtitle={`${counts.active} active suppliers`}
        actions={<Button onClick={openNew}><Plus size={14}/>Add Supplier</Button>}
      />

      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard label="Total Suppliers" value={counts.all} icon={Building2} iconColor="text-indigo-400" iconBg="bg-indigo-950/60" />
        <StatCard label="Active Suppliers" value={counts.active} icon={Building2} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Total Spend" value={fmtCurrency(totalSpend)} sub="Received POs" icon={Building2} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs tabs={tabs} active={statusFilter} onChange={setStatusFilter} />
        <SearchBar value={search} onChange={setSearch} placeholder="Search suppliers…" className="w-64" />
      </div>

      <Card>
        {filtered.length===0 ? (
          <EmptyState icon={Building2} title="No suppliers found"
            action={<Button onClick={openNew}><Plus size={14}/>Add Supplier</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Company','Contact','Email','Payment Terms','Lead Time','Status','POs','Actions'].map(h=>(
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(s=>(
                  <tr key={s.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                    <td className="px-4 py-3 text-sm font-medium text-zinc-200">{s.name}</td>
                    <td className="px-4 py-3 text-sm text-zinc-400">{s.contact}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{s.email}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{s.paymentTerms}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{s.leadTime} days</td>
                    <td className="px-4 py-3"><Badge status={s.status}/></td>
                    <td className="px-4 py-3">
                      <span className="text-xs bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded font-medium text-zinc-400">{s.poCount}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={()=>openDetail(s)}><Eye size={13}/></Button>
                        <Button variant="ghost" size="sm" onClick={()=>openEdit(s)}><Edit2 size={13}/></Button>
                        {isAdmin && <Button variant="danger" size="sm" onClick={()=>setDeleteTarget(s)}><Trash2 size={13}/></Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {detail&&(
        <Modal open={!!detail} onClose={()=>setDetail(null)} title={detail.name}
          subtitle={`Contact: ${detail.contact} · ${detail.email}`} maxWidth="max-w-2xl"
        >
          <div className="grid grid-cols-3 gap-3 mb-5">
            <div className="bg-zinc-900 rounded-lg p-3 text-center">
              <p className="text-xs text-zinc-600 mb-1 uppercase tracking-wider">Total POs</p>
              <p className="text-xl font-bold text-zinc-100">{detail.pos.length}</p>
            </div>
            <div className="bg-zinc-900 rounded-lg p-3 text-center">
              <p className="text-xs text-zinc-600 mb-1 uppercase tracking-wider">Total Spend</p>
              <p className="text-xl font-bold text-amber-400">{fmtCurrency(detail.totalSpend)}</p>
            </div>
            <div className="bg-zinc-900 rounded-lg p-3 text-center">
              <p className="text-xs text-zinc-600 mb-1 uppercase tracking-wider">Lead Time</p>
              <p className="text-xl font-bold text-zinc-100">{detail.leadTime}d</p>
            </div>
          </div>
          {detail.address&&<p className="text-sm text-zinc-500 bg-zinc-900 rounded-lg px-3 py-2 mb-4">{detail.address}</p>}
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">Purchase Order History</p>
          {detail.pos.length===0 ? (
            <p className="text-sm text-zinc-600">No purchase orders yet.</p>
          ) : (
            <div className="bg-zinc-900 rounded-lg overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800">
                    {['PO #','Date','Total','Status'].map(h=>(
                      <th key={h} className="px-3 py-2 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.pos.map(o=>(
                    <tr key={o.id} className="border-b border-zinc-800 last:border-0">
                      <td className="px-3 py-2.5 text-sm font-mono text-indigo-400">PO-{o.id}</td>
                      <td className="px-3 py-2.5 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                      <td className="px-3 py-2.5 text-sm font-semibold text-amber-400">{fmtCurrency(o.total)}</td>
                      <td className="px-3 py-2.5"><Badge status={o.status}/></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      <Modal open={modal} onClose={()=>setModal(false)}
        title={editing?'Edit Supplier':'Add Supplier'} maxWidth="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={()=>setModal(false)}>Cancel</Button>
            <Button onClick={handleSave} loading={saving}>{editing?'Save Changes':'Add Supplier'}</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <Input label="Company Name" required value={form.name} onChange={f('name')} error={errors.name} className="col-span-2" />
          <Input label="Contact Person" required value={form.contact} onChange={f('contact')} error={errors.contact} />
          <Input label="Email" required type="email" value={form.email} onChange={f('email')} error={errors.email} />
          <Input label="Phone" value={form.phone} onChange={f('phone')} />
          <Input label="Lead Time (days)" type="number" min="0" value={form.leadTime} onChange={f('leadTime')} error={errors.leadTime} />
          <Select label="Payment Terms" value={form.paymentTerms} onChange={f('paymentTerms')}>
            {['Net-15','Net-30','Net-45','Net-60','COD','Prepaid'].map(t=><option key={t} value={t}>{t}</option>)}
          </Select>
          <Select label="Status" value={form.status} onChange={f('status')}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
          <Input label="Address" value={form.address} onChange={f('address')} className="col-span-2" />
          <Textarea label="Notes" value={form.notes} onChange={f('notes')} className="col-span-2" rows={2} />
        </div>
      </Modal>

      <Confirm open={!!deleteTarget} onClose={()=>setDeleteTarget(null)} onConfirm={handleDelete}
        title="Delete Supplier" message={`Delete ${deleteTarget?.name}? This cannot be undone.`}
        confirmLabel="Delete Supplier"
      />
    </div>
  );
}
