import { X, AlertTriangle, Loader2 } from 'lucide-react';
import { STATUS_COLORS } from '../../utils/format';

// ── Badge ────────────────────────────────────────────────────────────────────
export function Badge({ status, label }) {
  const s = STATUS_COLORS[status] || STATUS_COLORS.inactive;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold uppercase tracking-wider ${s.bg} ${s.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {label || status}
    </span>
  );
}

// ── Button ───────────────────────────────────────────────────────────────────
export function Button({ children, variant='primary', size='md', loading, disabled, onClick, type='button', className='' }) {
  const base = 'inline-flex items-center gap-2 font-medium rounded-lg transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed select-none';
  const sizes = { sm:'px-2.5 py-1.5 text-xs', md:'px-3.5 py-2 text-sm', lg:'px-5 py-2.5 text-sm' };
  const variants = {
    primary:  'bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm',
    secondary:'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700',
    ghost:    'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 border border-zinc-800',
    danger:   'bg-red-950 hover:bg-red-900 text-red-400 border border-red-800',
    success:  'bg-emerald-950 hover:bg-emerald-900 text-emerald-400 border border-emerald-800',
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled||loading} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}>
      {loading && <Loader2 size={13} className="animate-spin" />}
      {children}
    </button>
  );
}

// ── Input ────────────────────────────────────────────────────────────────────
export function Input({ label, error, required, hint, className='', ...props }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {label && (
        <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      )}
      <input
        {...props}
        className={`bg-zinc-900 border rounded-lg px-3 py-2 text-sm text-zinc-200 placeholder-zinc-600 transition-colors w-full outline-none
          ${error ? 'border-red-700 focus:border-red-500' : 'border-zinc-800 focus:border-indigo-600'}`}
      />
      {error && <p className="text-xs text-red-400">{error}</p>}
      {hint && !error && <p className="text-xs text-zinc-600">{hint}</p>}
    </div>
  );
}

