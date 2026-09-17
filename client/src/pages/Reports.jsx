import { useState } from 'react';
import { useApi } from '../hooks/useApi';
import { fmtCurrency, fmtCost, fmtNumber, fmtDate, todayISO } from '../utils/format';
import {
  PageHeader, Card, CardHeader, StatCard, Input, PageLoader, LoadError,
} from '../components/ui/index.jsx';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend
} from 'recharts';
import { BarChart3, TrendingUp, Package, CheckCircle2, XCircle } from 'lucide-react';

const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4'];
const TH = 'px-4 py-3 text-[11px] font-semibold uppercase tracking-widest text-zinc-600';

const CT = ({ active, payload, label }) => {
  if (!active||!payload?.length) return null;
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="text-zinc-400 mb-1">{label}</p>
      {payload.map(p=>(
        <p key={p.name} style={{color:p.color}} className="font-medium">
          {p.name}: {fmtCurrency(p.value)}
        </p>
      ))}
    </div>
  );
};

function Status({ ok, okText, badText }) {
  return ok ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 bg-emerald-950/60 border border-emerald-900 px-2.5 py-1 rounded-md">
      <CheckCircle2 size={13}/>{okText}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 bg-red-950/60 border border-red-900 px-2.5 py-1 rounded-md">
      <XCircle size={13}/>{badText}
    </span>
  );
}

function DateField({ label, value, onChange }) {
  return <Input label={label} type="date" value={value} max={todayISO()} onChange={e=>e.target.value && onChange(e.target.value)} className="w-44" />;
}

