import { useState, useMemo } from 'react';
import { invoicesService, transactionsService, salesOrdersService, customersService } from '../services/db';
import { fmtCurrency, fmtDate } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Input, Select,
  SearchBar, Modal, Confirm, EmptyState, StatCard, Tabs
} from '../components/ui/index.jsx';
import { Plus, Receipt, CheckCircle, TrendingUp, TrendingDown, AlertTriangle, DollarSign } from 'lucide-react';

const TX_CATS = ['Sales','Inventory','Overhead','Utilities','Payroll','Other'];

function TxModal({ open, onClose, onSave }) {
  const [form, setForm] = useState({ type:'expense', category:'Other', amount:'', description:'', date:'' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const f = k => e => setForm(f=>({...f,[k]:e.target.value}));
  async function handleSave() {
    const e = {};
    if (!form.amount || isNaN(form.amount) || +form.amount <= 0) e.amount = 'Enter a valid amount.';
    if (!form.description.trim()) e.description = 'Description is required.';
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    await new Promise(r=>setTimeout(r,300));
    onSave({ ...form, amount:+form.amount });
    setSaving(false);
    setForm({ type:'expense', category:'Other', amount:'', description:'', date:'' });
    setErrors({});
  }
  return (
    <Modal open={open} onClose={onClose} title="Add Transaction" maxWidth="max-w-md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={handleSave} loading={saving}>Add Transaction</Button></>}
    >
      <div className="grid grid-cols-2 gap-4">
        <Select label="Type" value={form.type} onChange={f('type')}>
          <option value="income">Income</option>
          <option value="expense">Expense</option>
        </Select>
        <Select label="Category" value={form.category} onChange={f('category')}>
          {TX_CATS.map(c=><option key={c} value={c}>{c}</option>)}
        </Select>
        <Input label="Amount (CAD)" required type="number" min="0" step="0.01" value={form.amount} onChange={f('amount')} error={errors.amount} placeholder="0.00" />
        <Input label="Date" type="date" value={form.date} onChange={f('date')} hint="Leave blank for today." />
        <Input label="Description" required value={form.description} onChange={f('description')} error={errors.description} className="col-span-2" />
      </div>
    </Modal>
  );
}

export default function Finance() {
  const toast = useToast();
  // checkOverdue() writes to storage, but it is idempotent, so it is safe even
  // though StrictMode calls initializers twice in development.
  const [invoices, setInvoices] = useState(() => { invoicesService.checkOverdue(); return invoicesService.all(); });
  const [transactions, setTransactions] = useState(() => transactionsService.all());
  const [customers, setCustomers] = useState(() => customersService.all());
  const [orders, setOrders] = useState(() => salesOrdersService.all());
  const [tab, setTab] = useState('invoices');
  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [txType, setTxType] = useState('');
  const [txCat, setTxCat] = useState('');
  const [txModal, setTxModal] = useState(false);
  const [markPaidTarget, setMarkPaidTarget] = useState(null);

  function refresh() {
    invoicesService.checkOverdue();
    setInvoices(invoicesService.all());
    setTransactions(transactionsService.all());
    setCustomers(customersService.all());
    setOrders(salesOrdersService.all());
  }

  const custMap = Object.fromEntries(customers.map(c=>[c.id,c]));
  const orderMap = Object.fromEntries(orders.map(o=>[o.id,o]));

  const filteredInvs = useMemo(() =>
    invoicesService.all({ search:invSearch, status:invStatus||undefined }),
  [invoices, invSearch, invStatus]);

  const filteredTxs = useMemo(() =>
    transactionsService.all({ search:txSearch, type:txType||undefined, category:txCat||undefined }),
  [transactions, txSearch, txType, txCat]);

  const stats = useMemo(() => {
    const income  = transactions.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
    const expense = transactions.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);
    const unpaid  = invoices.filter(i=>i.status==='unpaid').reduce((s,i)=>s+i.amount,0);
    const overdue = invoices.filter(i=>i.status==='overdue').reduce((s,i)=>s+i.amount,0);
    return { income, expense, net:income-expense, unpaid, overdue, overdueCount:invoices.filter(i=>i.status==='overdue').length };
  }, [invoices, transactions]);

  function handleMarkPaid() {
    invoicesService.markPaid(markPaidTarget.id);
    toast.success(`INV-${markPaidTarget.id} marked as paid.`,'Invoice Paid');
    refresh(); setMarkPaidTarget(null);
  }

  function handleAddTx(data) {
    transactionsService.create(data);
    toast.success('Transaction added to ledger.');
    refresh(); setTxModal(false);
  }

  const invTabs = [
    { value:'',       label:'All',    count:invoices.length },
    { value:'unpaid', label:'Unpaid', count:invoices.filter(i=>i.status==='unpaid').length },
    { value:'overdue',label:'Overdue',count:invoices.filter(i=>i.status==='overdue').length },
    { value:'paid',   label:'Paid',   count:invoices.filter(i=>i.status==='paid').length },
  ];

  const txTabs = [
    { value:'',       label:'All',      count:transactions.length },
    { value:'income', label:'Income',   count:transactions.filter(t=>t.type==='income').length },
    { value:'expense',label:'Expenses', count:transactions.filter(t=>t.type==='expense').length },
  ];

  return (
    <div>
      <PageHeader
        title="Finance"
        subtitle="Accounts receivable, invoices, and general ledger"
        actions={tab==='ledger'&&<Button onClick={()=>setTxModal(true)}><Plus size={14}/>Add Transaction</Button>}
      />

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Revenue" value={fmtCurrency(stats.income)} icon={TrendingUp} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Total Expenses" value={fmtCurrency(stats.expense)} icon={TrendingDown} iconColor="text-red-400" iconBg="bg-red-950/60" />
        <StatCard label="Net Profit" value={fmtCurrency(stats.net)}
          icon={stats.net>=0?TrendingUp:TrendingDown}
          iconColor={stats.net>=0?'text-emerald-400':'text-red-400'}
          iconBg={stats.net>=0?'bg-emerald-950/60':'bg-red-950/60'}
        />
        <StatCard
          label="Outstanding AR"
          value={fmtCurrency(stats.unpaid+stats.overdue)}
          sub={stats.overdueCount>0?`${stats.overdueCount} overdue`:'All current'}
          icon={stats.overdueCount>0?AlertTriangle:DollarSign}
          iconColor={stats.overdueCount>0?'text-red-400':'text-amber-400'}
          iconBg={stats.overdueCount>0?'bg-red-950/60':'bg-amber-950/60'}
        />
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit mb-5">
        {[{ value:'invoices',label:'Invoices'},{ value:'ledger',label:'General Ledger'}].map(t=>(
          <button key={t.value} onClick={()=>setTab(t.value)}
            className={`px-5 py-1.5 rounded-md text-sm font-medium transition-all ${tab===t.value?'bg-zinc-800 text-zinc-100':'text-zinc-500 hover:text-zinc-300'}`}
          >{t.label}</button>
        ))}
      </div>

      {tab==='invoices'&&(
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <Tabs tabs={invTabs} active={invStatus} onChange={setInvStatus} />
            <SearchBar value={invSearch} onChange={setInvSearch} placeholder="Search by invoice # or customer…" className="w-64" />
          </div>
          <Card>
            {filteredInvs.length===0 ? (
              <EmptyState icon={Receipt} title="No invoices found" message="Invoices are created automatically when a sales order is invoiced." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-zinc-800">
                      {['Invoice #','Sales Order','Customer','Amount','Issued','Due Date','Status','Action'].map(h=>(
                        <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvs.map(inv=>{
                      const order = orderMap[inv.orderId];
                      const cust = order ? custMap[order.customerId] : null;
                      const isOverdue = inv.status==='overdue';
                      return (
                        <tr key={inv.id} className={`border-b border-zinc-900 last:border-0 transition-colors ${isOverdue?'bg-red-950/10 hover:bg-red-950/20':'hover:bg-zinc-900/40'}`}>
                          <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">INV-{inv.id}</td>
                          <td className="px-4 py-3 text-sm font-mono text-zinc-500">SO-{inv.orderId}</td>
                          <td className="px-4 py-3 text-sm font-medium text-zinc-200">{cust?.name||'—'}</td>
                          <td className="px-4 py-3 text-sm font-semibold text-emerald-400">{fmtCurrency(inv.amount)}</td>
                          <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(inv.issueDate)}</td>
                          <td className={`px-4 py-3 text-sm font-medium ${isOverdue?'text-red-400':inv.status==='unpaid'?'text-amber-400':'text-zinc-500'}`}>
                            {fmtDate(inv.dueDate)}{isOverdue&&' ⚠'}
                          </td>
                          <td className="px-4 py-3"><Badge status={inv.status}/></td>
                          <td className="px-4 py-3">
                            {inv.status!=='paid'&&(
                              <Button size="sm" variant="success" onClick={()=>setMarkPaidTarget(inv)}>
                                <CheckCircle size={12}/>Mark Paid
                              </Button>
                            )}
                            {inv.status==='paid'&&(
                              <span className="text-xs text-zinc-600">Paid {fmtDate(inv.paidDate)}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {tab==='ledger'&&(
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex gap-2 flex-wrap">
              <Tabs tabs={txTabs} active={txType} onChange={setTxType} />
              <Select value={txCat} onChange={e=>setTxCat(e.target.value)} className="!w-auto">
                <option value="">All Categories</option>
                {TX_CATS.map(c=><option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <SearchBar value={txSearch} onChange={setTxSearch} placeholder="Search transactions…" className="w-64" />
          </div>
          <Card>
            {filteredTxs.length===0 ? (
              <EmptyState icon={Receipt} title="No transactions found" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-zinc-800">
                      {['Date','Type','Category','Description','Reference','Amount'].map(h=>(
                        <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTxs.map(tx=>(
                      <tr key={tx.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                        <td className="px-4 py-3 text-sm text-zinc-500 font-mono">{fmtDate(tx.date)}</td>
                        <td className="px-4 py-3"><Badge status={tx.type}/></td>
                        <td className="px-4 py-3 text-sm text-zinc-500">{tx.category}</td>
                        <td className="px-4 py-3 text-sm text-zinc-300">{tx.description}</td>
                        <td className="px-4 py-3 text-xs font-mono text-zinc-600">{tx.ref||'—'}</td>
                        <td className={`px-4 py-3 text-sm font-bold ${tx.type==='income'?'text-emerald-400':'text-red-400'}`}>
                          {tx.type==='income'?'+':'-'}{fmtCurrency(tx.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <TxModal open={txModal} onClose={()=>setTxModal(false)} onSave={handleAddTx} />

      <Confirm open={!!markPaidTarget} onClose={()=>setMarkPaidTarget(null)} onConfirm={handleMarkPaid}
        title="Mark Invoice as Paid"
        message={`Mark INV-${markPaidTarget?.id} (${fmtCurrency(markPaidTarget?.amount)}) as paid?`}
        confirmLabel="Mark Paid" variant="success"
      />
    </div>
  );
}