// ── Select ───────────────────────────────────────────────────────────────────
export function Select({ label, error, required, children, className='', ...props }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {label && (
        <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      )}
      <select
        {...props}
        className={`bg-zinc-900 border rounded-lg px-3 py-2 text-sm text-zinc-200 transition-colors w-full outline-none
          ${error ? 'border-red-700 focus:border-red-500' : 'border-zinc-800 focus:border-indigo-600'}`}
      >
        {children}
      </select>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

// ── Textarea ─────────────────────────────────────────────────────────────────
export function Textarea({ label, error, required, className='', ...props }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {label && (
        <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      )}
      <textarea
        rows={3}
        {...props}
        className={`bg-zinc-900 border rounded-lg px-3 py-2 text-sm text-zinc-200 placeholder-zinc-600 transition-colors w-full outline-none resize-none
          ${error ? 'border-red-700 focus:border-red-500' : 'border-zinc-800 focus:border-indigo-600'}`}
      />
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

// ── Modal ────────────────────────────────────────────────────────────────────
export function Modal({ open, onClose, title, subtitle, children, maxWidth='max-w-lg', footer }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={`relative z-10 w-full ${maxWidth} bg-zinc-950 border border-zinc-800 rounded-xl shadow-2xl flex flex-col max-h-[90vh]`}>
        {/* header */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-zinc-800 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
            {subtitle && <p className="text-xs text-zinc-500 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="text-zinc-600 hover:text-zinc-300 transition-colors -mt-0.5 -mr-1">
            <X size={18} />
          </button>
        </div>
        {/* body */}
        <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>
        {/* footer */}
        {footer && <div className="px-5 py-3 border-t border-zinc-800 flex items-center justify-end gap-2 shrink-0">{footer}</div>}
      </div>
    </div>
  );
}

// ── Confirm Dialog ────────────────────────────────────────────────────────────
export function Confirm({ open, onClose, onConfirm, title, message, confirmLabel='Confirm', variant='danger', loading }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-xl shadow-2xl p-5">
        <div className="flex gap-3 mb-4">
          <div className="w-9 h-9 rounded-full bg-red-950 border border-red-800 flex items-center justify-center shrink-0">
            <AlertTriangle size={16} className="text-red-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant={variant} size="sm" onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

// ── Empty State ───────────────────────────────────────────────────────────────
export function EmptyState({ icon: Icon, title, message, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      {Icon && (
        <div className="w-12 h-12 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-3">
          <Icon size={20} className="text-zinc-600" />
        </div>
      )}
      <p className="text-sm font-medium text-zinc-400">{title}</p>
      {message && <p className="text-xs text-zinc-600 mt-1 max-w-xs">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ── Spinner ───────────────────────────────────────────────────────────────────
export function Spinner({ size=20 }) {
  return <Loader2 size={size} className="animate-spin text-indigo-400" />;
}

// ── Page loading / error states ──────────────────────────────────────────────
export function PageLoader() {
  return (
    <div className="flex items-center justify-center py-32">
      <Spinner size={24} />
    </div>
  );
}

export function LoadError({ error, onRetry }) {
  const message = error?.response?.data?.error ?? error?.message ?? 'Something went wrong.';
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <div className="w-12 h-12 rounded-full bg-red-950 border border-red-800 flex items-center justify-center mb-3">
        <AlertTriangle size={20} className="text-red-400" />
      </div>
      <p className="text-sm font-medium text-zinc-300">Couldn't load this page</p>
      <p className="text-xs text-zinc-500 mt-1 max-w-sm">{message}</p>
      {onRetry && <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

// ── Stat Card ─────────────────────────────────────────────────────────────────
export function StatCard({ label, value, sub, icon: Icon, iconColor='text-indigo-400', iconBg='bg-indigo-950/60', trend, trendUp }) {
  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 hover:border-zinc-700 transition-colors">
      <div className="flex items-start justify-between mb-3">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500">{label}</p>
        {Icon && (
          <div className={`w-8 h-8 rounded-lg ${iconBg} flex items-center justify-center`}>
            <Icon size={15} className={iconColor} />
          </div>
        )}
      </div>
      <p className="text-2xl font-bold text-zinc-100 leading-none">{value}</p>
      {(sub || trend) && (
        <div className="mt-2 flex items-center gap-2">
          {sub && <p className="text-xs text-zinc-600">{sub}</p>}
          {trend && (
            <span className={`text-xs font-medium ${trendUp ? 'text-emerald-400' : 'text-red-400'}`}>{trend}</span>
          )}
        </div>
      )}
    </div>
  );
}

// ── Page Header ───────────────────────────────────────────────────────────────
export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="flex items-start justify-between mb-6">
      <div>
        <h1 className="text-xl font-bold text-zinc-100">{title}</h1>
        {subtitle && <p className="text-sm text-zinc-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

// ── Search Bar ────────────────────────────────────────────────────────────────
export function SearchBar({ value, onChange, placeholder='Search…', className='' }) {
  return (
    <div className={`relative ${className}`}>
      <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
      </svg>
      <input
        value={value}
        onChange={e=>onChange(e.target.value)}
        placeholder={placeholder}
        className="bg-zinc-900 border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-indigo-600 w-full transition-colors"
      />
    </div>
  );
}

// ── Filter Pill ───────────────────────────────────────────────────────────────
export function FilterPill({ label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
        active ? 'bg-indigo-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800 hover:border-zinc-700'
      }`}
    >
      {label}
    </button>
  );
}

// ── Table ─────────────────────────────────────────────────────────────────────
export function Table({ columns, data, onRowClick, emptyState }) {
  if (data.length === 0 && emptyState) return emptyState;
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-zinc-800">
            {columns.map(col => (
              <th key={col.key} className={`px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-500 ${col.className||''}`}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => (
            <tr
              key={row.id ?? i}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`border-b border-zinc-900 last:border-0 transition-colors ${onRowClick ? 'cursor-pointer hover:bg-zinc-900/50' : ''}`}
            >
              {columns.map(col => (
                <td key={col.key} className={`px-4 py-3 text-sm ${col.tdClass||'text-zinc-300'}`}>
                  {col.render ? col.render(row) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
export function Card({ children, className='' }) {
  return (
    <div className={`bg-zinc-950 border border-zinc-800 rounded-xl ${className}`}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, actions }) {
  return (
    <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
      <div>
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        {subtitle && <p className="text-xs text-zinc-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit">
      {tabs.map(tab => (
        <button
          key={tab.value}
          onClick={() => onChange(tab.value)}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
            active === tab.value
              ? 'bg-zinc-800 text-zinc-100 shadow-sm'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className={`ml-1.5 text-xs px-1.5 py-0.5 rounded-full ${active===tab.value?'bg-zinc-700 text-zinc-300':'bg-zinc-800 text-zinc-600'}`}>
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