// ── Overview (charts) ────────────────────────────────────────────────────────
function Overview() {
  const year = todayISO().slice(0, 4);
  const dash = useApi('/reports/dashboard');
  const inv = useApi('/reports/inventory');
  const pl = useApi(`/reports/profit-loss?from=${year}-01-01&to=${todayISO()}`);

  const error = dash.error || inv.error || pl.error;
  if (error && !(dash.data && inv.data && pl.data)) return <LoadError error={error} onRetry={() => { dash.reload(); inv.reload(); pl.reload(); }} />;
  if (dash.loading || inv.loading || pl.loading) return <PageLoader />;

  const d = dash.data;
  const expenseData = [...pl.data.costOfSales, ...pl.data.operatingExpenses].map(a => ({ name: a.name, value: a.amount }));
  const t = pl.data.totals;

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label={`Revenue ${year} YTD`} value={fmtCurrency(t.revenue)} icon={TrendingUp} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Gross Profit" value={fmtCurrency(t.grossProfit)}
          sub={`Margin ${t.revenue > 0 ? (t.grossProfit / t.revenue * 100).toFixed(1) : '0'}%`}
          icon={BarChart3} iconColor="text-indigo-400" iconBg="bg-indigo-950/60" />
        <StatCard label="Net Income" value={fmtCurrency(t.netIncome)}
          sub={`Margin ${t.revenue > 0 ? (t.netIncome / t.revenue * 100).toFixed(1) : '0'}%`}
          icon={TrendingUp} iconColor={t.netIncome>=0?'text-emerald-400':'text-red-400'} iconBg={t.netIncome>=0?'bg-emerald-950/60':'bg-red-950/60'} />
        <StatCard label="Inventory Value" value={fmtCurrency(inv.data.totalValue)} sub={`Retail: ${fmtCurrency(inv.data.retailValue)}`} icon={Package} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      <Card className="mb-4">
        <CardHeader title="Revenue vs Expenses — Monthly Trend" subtitle="Last 8 months · from the general ledger" />
        <div className="p-5">
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={d.monthlyData}>
              <defs>
                <linearGradient id="rG" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/><stop offset="95%" stopColor="#6366f1" stopOpacity={0}/></linearGradient>
                <linearGradient id="eG" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#ef4444" stopOpacity={0.2}/><stop offset="95%" stopColor="#ef4444" stopOpacity={0}/></linearGradient>
                <linearGradient id="pG" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/><stop offset="95%" stopColor="#10b981" stopOpacity={0}/></linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false}/>
              <XAxis dataKey="month" tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false}/>
              <YAxis tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>`$${Math.abs(v)>=1000?`${(v/1000).toFixed(0)}k`:v}`}/>
              <Tooltip content={<CT/>}/>
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#6366f1" strokeWidth={2} fill="url(#rG)"/>
              <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#ef4444" strokeWidth={2} fill="url(#eG)"/>
              <Area type="monotone" dataKey="profit" name="Profit" stroke="#10b981" strokeWidth={2} fill="url(#pG)"/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Card>
          <CardHeader title="Top Customers by Revenue" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={d.topCustomers} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false}/>
                <XAxis type="number" tick={{fill:'#71717a',fontSize:10}} axisLine={false} tickLine={false} tickFormatter={v=>`$${(v/1000).toFixed(0)}k`}/>
                <YAxis type="category" dataKey="name" tick={{fill:'#a1a1aa',fontSize:10}} axisLine={false} tickLine={false} width={115}/>
                <Tooltip content={<CT/>}/>
                <Bar dataKey="revenue" name="Revenue" fill="#6366f1" radius={[0,3,3,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title={`Expense Breakdown — ${year} YTD`} subtitle="By general ledger account" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={expenseData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} innerRadius={45} paddingAngle={3}>
                  {expenseData.map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]}/>)}
                </Pie>
                <Tooltip contentStyle={{background:'#18181b',border:'1px solid #27272a',borderRadius:6,fontSize:12}} formatter={v=>[fmtCurrency(v),'Amount']}/>
                <Legend wrapperStyle={{fontSize:11,color:'#a1a1aa'}}/>
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Card>
          <CardHeader title="Inventory Value by Category" subtitle="At weighted-average cost" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={inv.data.byCategory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false}/>
                <XAxis dataKey="category" tick={{fill:'#71717a',fontSize:10}} axisLine={false} tickLine={false}/>
                <YAxis tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>`$${(v/1000).toFixed(0)}k`}/>
                <Tooltip contentStyle={{background:'#18181b',border:'1px solid #27272a',borderRadius:6,fontSize:12}} formatter={v=>[fmtCurrency(v),'Value']}/>
                <Bar dataKey="value" name="Value" fill="#f59e0b" radius={[3,3,0,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="px-5 pb-4 flex flex-wrap gap-2">
            {inv.data.byWarehouse.map(w => (
              <div key={w.id} className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-zinc-500">{w.code} · {fmtNumber(w.units)} units</p>
                <p className="text-sm font-semibold text-zinc-200">{fmtCurrency(w.value)}</p>
              </div>
            ))}
            <p className="text-[11px] text-zinc-600 self-center">Warehouse values allocate company-wide average cost by units held.</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Sales Order Status Distribution" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={d.statusBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false}/>
                <XAxis dataKey="status" tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false}/>
                <YAxis tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false} allowDecimals={false}/>
                <Tooltip contentStyle={{background:'#18181b',border:'1px solid #27272a',borderRadius:6,fontSize:12}}/>
                <Bar dataKey="count" name="Orders" radius={[3,3,0,0]}>
                  {d.statusBreakdown.map((s,i)=>(
                    <Cell key={i} fill={{'draft':'#71717a','confirmed':'#60a5fa','shipped':'#a78bfa','invoiced':'#34d399'}[s.status]||'#6366f1'}/>
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Full Inventory Valuation" subtitle="All products at cost and retail"
          actions={<Status ok={inv.data.totalValue === inv.data.glInventoryBalance}
            okText={`Matches GL Inventory (1300)`} badText={`GL Inventory is ${fmtCurrency(inv.data.glInventoryBalance)}`} />} />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-800">
                {['Product','SKU','Category','On Hand','Avg Cost','Unit Price','Margin','Cost Value','Retail Value'].map(h=>(
                  <th key={h} className={`${TH} text-left`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inv.data.products.map(p=>{
                const margin = p.price>0?(((p.price-p.avgCost)/p.price)*100).toFixed(1):0;
                return (
                  <tr key={p.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40">
                    <td className="px-4 py-2.5 text-sm font-medium text-zinc-300">{p.name}</td>
                    <td className="px-4 py-2.5 text-xs font-mono text-zinc-600">{p.sku}</td>
                    <td className="px-4 py-2.5 text-sm text-zinc-500">{p.category}</td>
                    <td className={`px-4 py-2.5 text-sm font-bold ${p.stock<=p.minStock?'text-red-400':'text-zinc-300'}`}>{fmtNumber(p.stock)}</td>
                    <td className="px-4 py-2.5 text-xs font-mono text-zinc-500">{fmtCost(p.avgCost)}</td>
                    <td className="px-4 py-2.5 text-sm text-emerald-400">{fmtCurrency(p.price)}</td>
                    <td className={`px-4 py-2.5 text-sm font-medium ${margin>=30?'text-emerald-400':margin>=15?'text-amber-400':'text-red-400'}`}>{margin}%</td>
                    <td className="px-4 py-2.5 text-sm font-semibold text-zinc-300">{fmtCurrency(p.costValue)}</td>
                    <td className="px-4 py-2.5 text-sm font-semibold text-indigo-400">{fmtCurrency(p.retailValue)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-zinc-700 bg-zinc-900">
                <td colSpan={7} className="px-4 py-3 text-sm font-bold text-zinc-200">Total</td>
                <td className="px-4 py-3 text-sm font-bold text-zinc-200">{fmtCurrency(inv.data.totalValue)}</td>
                <td className="px-4 py-3 text-sm font-bold text-indigo-400">{fmtCurrency(inv.data.retailValue)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </>
  );
}

// ── Profit & Loss ────────────────────────────────────────────────────────────
function Section({ title, rows }) {
  return (
    <>
      <tr><td colSpan={2} className="px-5 pt-5 pb-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">{title}</td></tr>
      {rows.length === 0 && <tr><td colSpan={2} className="px-8 py-1.5 text-sm text-zinc-600">No activity</td></tr>}
      {rows.map(r => (
        <tr key={r.code}>
          <td className="px-8 py-1.5 text-sm text-zinc-400"><span className="font-mono text-zinc-600 mr-2">{r.code}</span>{r.name}</td>
          <td className="px-5 py-1.5 text-sm text-right font-mono text-zinc-300">{fmtCurrency(r.amount)}</td>
        </tr>
      ))}
    </>
  );
}

function Total({ label, value, strong }) {
  return (
    <tr className={strong ? 'bg-zinc-900 border-y border-zinc-800' : 'border-t border-zinc-800'}>
      <td className={`px-5 py-2.5 text-sm ${strong ? 'font-bold text-zinc-100' : 'font-semibold text-zinc-300'}`}>{label}</td>
      <td className={`px-5 py-2.5 text-sm text-right font-mono ${strong ? 'font-bold' : 'font-semibold'} ${value < 0 ? 'text-red-400' : strong ? 'text-emerald-400' : 'text-zinc-200'}`}>{fmtCurrency(value)}</td>
    </tr>
  );
}

function ProfitLoss() {
  const [from, setFrom] = useState(() => `${todayISO().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(todayISO);
  const { data, loading, error, reload } = useApi(`/reports/profit-loss?from=${from}&to=${to}`);

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-4 px-5 py-4 border-b border-zinc-800">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Profit &amp; Loss Statement</h3>
          <p className="text-xs text-zinc-500 mt-0.5">{fmtDate(from)} – {fmtDate(to)} · accrual basis</p>
        </div>
        <div className="flex gap-3">
          <DateField label="From" value={from} onChange={setFrom} />
          <DateField label="To" value={to} onChange={setTo} />
        </div>
      </div>
      {error && !data ? <LoadError error={error} onRetry={reload} /> : loading ? <PageLoader /> : (
        <table className="w-full max-w-3xl">
          <tbody>
            <Section title="Revenue" rows={data.revenue} />
            <Total label="Total revenue" value={data.totals.revenue} />
            <Section title="Cost of sales" rows={data.costOfSales} />
            <Total label="Total cost of sales" value={data.totals.costOfSales} />
            <Total label="Gross profit" value={data.totals.grossProfit} strong />
            <Section title="Operating expenses" rows={data.operatingExpenses} />
            <Total label="Total operating expenses" value={data.totals.operatingExpenses} />
            <Total label="Net income" value={data.totals.netIncome} strong />
          </tbody>
        </table>
      )}
    </Card>
  );
}

// ── Trial Balance ────────────────────────────────────────────────────────────
function TrialBalance() {
  const [asOf, setAsOf] = useState(todayISO);
  const { data, loading, error, reload } = useApi(`/reports/trial-balance?asOf=${asOf}`);

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-4 px-5 py-4 border-b border-zinc-800">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Trial Balance</h3>
          <p className="text-xs text-zinc-500 mt-0.5">As of {fmtDate(asOf)} — total debits must equal total credits</p>
        </div>
        <div className="flex items-end gap-3">
          {data && <Status ok={data.balanced} okText="Books balance" badText="Out of balance" />}
          <DateField label="As of" value={asOf} onChange={setAsOf} />
        </div>
      </div>
      {error && !data ? <LoadError error={error} onRetry={reload} /> : loading ? <PageLoader /> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-800">
                <th className={`${TH} text-left`}>Code</th>
                <th className={`${TH} text-left`}>Account</th>
                <th className={`${TH} text-left`}>Type</th>
                <th className={`${TH} text-right`}>Debit</th>
                <th className={`${TH} text-right`}>Credit</th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map(a => (
                <tr key={a.id} className={`border-b border-zinc-900 ${a.debit === 0 && a.credit === 0 ? 'opacity-40' : ''}`}>
                  <td className="px-4 py-2.5 text-sm font-mono text-zinc-500">{a.code}</td>
                  <td className="px-4 py-2.5 text-sm text-zinc-300">{a.name}</td>
                  <td className="px-4 py-2.5 text-xs text-zinc-500 capitalize">{a.type}</td>
                  <td className="px-4 py-2.5 text-sm text-right font-mono text-zinc-300">{a.debit ? fmtCurrency(a.debit) : ''}</td>
                  <td className="px-4 py-2.5 text-sm text-right font-mono text-zinc-300">{a.credit ? fmtCurrency(a.credit) : ''}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-zinc-700 bg-zinc-900">
                <td colSpan={3} className="px-4 py-3 text-sm font-bold text-zinc-200">Totals</td>
                <td className="px-4 py-3 text-sm text-right font-mono font-bold text-zinc-100">{fmtCurrency(data.totals.debit)}</td>
                <td className="px-4 py-3 text-sm text-right font-mono font-bold text-zinc-100">{fmtCurrency(data.totals.credit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

// ── AR Aging ─────────────────────────────────────────────────────────────────
const BUCKETS = [['current','Current'],['days1to30','1–30 days'],['days31to60','31–60 days'],['days61to90','61–90 days'],['over90','90+ days']];

function ArAging() {
  const [asOf, setAsOf] = useState(todayISO);
  const { data, loading, error, reload } = useApi(`/reports/ar-aging?asOf=${asOf}`);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 py-4 border-b border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Accounts Receivable Aging</h3>
            <p className="text-xs text-zinc-500 mt-0.5">Open balances as of {fmtDate(asOf)}, by days past due</p>
          </div>
          <div className="flex items-end gap-3">
            {data && <Status ok={data.reconciles}
              okText={`Reconciles to GL 1200 (${fmtCurrency(data.glBalance)})`}
              badText={`Does not match GL 1200 (${fmtCurrency(data.glBalance)})`} />}
            <DateField label="As of" value={asOf} onChange={setAsOf} />
          </div>
        </div>
        {error && !data ? <LoadError error={error} onRetry={reload} /> : loading ? <PageLoader /> : data.customers.length === 0 ? (
          <p className="px-5 py-10 text-sm text-zinc-600 text-center">No open receivables on this date.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  <th className={`${TH} text-left`}>Customer</th>
                  {BUCKETS.map(([k,l]) => <th key={k} className={`${TH} text-right`}>{l}</th>)}
                  <th className={`${TH} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.customers.map(c => (
                  <tr key={c.customerId} className="border-b border-zinc-900">
                    <td className="px-4 py-2.5 text-sm font-medium text-zinc-300">{c.customerName}</td>
                    {BUCKETS.map(([k], i) => (
                      <td key={k} className={`px-4 py-2.5 text-sm text-right font-mono ${c[k] > 0 ? (i === 0 ? 'text-zinc-300' : i >= 2 ? 'text-red-400' : 'text-amber-400') : 'text-zinc-700'}`}>
                        {c[k] > 0 ? fmtCurrency(c[k]) : '—'}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-sm text-right font-mono font-semibold text-zinc-100">{fmtCurrency(c.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-zinc-700 bg-zinc-900">
                  <td className="px-4 py-3 text-sm font-bold text-zinc-200">Totals</td>
                  {BUCKETS.map(([k]) => <td key={k} className="px-4 py-3 text-sm text-right font-mono font-bold text-zinc-200">{fmtCurrency(data.totals[k])}</td>)}
                  <td className="px-4 py-3 text-sm text-right font-mono font-bold text-indigo-400">{fmtCurrency(data.totals.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      {data?.invoices?.length > 0 && (
        <Card>
          <CardHeader title="Open Invoices" subtitle="Most overdue first" />
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Invoice','Customer','Issued','Due','Days overdue','Balance'].map((h, i) => (
                    <th key={h} className={`${TH} ${i >= 4 ? 'text-right' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.invoices.map(i => (
                  <tr key={i.id} className="border-b border-zinc-900 last:border-0">
                    <td className="px-4 py-2.5 text-sm font-mono text-indigo-400">INV-{i.id}</td>
                    <td className="px-4 py-2.5 text-sm text-zinc-300">{i.customerName}</td>
                    <td className="px-4 py-2.5 text-sm text-zinc-500">{fmtDate(i.issueDate)}</td>
                    <td className="px-4 py-2.5 text-sm text-zinc-500">{fmtDate(i.dueDate)}</td>
                    <td className={`px-4 py-2.5 text-sm text-right ${i.daysOverdue > 0 ? 'text-red-400 font-semibold' : 'text-zinc-500'}`}>{i.daysOverdue || '—'}</td>
                    <td className="px-4 py-2.5 text-sm text-right font-mono font-semibold text-zinc-200">{fmtCurrency(i.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

const TABS = [
  { value: 'overview', label: 'Overview', Component: Overview },
  { value: 'pl', label: 'Profit & Loss', Component: ProfitLoss },
  { value: 'tb', label: 'Trial Balance', Component: TrialBalance },
  { value: 'aging', label: 'AR Aging', Component: ArAging },
];

export default function Reports() {
  const [tab, setTab] = useState('overview');
  const { Component } = TABS.find(t => t.value === tab);

  return (
    <div>
      <PageHeader title="Reports" subtitle="Financial statements and analytics, generated from the general ledger" />
      <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit mb-5">
        {TABS.map(t => (
          <button key={t.value} onClick={() => setTab(t.value)}
            className={`px-5 py-1.5 rounded-md text-sm font-medium transition-all ${tab === t.value ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
          >{t.label}</button>
        ))}
      </div>
      <Component />
    </div>
  );
}
