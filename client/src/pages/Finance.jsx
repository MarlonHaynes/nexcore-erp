import { useState, useMemo, Fragment } from 'react';
import { api, errorMessage, fieldErrors, openPdf } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { fmtCurrency, fmtDate, todayISO } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, Badge, Button, Input, Select,
  SearchBar, Modal, Confirm, EmptyState, StatCard, Tabs, PageLoader, LoadError,
} from '../components/ui/index.jsx';
import {
  Plus, Receipt, TrendingUp, TrendingDown, AlertTriangle, DollarSign,
  FileText, CreditCard, ChevronRight, ChevronDown, Undo2, Truck,
} from 'lucide-react';

const METHODS = [['bank_transfer','Bank transfer'],['cheque','Cheque'],['credit_card','Credit card'],['cash','Cash']];

const SOURCE_LABELS = {
  manual: 'Manual', reversal: 'Reversal', opening_balance: 'Opening', inventory_adjustment: 'Stock adj.',
  purchase_receipt: 'PO receipt', sales_shipment: 'Shipment', sales_invoice: 'Invoice',
  customer_payment: 'Receipt', supplier_payment: 'Payment',
};

// ── Record a payment (customer invoice or supplier PO) ──────────────────────
function PaymentModal({ target, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    amount: target.balance.toFixed(2), date: todayISO(), method: 'bank_transfer', reference: '',
  }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const f = k => e => setForm(s => ({ ...s, [k]: e.target.value }));

  async function handleSave() {
    if (!(+form.amount > 0)) { setErrors({ amount: 'Enter an amount greater than 0.' }); return; }
    setSaving(true);
    try {
      await api.post(target.endpoint, { ...form, amount: +form.amount });
      toast.success(`${fmtCurrency(+form.amount)} recorded against ${target.label}.`, 'Payment Recorded');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={target.title} subtitle={`${target.label} · ${target.party} · Balance ${fmtCurrency(target.balance)}`}
      maxWidth="max-w-md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={handleSave} loading={saving}>Record Payment</Button></>}
    >
      <div className="grid grid-cols-2 gap-4">
        <Input label="Amount (CAD)" required type="number" min="0.01" step="0.01" value={form.amount} onChange={f('amount')} error={errors.amount} />
        <Input label="Payment Date" required type="date" max={todayISO()} value={form.date} onChange={f('date')} error={errors.date} />
        <Select label="Method" value={form.method} onChange={f('method')}>
          {METHODS.map(([v,l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Input label="Reference" value={form.reference} onChange={f('reference')} placeholder="Cheque #, EFT id…" />
        <p className="col-span-2 text-xs text-zinc-600">{target.posting}</p>
      </div>
    </Modal>
  );
}

// ── Record an operating expense (manual journal entry) ───────────────────────
function ExpenseModal({ accounts, onClose, onSaved }) {
  const toast = useToast();
  const expenseAccounts = accounts.filter(a => a.type === 'expense' && !a.isSystem);
  const cash = accounts.find(a => a.code === '1000');
  const payable = accounts.find(a => a.code === '2000');
  const [form, setForm] = useState({ accountId: String(expenseAccounts[0]?.id ?? ''), amount: '', date: todayISO(), memo: '', paidFrom: 'cash' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const f = k => e => setForm(s => ({ ...s, [k]: e.target.value }));

  async function handleSave() {
    const e = {};
    if (!(+form.amount > 0)) e.amount = 'Enter an amount greater than 0.';
    if (!form.memo.trim()) e.memo = 'Describe the expense.';
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    const credit = form.paidFrom === 'cash' ? cash : payable;
    try {
      // A balanced two-line entry: Dr expense / Cr cash (or accounts payable).
      await api.post('/journal-entries', {
        date: form.date,
        memo: form.memo,
        lines: [
          { accountId: +form.accountId, debit: +form.amount },
          { accountId: credit.id, credit: +form.amount },
        ],
      });
      toast.success('Expense posted to the general ledger.');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Record Expense" subtitle="Posts a balanced journal entry." maxWidth="max-w-md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={handleSave} loading={saving}>Post Expense</Button></>}
    >
      <div className="grid grid-cols-2 gap-4">
        <Select label="Expense Account" value={form.accountId} onChange={f('accountId')} className="col-span-2">
          {expenseAccounts.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
        </Select>
        <Input label="Amount (CAD)" required type="number" min="0.01" step="0.01" value={form.amount} onChange={f('amount')} error={errors.amount} placeholder="0.00" />
        <Input label="Date" required type="date" value={form.date} onChange={f('date')} error={errors.date} />
        <Select label="Paid From" value={form.paidFrom} onChange={f('paidFrom')} className="col-span-2">
          <option value="cash">1000 · Cash (paid now)</option>
          <option value="payable">2000 · Accounts Payable (pay later)</option>
        </Select>
        <Input label="Memo" required value={form.memo} onChange={f('memo')} error={errors.memo} className="col-span-2" placeholder="e.g. Office lease — October" />
      </div>
    </Modal>
  );
}

export default function Finance() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const invoicesQ = useApi('/invoices');
  const payablesQ = useApi('/purchase-orders?status=received');
  const journalQ = useApi('/journal-entries');
  const accountsQ = useApi('/accounts');
  const dashQ = useApi('/reports/dashboard');

  const [tab, setTab] = useState('invoices');
  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState('');
  const [apFilter, setApFilter] = useState('open');
  const [jeSearch, setJeSearch] = useState('');
  const [jeSource, setJeSource] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());
  const [paymentTarget, setPaymentTarget] = useState(null);
  const [expenseModal, setExpenseModal] = useState(false);
  const [reverseTarget, setReverseTarget] = useState(null);

  const invoices = useMemo(() => invoicesQ.data ?? [], [invoicesQ.data]);
  const payables = useMemo(() => payablesQ.data ?? [], [payablesQ.data]);
  const entries = useMemo(() => journalQ.data ?? [], [journalQ.data]);

  const filteredInvs = useMemo(() => {
    const q = invSearch.toLowerCase();
    return invoices.filter(i =>
      (!invStatus || (invStatus === 'open' ? i.balance > 0 : i.status === invStatus)) &&
      (!q || String(i.id).includes(q) || i.customerName.toLowerCase().includes(q)));
  }, [invoices, invSearch, invStatus]);

  const filteredPayables = useMemo(() => payables.filter(p => apFilter === 'all' || p.balance > 0), [payables, apFilter]);

  const filteredEntries = useMemo(() => {
    const q = jeSearch.toLowerCase();
    return entries.filter(e =>
      (!jeSource || e.sourceType === jeSource) &&
      (!q || e.memo.toLowerCase().includes(q) || `je-${e.id}`.includes(q)));
  }, [entries, jeSearch, jeSource]);

  const invCounts = useMemo(() => ({
    all: invoices.length,
    open: invoices.filter(i => i.balance > 0).length,
    overdue: invoices.filter(i => i.status === 'overdue').length,
    paid: invoices.filter(i => i.status === 'paid').length,
  }), [invoices]);

  const apOwing = useMemo(() => payables.reduce((s, p) => s + p.balance, 0), [payables]);

  const firstError = invoicesQ.error || journalQ.error || dashQ.error;
  if (firstError && !invoicesQ.data) return <LoadError error={firstError} onRetry={() => { invoicesQ.reload(); journalQ.reload(); dashQ.reload(); }} />;
  if (invoicesQ.loading || dashQ.loading) return <PageLoader />;

  const kpi = dashQ.data;

  function refreshAll() {
    invoicesQ.reload(); payablesQ.reload(); journalQ.reload(); accountsQ.reload(); dashQ.reload();
  }

  function toggle(id) {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function handleReverse() {
    const target = reverseTarget;
    setReverseTarget(null);
    try {
      const res = await api.post(`/journal-entries/${target.id}/reverse`);
      toast.success(`JE-${target.id} reversed by JE-${res.data.id}.`);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader
        title="Finance"
        subtitle="Receivables, payables, and the double-entry general ledger"
        actions={tab==='ledger' && isAdmin && accountsQ.data && <Button onClick={()=>setExpenseModal(true)}><Plus size={14}/>Record Expense</Button>}
      />

      {/* Stats — all computed from the general ledger / invoice balances on the server */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Revenue" value={fmtCurrency(kpi.totalRevenue)} sub="All time, from the GL" icon={TrendingUp} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Net Profit" value={fmtCurrency(kpi.netProfit)} sub={`Expenses ${fmtCurrency(kpi.totalExpenses)}`}
          icon={kpi.netProfit>=0?TrendingUp:TrendingDown}
          iconColor={kpi.netProfit>=0?'text-emerald-400':'text-red-400'}
          iconBg={kpi.netProfit>=0?'bg-emerald-950/60':'bg-red-950/60'}
        />
        <StatCard
          label="Accounts Receivable"
          value={fmtCurrency(kpi.unpaidAr)}
          sub={kpi.overdueCount>0?`${kpi.overdueCount} overdue`:'All current'}
          icon={kpi.overdueCount>0?AlertTriangle:DollarSign}
          iconColor={kpi.overdueCount>0?'text-red-400':'text-amber-400'}
          iconBg={kpi.overdueCount>0?'bg-red-950/60':'bg-amber-950/60'}
        />
        <StatCard label="Accounts Payable" value={fmtCurrency(apOwing)} sub="Owed to suppliers" icon={Truck} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit mb-5">
        {[{ value:'invoices',label:'Invoices'},{ value:'payables',label:'Payables'},{ value:'ledger',label:'General Ledger'}].map(t=>(
          <button key={t.value} onClick={()=>setTab(t.value)}
            className={`px-5 py-1.5 rounded-md text-sm font-medium transition-all ${tab===t.value?'bg-zinc-800 text-zinc-100':'text-zinc-500 hover:text-zinc-300'}`}
          >{t.label}</button>
        ))}
      </div>

      {tab==='invoices'&&(
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <Tabs tabs={[
              { value:'', label:'All', count:invCounts.all },
              { value:'open', label:'Open', count:invCounts.open },
              { value:'overdue', label:'Overdue', count:invCounts.overdue },
              { value:'paid', label:'Paid', count:invCounts.paid },
            ]} active={invStatus} onChange={setInvStatus} />
            <SearchBar value={invSearch} onChange={setInvSearch} placeholder="Search by invoice # or customer…" className="w-64" />
          </div>
          <Card>
            {filteredInvs.length===0 ? (
              <EmptyState icon={Receipt} title="No invoices found" message="Invoices are created when a shipped sales order is invoiced." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-zinc-800">
                      {['Invoice #','Customer','Issued','Due','Total','Paid','Balance','Status','Actions'].map(h=>(
                        <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvs.map(inv=>{
                      const isOverdue = inv.status==='overdue';
                      return (
                        <tr key={inv.id} className={`border-b border-zinc-900 last:border-0 transition-colors ${isOverdue?'bg-red-950/10 hover:bg-red-950/20':'hover:bg-zinc-900/40'}`}>
                          <td className="px-4 py-3">
                            <p className="text-sm font-mono text-indigo-400 font-medium">INV-{inv.id}</p>
                            <p className="text-xs font-mono text-zinc-600">SO-{inv.orderId}</p>
                          </td>
                          <td className="px-4 py-3 text-sm font-medium text-zinc-200">{inv.customerName}</td>
                          <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(inv.issueDate)}</td>
                          <td className={`px-4 py-3 text-sm font-medium ${isOverdue?'text-red-400':'text-zinc-500'}`}>{fmtDate(inv.dueDate)}</td>
                          <td className="px-4 py-3 text-sm text-zinc-300">{fmtCurrency(inv.total)}</td>
                          <td className="px-4 py-3 text-sm text-zinc-500">{fmtCurrency(inv.amountPaid)}</td>
                          <td className={`px-4 py-3 text-sm font-semibold ${inv.balance>0?'text-amber-400':'text-emerald-400'}`}>{fmtCurrency(inv.balance)}</td>
                          <td className="px-4 py-3"><Badge status={inv.status}/></td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1">
                              <Button variant="ghost" size="sm" onClick={()=>openPdf(`/invoices/${inv.id}/pdf`)}><FileText size={13}/></Button>
                              {inv.balance>0&&(
                                <Button size="sm" variant="success" onClick={()=>setPaymentTarget({
                                  title: 'Record Customer Payment', label: `INV-${inv.id}`, party: inv.customerName,
                                  balance: inv.balance, endpoint: `/invoices/${inv.id}/payments`,
                                  posting: 'Posts Dr 1000 Cash / Cr 1200 Accounts Receivable.',
                                })}>
                                  <CreditCard size={12}/>Payment
                                </Button>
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
        </>
      )}

      {tab==='payables'&&(
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <Tabs tabs={[
              { value:'open', label:'Owing', count:payables.filter(p=>p.balance>0).length },
              { value:'all', label:'All received', count:payables.length },
            ]} active={apFilter} onChange={setApFilter} />
            {!isAdmin && <p className="text-xs text-zinc-600">Only admins can pay suppliers.</p>}
          </div>
          <Card>
            {filteredPayables.length===0 ? (
              <EmptyState icon={Truck} title="Nothing owed" message="Payables are created when a purchase order is received." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-zinc-800">
                      {['PO #','Supplier','Received','Total','Paid','Balance','Actions'].map(h=>(
                        <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayables.map(po=>(
                      <tr key={po.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                        <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">PO-{po.id}</td>
                        <td className="px-4 py-3 text-sm font-medium text-zinc-200">{po.supplierName}</td>
                        <td className="px-4 py-3 text-sm text-zinc-500">{fmtDate(po.receivedOn)}</td>
                        <td className="px-4 py-3 text-sm text-zinc-300">{fmtCurrency(po.total)}</td>
                        <td className="px-4 py-3 text-sm text-zinc-500">{fmtCurrency(po.amountPaid)}</td>
                        <td className={`px-4 py-3 text-sm font-semibold ${po.balance>0?'text-amber-400':'text-emerald-400'}`}>{fmtCurrency(po.balance)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" onClick={()=>openPdf(`/purchase-orders/${po.id}/pdf`)}><FileText size={13}/></Button>
                            {po.balance>0&&isAdmin&&(
                              <Button size="sm" variant="success" onClick={()=>setPaymentTarget({
                                title: 'Pay Supplier', label: `PO-${po.id}`, party: po.supplierName,
                                balance: po.balance, endpoint: `/purchase-orders/${po.id}/payments`,
                                posting: 'Posts Dr 2000 Accounts Payable / Cr 1000 Cash.',
                              })}>
                                <CreditCard size={12}/>Pay
                              </Button>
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
        </>
      )}

      {tab==='ledger'&&(
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <Select value={jeSource} onChange={e=>setJeSource(e.target.value)} className="!w-auto">
              <option value="">All sources</option>
              {Object.entries(SOURCE_LABELS).map(([v,l])=><option key={v} value={v}>{l}</option>)}
            </Select>
            <SearchBar value={jeSearch} onChange={setJeSearch} placeholder="Search memo or JE-…" className="w-64" />
          </div>
          <Card>
            {journalQ.loading ? <PageLoader /> : filteredEntries.length===0 ? (
              <EmptyState icon={Receipt} title="No journal entries found" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-zinc-800">
                      {['','Entry','Date','Source','Memo','Amount',''].map((h,i)=>(
                        <th key={i} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.map(e=>{
                      const open = expanded.has(e.id);
                      return (
                        <Fragment key={e.id}>
                          <tr className="border-b border-zinc-900 hover:bg-zinc-900/40 transition-colors cursor-pointer" onClick={()=>toggle(e.id)}>
                            <td className="pl-4 py-3 text-zinc-600 w-6">{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</td>
                            <td className="px-4 py-3 text-sm font-mono text-indigo-400">JE-{e.id}</td>
                            <td className="px-4 py-3 text-sm text-zinc-500 font-mono">{fmtDate(e.entryDate)}</td>
                            <td className="px-4 py-3"><span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded">{SOURCE_LABELS[e.sourceType]}</span></td>
                            <td className="px-4 py-3 text-sm text-zinc-300">
                              {e.memo}
                              {e.reversedByEntryId && <span className="ml-2 text-xs text-zinc-600">(reversed by JE-{e.reversedByEntryId})</span>}
                            </td>
                            <td className="px-4 py-3 text-sm font-semibold text-zinc-200">{fmtCurrency(e.total)}</td>
                            <td className="px-4 py-3 text-right" onClick={ev=>ev.stopPropagation()}>
                              {isAdmin && e.sourceType==='manual' && !e.reversedByEntryId && (
                                <Button variant="ghost" size="sm" onClick={()=>setReverseTarget(e)}><Undo2 size={12}/>Reverse</Button>
                              )}
                            </td>
                          </tr>
                          {open && (
                            <tr className="border-b border-zinc-900 bg-zinc-900/30">
                              <td />
                              <td colSpan={6} className="px-4 py-2">
                                <table className="w-full max-w-2xl">
                                  <thead>
                                    <tr>
                                      {['Account','Debit','Credit'].map(h=>(
                                        <th key={h} className={`py-1.5 text-[10px] uppercase tracking-wider text-zinc-600 font-semibold ${h==='Account'?'text-left':'text-right'}`}>{h}</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {e.lines.map(l=>(
                                      <tr key={l.id}>
                                        {/* Accounting convention: credit lines are indented */}
                                        <td className={`py-1 text-sm text-zinc-400 ${l.credit>0?'pl-6':''}`}><span className="font-mono text-zinc-600 mr-2">{l.accountCode}</span>{l.accountName}</td>
                                        <td className="py-1 text-sm text-right font-mono text-zinc-300">{l.debit>0?fmtCurrency(l.debit):''}</td>
                                        <td className="py-1 text-sm text-right font-mono text-zinc-300">{l.credit>0?fmtCurrency(l.credit):''}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                <p className="text-[11px] text-zinc-600 mt-1">Posted by {e.createdByName ?? 'system'}</p>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {paymentTarget && (
        <PaymentModal target={paymentTarget} onClose={()=>setPaymentTarget(null)}
          onSaved={()=>{ setPaymentTarget(null); refreshAll(); }} />
      )}
      {expenseModal && accountsQ.data && (
        <ExpenseModal accounts={accountsQ.data} onClose={()=>setExpenseModal(false)}
          onSaved={()=>{ setExpenseModal(false); refreshAll(); }} />
      )}
      <Confirm open={!!reverseTarget} onClose={()=>setReverseTarget(null)} onConfirm={handleReverse}
        title="Reverse Journal Entry"
        message={`Post a new entry that cancels JE-${reverseTarget?.id} (${fmtCurrency(reverseTarget?.total)}). The original stays in the ledger for the audit trail.`}
        confirmLabel="Post Reversal"
      />
    </div>
  );
}
