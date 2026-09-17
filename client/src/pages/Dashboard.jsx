import { useNavigate } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { fmtCurrency, fmtDate } from '../utils/format';
import { StatCard, Card, CardHeader, Badge, PageHeader, PageLoader, LoadError } from '../components/ui/index.jsx';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend
} from 'recharts';
import {
  TrendingUp, ShoppingCart, AlertTriangle,
  DollarSign, Package, ArrowRight, TrendingDown
} from 'lucide-react';

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="text-zinc-400 mb-1">{label}</p>
      {payload.map(p => (
        <p key={p.name} style={{ color: p.color }} className="font-medium">
          {p.name}: {fmtCurrency(p.value)}
        </p>
      ))}
    </div>
  );
};

const SO_STATUS_COLORS = { draft:'#71717a', confirmed:'#60a5fa', shipped:'#a78bfa', invoiced:'#34d399' };

export default function Dashboard() {
  // One request: every KPI and chart series is computed in SQL on the server.
  const { data, loading, error, reload } = useApi('/reports/dashboard');
  const navigate = useNavigate();

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={new Date().toLocaleDateString('en-CA',{weekday:'long',year:'numeric',month:'long',day:'numeric'})}
      />

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          label="Total Revenue"
          value={fmtCurrency(data.totalRevenue)}
          sub="Posted to the general ledger"
          icon={TrendingUp}
          iconColor="text-emerald-400"
          iconBg="bg-emerald-950/60"
        />
        <StatCard
          label="Net Profit"
          value={fmtCurrency(data.netProfit)}
          sub={`Expenses incl. COGS: ${fmtCurrency(data.totalExpenses)}`}
          icon={data.netProfit >= 0 ? TrendingUp : TrendingDown}
          iconColor={data.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400'}
          iconBg={data.netProfit >= 0 ? 'bg-emerald-950/60' : 'bg-red-950/60'}
        />
        <StatCard
          label="Open Orders"
          value={data.openOrders}
          sub={`${data.openQuotes} ${data.openQuotes === 1 ? 'quote' : 'quotes'} out · ${fmtCurrency(data.openQuotesValue)} pipeline`}
          icon={ShoppingCart}
          iconColor="text-indigo-400"
          iconBg="bg-indigo-950/60"
        />
        <StatCard
          label="Unpaid AR"
          value={fmtCurrency(data.unpaidAr)}
          sub={data.overdueCount > 0 ? `${data.overdueCount} overdue` : 'All current'}
          icon={data.overdueCount > 0 ? AlertTriangle : DollarSign}
          iconColor={data.overdueCount > 0 ? 'text-red-400' : 'text-amber-400'}
          iconBg={data.overdueCount > 0 ? 'bg-red-950/60' : 'bg-amber-950/60'}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <Card className="lg:col-span-2">
          <CardHeader title="Revenue vs Expenses" subtitle="Last 8 months · from the general ledger" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={data.monthlyData}>
                <defs>
                  <linearGradient id="revG" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.25}/>
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="expG" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.15}/>
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                <XAxis dataKey="month" tick={{ fill:'#71717a', fontSize:11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill:'#71717a', fontSize:11 }} axisLine={false} tickLine={false}
                  tickFormatter={v=>`$${v>=1000?`${(v/1000).toFixed(0)}k`:v}`} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#6366f1" strokeWidth={2} fill="url(#revG)" />
                <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#ef4444" strokeWidth={2} fill="url(#expG)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Order Status" subtitle="All time" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={data.statusBreakdown} dataKey="count" nameKey="status" cx="50%" cy="50%" outerRadius={80} innerRadius={50} paddingAngle={3}>
                  {data.statusBreakdown.map(s => (
                    <Cell key={s.status} fill={SO_STATUS_COLORS[s.status] || '#71717a'} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ background:'#18181b', border:'1px solid #27272a', borderRadius:6, fontSize:12 }} />
                <Legend wrapperStyle={{ fontSize:11, color:'#a1a1aa' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Bottom Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        <Card>
          <CardHeader title="Top Customers" subtitle="By invoiced revenue (before tax)" />
          <div className="p-5">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data.topCustomers} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false} />
                <XAxis type="number" tick={{ fill:'#71717a', fontSize:10 }} axisLine={false} tickLine={false} tickFormatter={v=>`$${(v/1000).toFixed(0)}k`} />
                <YAxis type="category" dataKey="name" tick={{ fill:'#a1a1aa', fontSize:10 }} axisLine={false} tickLine={false} width={120} />
                <Tooltip contentStyle={{ background:'#18181b', border:'1px solid #27272a', borderRadius:6, fontSize:12 }} formatter={v=>[fmtCurrency(v),'Revenue']} />
                <Bar dataKey="revenue" fill="#6366f1" radius={[0,3,3,0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Reorder Alerts"
            subtitle={`${data.lowStock} products projected at or below reorder point`}
            actions={
              data.lowStock > 0 && (
                <button onClick={()=>navigate('/inventory')} className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1">
                  View all <ArrowRight size={11} />
                </button>
              )
            }
          />
          <div className="divide-y divide-zinc-900">
            {data.lowStock === 0 ? (
              <div className="flex items-center gap-2 px-5 py-8 text-zinc-600">
                <Package size={16} />
                <span className="text-sm">All stock levels are healthy</span>
              </div>
            ) : (
              data.lowStockItems.map(p => (
                <div key={p.id} className="flex items-center justify-between px-5 py-3 hover:bg-zinc-900/40 transition-colors">
                  <div>
                    <p className="text-sm font-medium text-zinc-300">{p.name}</p>
                    <p className="text-xs text-zinc-600 font-mono">{p.sku}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-red-400">{p.projected} projected</p>
                    <p className="text-xs text-zinc-600">{p.stock} on hand · reorder at {p.minStock}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Recent Orders */}
      <Card>
        <CardHeader
          title="Recent Orders"
          subtitle="Latest sales activity"
          actions={
            <button onClick={()=>navigate('/sales')} className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1">
              View all <ArrowRight size={11} />
            </button>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-800">
                {['Order #','Customer','Date','Subtotal','Status'].map(h=>(
                  <th key={h} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.recentOrders.map(o=>(
                <tr key={o.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors cursor-pointer" onClick={()=>navigate('/sales')}>
                  <td className="px-5 py-3 text-sm font-mono text-indigo-400">SO-{o.id}</td>
                  <td className="px-5 py-3 text-sm font-medium text-zinc-300">{o.customerName}</td>
                  <td className="px-5 py-3 text-sm text-zinc-500">{fmtDate(o.date)}</td>
                  <td className="px-5 py-3 text-sm font-semibold text-emerald-400">{fmtCurrency(o.subtotal)}</td>
                  <td className="px-5 py-3"><Badge status={o.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
