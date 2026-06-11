import { useState, useEffect } from 'react';
import { analyticsService, productsService, transactionsService } from '../services/db';
import { fmtCurrency, fmtNumber } from '../utils/format';
import {
  PageHeader, Card, CardHeader, StatCard
} from '../components/ui/index.jsx';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend,
  LineChart, Line
} from 'recharts';
import { BarChart3, TrendingUp, Package, DollarSign } from 'lucide-react';

const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4'];

const CT = ({ active, payload, label }) => {
  if (!active||!payload?.length) return null;
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="text-zinc-400 mb-1">{label}</p>
      {payload.map(p=>(
        <p key={p.name} style={{color:p.color}} className="font-medium">
          {p.name}: {typeof p.value==='number'&&p.value>100?fmtCurrency(p.value):p.value}
        </p>
      ))}
    </div>
  );
};

export default function Reports() {
  const [dash, setDash] = useState(null);
  const [inv, setInv] = useState(null);
  const [txData, setTxData] = useState([]);

  useEffect(() => {
    setDash(analyticsService.dashboard());
    setInv(analyticsService.inventory());
    setTxData(transactionsService.all());
  }, []);

  if (!dash || !inv) return null;

  const totalIncome  = txData.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
  const totalExpense = txData.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);

  // Category spending breakdown
  const catSpend = {};
  txData.filter(t=>t.type==='expense').forEach(t=>{
    catSpend[t.category]=(catSpend[t.category]||0)+t.amount;
  });
  const catSpendData = Object.entries(catSpend).map(([name,value])=>({name,value:+value.toFixed(2)})).sort((a,b)=>b.value-a.value);

  // Inventory by category
  const catInvData = inv.byCategory.sort((a,b)=>b.value-a.value).map(c=>({...c, value:+c.value.toFixed(2)}));

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle="Business intelligence and financial analytics"
      />

      {/* Top KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Revenue" value={fmtCurrency(totalIncome)} icon={TrendingUp} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Total Expenses" value={fmtCurrency(totalExpense)} icon={BarChart3} iconColor="text-red-400" iconBg="bg-red-950/60" />
        <StatCard label="Net Profit" value={fmtCurrency(totalIncome-totalExpense)}
          sub={`Margin: ${totalIncome>0?((totalIncome-totalExpense)/totalIncome*100).toFixed(1):'0'}%`}
          icon={TrendingUp} iconColor="text-indigo-400" iconBg="bg-indigo-950/60"
        />
        <StatCard label="Inventory Value" value={fmtCurrency(inv.totalValue)} sub={`Retail: ${fmtCurrency(inv.retailValue)}`} icon={Package} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      {/* Revenue vs Expenses trend */}
      <Card className="mb-4">
        <CardHeader title="Revenue vs Expenses — Monthly Trend" subtitle="Last 8 months" />
        <div className="p-5">
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={dash.monthlyData}>
              <defs>
                <linearGradient id="rG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/><stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="eG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ef4444" stopOpacity={0.2}/><stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="pG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/><stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false}/>
              <XAxis dataKey="month" tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false}/>
              <YAxis tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>`$${v>=1000?`${(v/1000).toFixed(0)}k`:v}`}/>
              <Tooltip content={<CT/>}/>
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#6366f1" strokeWidth={2} fill="url(#rG)"/>
              <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#ef4444" strokeWidth={2} fill="url(#eG)"/>
              <Area type="monotone" dataKey="profit" name="Profit" stroke="#10b981" strokeWidth={2} fill="url(#pG)"/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        {/* Top customers */}
        <Card>
          <CardHeader title="Top Customers by Revenue" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={dash.topCustomers} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false}/>
                <XAxis type="number" tick={{fill:'#71717a',fontSize:10}} axisLine={false} tickLine={false} tickFormatter={v=>`$${(v/1000).toFixed(0)}k`}/>
                <YAxis type="category" dataKey="name" tick={{fill:'#a1a1aa',fontSize:10}} axisLine={false} tickLine={false} width={115}/>
                <Tooltip content={<CT/>}/>
                <Bar dataKey="revenue" name="Revenue" fill="#6366f1" radius={[0,3,3,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Expense breakdown */}
        <Card>
          <CardHeader title="Expense Breakdown by Category" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={catSpendData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} innerRadius={45} paddingAngle={3}>
                  {catSpendData.map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]}/>)}
                </Pie>
                <Tooltip contentStyle={{background:'#18181b',border:'1px solid #27272a',borderRadius:6,fontSize:12}} formatter={v=>[fmtCurrency(v),'Amount']}/>
                <Legend wrapperStyle={{fontSize:11,color:'#a1a1aa'}}/>
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Row 3 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        {/* Inventory by category */}
        <Card>
          <CardHeader title="Inventory Value by Category" subtitle="At cost price" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={catInvData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false}/>
                <XAxis dataKey="category" tick={{fill:'#71717a',fontSize:10}} axisLine={false} tickLine={false}/>
                <YAxis tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>`$${(v/1000).toFixed(0)}k`}/>
                <Tooltip contentStyle={{background:'#18181b',border:'1px solid #27272a',borderRadius:6,fontSize:12}} formatter={v=>[fmtCurrency(v),'Value']}/>
                <Bar dataKey="value" name="Value" fill="#f59e0b" radius={[3,3,0,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Order status */}
        <Card>
          <CardHeader title="Sales Order Status Distribution" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={dash.statusBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false}/>
                <XAxis dataKey="status" tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false}/>
                <YAxis tick={{fill:'#71717a',fontSize:11}} axisLine={false} tickLine={false} allowDecimals={false}/>
                <Tooltip contentStyle={{background:'#18181b',border:'1px solid #27272a',borderRadius:6,fontSize:12}}/>
                <Bar dataKey="count" name="Orders" radius={[3,3,0,0]}>
                  {dash.statusBreakdown.map((s,i)=>(
                    <Cell key={i} fill={{'draft':'#71717a','confirmed':'#60a5fa','shipped':'#a78bfa','invoiced':'#34d399'}[s.status]||'#6366f1'}/>
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Inventory Valuation Table */}
      <Card>
        <CardHeader title="Full Inventory Valuation" subtitle="All products at cost and retail" />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-800">
                {['Product','SKU','Category','On Hand','Unit Cost','Unit Price','Margin','Cost Value','Retail Value'].map(h=>(
                  <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inv.products.sort((a,b)=>(b.stock*b.cost)-(a.stock*a.cost)).map(p=>{
                const margin = p.price>0?(((p.price-p.cost)/p.price)*100).toFixed(1):0;
                return (
                  <tr key={p.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40">
                    <td className="px-4 py-2.5 text-sm font-medium text-zinc-300">{p.name}</td>
                    <td className="px-4 py-2.5 text-xs font-mono text-zinc-600">{p.sku}</td>
                    <td className="px-4 py-2.5 text-sm text-zinc-500">{p.category}</td>
                    <td className={`px-4 py-2.5 text-sm font-bold ${p.stock<=p.minStock?'text-red-400':'text-zinc-300'}`}>{fmtNumber(p.stock)}</td>
                    <td className="px-4 py-2.5 text-sm text-zinc-500">{fmtCurrency(p.cost)}</td>
                    <td className="px-4 py-2.5 text-sm text-emerald-400">{fmtCurrency(p.price)}</td>
                    <td className={`px-4 py-2.5 text-sm font-medium ${margin>=30?'text-emerald-400':margin>=15?'text-amber-400':'text-red-400'}`}>{margin}%</td>
                    <td className="px-4 py-2.5 text-sm font-semibold text-zinc-300">{fmtCurrency(p.stock*p.cost)}</td>
                    <td className="px-4 py-2.5 text-sm font-semibold text-indigo-400">{fmtCurrency(p.stock*p.price)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-zinc-700 bg-zinc-900">
                <td colSpan={7} className="px-4 py-3 text-sm font-bold text-zinc-200">Total</td>
                <td className="px-4 py-3 text-sm font-bold text-zinc-200">{fmtCurrency(inv.totalValue)}</td>
                <td className="px-4 py-3 text-sm font-bold text-indigo-400">{fmtCurrency(inv.retailValue)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
