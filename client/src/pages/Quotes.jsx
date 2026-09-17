import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, fieldErrors, openPdf } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { fmtCurrency, fmtDate, todayISO } from '../utils/format';
import {
  PageHeader, Card, Badge, Button, Input, Select, Textarea, SearchBar, Modal, Confirm,
  EmptyState, StatCard, Tabs, PageLoader, LoadError, Spinner,
} from '../components/ui/index.jsx';
import { LineItems } from '../components/ui/LineItems.jsx';
import {
  Plus, FileSignature, Eye, FileText, Send, CheckCircle, XCircle, GitBranch, ShoppingCart, Edit2, Trash2, ArrowRight,
} from 'lucide-react';

const plusDays = (n) => {
  const d = new Date(`${todayISO()}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * What changed between two versions, per product: added, removed, or a
 * quantity/price change. Used to show a revision's history at a glance.
 */
function diffVersions(prev, curr) {
  const byProduct = (items) => {
    const map = new Map();
    for (const i of items) {
      const e = map.get(i.productId) ?? { ...i, qty: 0 };
      e.qty += i.qty;
      e.unitPrice = i.unitPrice;
      map.set(i.productId, e);
    }
    return map;
  };
  const a = byProduct(prev.items);
  const b = byProduct(curr.items);
  const changes = [];
  for (const [id, item] of b) {
    const old = a.get(id);
    if (!old) changes.push({ type: 'added', item });
    else if (old.qty !== item.qty || old.unitPrice !== item.unitPrice) changes.push({ type: 'changed', item, old });
  }
  for (const [id, item] of a) if (!b.has(id)) changes.push({ type: 'removed', item });
  return changes;
}

function VersionDiff({ prev, curr }) {
  const changes = diffVersions(prev, curr);
  const delta = curr.subtotal - prev.subtotal;
  return (
    <div className="bg-zinc-900/60 border border-zinc-800 rounded-lg px-4 py-3 mb-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Changes from v{prev.version}</p>
        <p className={`text-xs font-mono font-semibold ${delta < 0 ? 'text-emerald-400' : delta > 0 ? 'text-amber-400' : 'text-zinc-500'}`}>
          Subtotal {delta > 0 ? '+' : ''}{fmtCurrency(delta)}
        </p>
      </div>
      {curr.changeNote && <p className="text-sm text-zinc-300 mb-2">"{curr.changeNote}"</p>}
      {changes.length === 0 ? <p className="text-xs text-zinc-600">No line changes (validity or notes only).</p> : (
        <ul className="space-y-1">
          {changes.map((c) => (
            <li key={`${c.type}-${c.item.productId}`} className="text-xs flex items-center gap-2">
              <span className={`font-semibold uppercase tracking-wider w-16 ${c.type === 'added' ? 'text-emerald-400' : c.type === 'removed' ? 'text-red-400' : 'text-amber-400'}`}>{c.type}</span>
              <span className="text-zinc-300">{c.item.productName}</span>
              <span className="font-mono text-zinc-600">{c.item.sku}</span>
              {c.type === 'changed' && (
                <span className="text-zinc-500 font-mono">
                  {c.old.qty !== c.item.qty && <>{c.old.qty} <ArrowRight size={10} className="inline" /> {c.item.qty} units </>}
                  {c.old.unitPrice !== c.item.unitPrice && <>{fmtCurrency(c.old.unitPrice)} <ArrowRight size={10} className="inline" /> {fmtCurrency(c.item.unitPrice)}</>}
                </span>
              )}
              {c.type !== 'changed' && <span className="text-zinc-500 font-mono">{c.item.qty} × {fmtCurrency(c.item.unitPrice)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Create / edit draft ──────────────────────────────────────────────────────
function QuoteForm({ quote, customers, products, onClose, onSaved }) {
  const toast = useToast();
  const current = quote?.versions?.[0];
  const [form, setForm] = useState(() => ({
    customerId: quote ? String(quote.customerId) : '',
    validUntil: current?.validUntil ?? plusDays(30),
    notes: current?.notes ?? '',
  }));
  const [lines, setLines] = useState(() => current
    ? current.items.map((i) => ({ productId: String(i.productId), qty: i.qty, unitPrice: i.unitPrice }))
    : [{ productId: '', qty: 1, unitPrice: 0 }]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  async function save() {
    const e = {};
    if (!quote && !form.customerId) e.customerId = 'Select a customer.';
    if (!form.validUntil) e.validUntil = 'Choose a date.';
    if (!lines.some((l) => l.productId && +l.qty > 0)) e.items = 'Add at least one line item.';
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    const items = lines.filter((l) => l.productId && +l.qty > 0).map((l) => ({ productId: +l.productId, qty: +l.qty, unitPrice: +l.unitPrice }));
    try {
      const res = quote
        ? await api.put(`/quotes/${quote.id}`, { validUntil: form.validUntil, notes: form.notes, items })
        : await api.post('/quotes', { customerId: +form.customerId, validUntil: form.validUntil, notes: form.notes, items });
      toast.success(quote ? `Q-${quote.id} v${quote.currentVersion} updated.` : `Q-${res.data.id} created as a draft.`);
      onSaved(res.data);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl"
      title={quote ? `Edit Q-${quote.id} · v${quote.currentVersion}` : 'New Quote'}
      subtitle={quote ? 'Drafts can be edited freely until they are sent.' : 'Quotes start as drafts.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>{quote ? 'Save Draft' : 'Create Draft'}</Button></>}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          {quote ? (
            <Input label="Customer" value={quote.customerName} disabled />
          ) : (
            <Select label="Customer" required value={form.customerId} onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value }))} error={errors.customerId}>
              <option value="">— Select customer —</option>
              {customers.filter((c) => c.status === 'active').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
          <Input label="Valid Until" required type="date" min={todayISO()} value={form.validUntil}
            onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))} error={errors.validUntil} />
        </div>
        <Textarea label="Notes (shown on the quote)" rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
        <div className="border-t border-zinc-800 pt-4">
          <LineItems items={lines} products={products} onChange={setLines} type="sale" />
          {errors.items && <p className="text-xs text-red-400 mt-1">{errors.items}</p>}
        </div>
      </div>
    </Modal>
  );
}

// ── Accept / decline / revise / convert dialogs ──────────────────────────────
function ActionDialog({ kind, quote, warehouses, onClose, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [validUntil, setValidUntil] = useState(plusDays(30));
  const [warehouseId, setWarehouseId] = useState(() => String(warehouses.find((w) => w.isDefault)?.id ?? ''));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const config = {
    accept: { title: 'Record Acceptance', button: 'Mark Accepted', variant: 'success', hint: 'How did the customer confirm? (e.g. "Signed PDF received", "PO #4471")' },
    decline: { title: 'Record Decline', button: 'Mark Declined', variant: 'danger', hint: 'Reason, if known — useful for win/loss analysis.' },
    revise: { title: 'Create Revision', button: `Create v${quote.currentVersion + 1}`, variant: 'primary', hint: 'What is changing? This is kept in the version history.' },
    convert: { title: 'Convert to Sales Order', button: 'Create Sales Order', variant: 'primary' },
  }[kind];

  async function submit() {
    if (kind === 'revise' && !note.trim()) { setErrors({ note: 'Describe what changed.' }); return; }
    setBusy(true);
    try {
      if (kind === 'convert') {
        const res = await api.post(`/quotes/${quote.id}/convert`, { warehouseId: +warehouseId });
        toast.success(`SO-${res.data.id} created and confirmed.`, 'Quote Converted');
        onDone({ salesOrderId: res.data.id });
      } else {
        const body = kind === 'revise' ? { changeNote: note, validUntil } : { note };
        const res = await api.post(`/quotes/${quote.id}/${kind}`, body);
        toast.success(kind === 'revise' ? `v${res.data.currentVersion} created as a draft — edit it, then send.` : `Q-${quote.id} marked ${res.data.status}.`);
        onDone({ quote: res.data });
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={config.title} subtitle={`Q-${quote.id} · ${quote.customerName} · ${fmtCurrency(quote.subtotal)}`} maxWidth="max-w-md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={config.variant} onClick={submit} loading={busy}>{config.button}</Button></>}
    >
      <div className="space-y-4">
        {kind === 'convert' ? (
          <>
            <Select label="Ship From" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </Select>
            <p className="text-xs text-zinc-500">
              Creates a <span className="text-zinc-300">confirmed</span> sales order with the accepted v{quote.currentVersion} prices. Stock is only removed when the order ships.
            </p>
          </>
        ) : (
          <>
            {kind === 'revise' && (
              <Input label="Valid Until" type="date" min={todayISO()} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} error={errors.validUntil} />
            )}
            <Textarea label={kind === 'revise' ? 'Change Note' : 'Note'} required={kind === 'revise'} rows={2} value={note}
              onChange={(e) => setNote(e.target.value)} error={errors.note || errors.changeNote} placeholder={config.hint} />
          </>
        )}
      </div>
    </Modal>
  );
}

// ── Detail ───────────────────────────────────────────────────────────────────
function QuoteDetail({ quoteId, warehouses, onClose, onChanged, onEdit }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { data: quote, loading, reload } = useApi(`/quotes/${quoteId}`);
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [sending, setSending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (loading || !quote) {
    return <Modal open onClose={onClose} title={`Q-${quoteId}`} maxWidth="max-w-3xl"><div className="flex justify-center py-12"><Spinner /></div></Modal>;
  }

  const version = quote.versions.find((v) => v.version === (selected ?? quote.currentVersion)) ?? quote.versions[0];
  const previous = quote.versions.find((v) => v.version === version.version - 1);
  const status = quote.effectiveStatus;
  const refresh = () => { reload(); onChanged(); };

  async function send() {
    setSending(true);
    try {
      await api.post(`/quotes/${quote.id}/send`);
      toast.success(`Q-${quote.id} v${quote.currentVersion} sent. This version is now locked.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  async function remove() {
    setConfirmDelete(false);
    try {
      await api.delete(`/quotes/${quote.id}`);
      toast.success(`Q-${quote.id} deleted.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const actions = (
    <>
      <Button variant="secondary" onClick={() => openPdf(`/quotes/${quote.id}/pdf?version=${version.version}`)}><FileText size={13} />PDF v{version.version}</Button>
      {status === 'draft' && (
        <>
          {isAdmin && quote.currentVersion === 1 && <Button variant="danger" onClick={() => setConfirmDelete(true)}><Trash2 size={13} /></Button>}
          <Button variant="secondary" onClick={() => onEdit(quote)}><Edit2 size={13} />Edit Draft</Button>
          <Button onClick={send} loading={sending}><Send size={13} />Send to Customer</Button>
        </>
      )}
      {['sent', 'expired', 'declined'].includes(status) && <Button variant="secondary" onClick={() => setDialog('revise')}><GitBranch size={13} />Revise</Button>}
      {['sent', 'expired'].includes(status) && <Button variant="danger" onClick={() => setDialog('decline')}><XCircle size={13} />Declined</Button>}
      {status === 'sent' && <Button variant="success" onClick={() => setDialog('accept')}><CheckCircle size={13} />Accepted</Button>}
      {status === 'accepted' && <Button onClick={() => setDialog('convert')}><ShoppingCart size={13} />Convert to Sales Order</Button>}
      {status === 'converted' && <Button variant="secondary" onClick={() => navigate('/sales')}>View SO-{quote.salesOrderId} <ArrowRight size={13} /></Button>}
    </>
  );

  return (
    <>
      <Modal open onClose={onClose} maxWidth="max-w-3xl" footer={actions}
        title={`Q-${quote.id} · ${quote.customerName}`}
        subtitle={`Created ${fmtDate(quote.createdAt)}${quote.createdByName ? ` by ${quote.createdByName}` : ''}`}
      >
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <Badge status={status} />
          {status === 'expired' && <span className="text-xs text-orange-400">Expired {fmtDate(quote.validUntil)} — revise with a new date to continue.</span>}
          {quote.decisionNote && <span className="text-xs text-zinc-400">"{quote.decisionNote}" · {fmtDate(quote.decidedOn)}</span>}
        </div>

        {/* Version picker */}
        <div className="flex flex-wrap gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 w-fit mb-4">
          {quote.versions.map((v) => (
            <button key={v.version} onClick={() => setSelected(v.version)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${v.version === version.version ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>
              v{v.version}{v.version === quote.currentVersion ? ' (current)' : ''}{v.sentOn ? '' : ' · draft'}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-3 mb-4">
          {[
            ['Valid until', fmtDate(version.validUntil)],
            ['Sent', version.sentOn ? fmtDate(version.sentOn) : 'Not yet — editable'],
            ['Subtotal', fmtCurrency(version.subtotal)],
          ].map(([label, value]) => (
            <div key={label} className="bg-zinc-900 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-zinc-600">{label}</p>
              <p className="text-sm font-semibold text-zinc-200">{value}</p>
            </div>
          ))}
        </div>

        {previous && <VersionDiff prev={previous} curr={version} />}

        <div className="bg-zinc-900 rounded-lg overflow-hidden mb-3">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-800">
                {['Product', 'SKU', 'Qty', 'Unit Price', 'Line Total'].map((h) => (
                  <th key={h} className="px-3 py-2.5 text-left text-[10px] uppercase tracking-wider text-zinc-600 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {version.items.map((i) => (
                <tr key={i.id} className="border-b border-zinc-800 last:border-0">
                  <td className="px-3 py-2.5 text-sm text-zinc-300">{i.productName}</td>
                  <td className="px-3 py-2.5 text-xs font-mono text-zinc-500">{i.sku}</td>
                  <td className="px-3 py-2.5 text-sm text-zinc-400">{i.qty}</td>
                  <td className="px-3 py-2.5 text-sm text-zinc-400">{fmtCurrency(i.unitPrice)}</td>
                  <td className="px-3 py-2.5 text-sm font-semibold text-emerald-400">{fmtCurrency(i.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {version.notes && <p className="text-sm text-zinc-500 italic">"{version.notes}"</p>}
      </Modal>

      {dialog && (
        <ActionDialog kind={dialog} quote={quote} warehouses={warehouses} onClose={() => setDialog(null)}
          onDone={({ salesOrderId }) => { setDialog(null); setSelected(null); refresh(); if (salesOrderId) navigate('/sales'); }} />
      )}
      <Confirm open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={remove}
        title="Delete Quote" message={`Delete draft Q-${quote.id}? Only quotes that were never sent can be deleted.`} confirmLabel="Delete" />
    </>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function Quotes() {
  const { data, loading, error, reload } = useApi('/quotes');
  const { data: customersData } = useApi('/customers');
  const { data: productsData } = useApi('/products');
  const { data: warehousesData } = useApi('/warehouses');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [form, setForm] = useState(null); // null | { quote?: object }

  const quotes = useMemo(() => data ?? [], [data]);
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return quotes.filter((x) =>
      (!statusFilter || x.effectiveStatus === statusFilter) &&
      (!q || `q-${x.id}`.includes(q) || String(x.id).includes(q) || x.customerName.toLowerCase().includes(q)));
  }, [quotes, search, statusFilter]);

  const stats = useMemo(() => {
    const count = (s) => quotes.filter((q) => q.effectiveStatus === s).length;
    const decided = quotes.filter((q) => ['accepted', 'converted', 'declined'].includes(q.effectiveStatus));
    const won = decided.filter((q) => q.effectiveStatus !== 'declined').length;
    return {
      counts: Object.fromEntries(['draft', 'sent', 'expired', 'accepted', 'declined', 'converted'].map((s) => [s, count(s)])),
      pipeline: quotes.filter((q) => q.effectiveStatus === 'sent').reduce((s, q) => s + q.subtotal, 0),
      winRate: decided.length ? Math.round((won / decided.length) * 100) : null,
    };
  }, [quotes]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  const tabs = [
    { value: '', label: 'All', count: quotes.length },
    ...['draft', 'sent', 'expired', 'accepted', 'declined', 'converted'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: stats.counts[s] })),
  ];

  return (
    <div>
      <PageHeader title="Quotes" subtitle="Quote-to-cash: versioned quotes that convert into sales orders"
        actions={<Button onClick={() => setForm({})}><Plus size={14} />New Quote</Button>} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Open Pipeline" value={fmtCurrency(stats.pipeline)} sub={`${stats.counts.sent} sent, awaiting reply`} icon={Send} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
        <StatCard label="Ready to Convert" value={stats.counts.accepted} sub="Accepted quotes" icon={CheckCircle} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Expired" value={stats.counts.expired} sub="Need a revision" icon={XCircle} iconColor="text-orange-400" iconBg="bg-orange-950/60" />
        <StatCard label="Win Rate" value={stats.winRate === null ? '—' : `${stats.winRate}%`} sub="Accepted ÷ decided" icon={FileSignature} iconColor="text-indigo-400" iconBg="bg-indigo-950/60" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs tabs={tabs} active={statusFilter} onChange={setStatusFilter} />
        <SearchBar value={search} onChange={setSearch} placeholder="Search by quote # or customer…" className="w-64" />
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState icon={FileSignature} title="No quotes found" message="Create a quote, send it, and convert it to an order once accepted."
            action={<Button onClick={() => setForm({})}><Plus size={14} />New Quote</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  {['Quote #', 'Customer', 'Version', 'Valid Until', 'Items', 'Subtotal', 'Status', 'Actions'].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-zinc-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((q) => (
                  <tr key={q.id} className="border-b border-zinc-900 last:border-0 hover:bg-zinc-900/40 transition-colors">
                    <td className="px-4 py-3 text-sm font-mono text-indigo-400 font-medium">Q-{q.id}</td>
                    <td className="px-4 py-3 text-sm font-medium text-zinc-200">{q.customerName}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">v{q.currentVersion}</td>
                    <td className={`px-4 py-3 text-sm ${q.effectiveStatus === 'expired' ? 'text-orange-400 font-medium' : 'text-zinc-500'}`}>{fmtDate(q.validUntil)}</td>
                    <td className="px-4 py-3 text-sm text-zinc-500">{q.itemCount}</td>
                    <td className="px-4 py-3 text-sm font-semibold text-emerald-400">{fmtCurrency(q.subtotal)}</td>
                    <td className="px-4 py-3">
                      <Badge status={q.effectiveStatus} />
                      {q.salesOrderId && <span className="ml-2 text-xs font-mono text-zinc-600">SO-{q.salesOrderId}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => setDetailId(q.id)}><Eye size={13} /></Button>
                        <Button variant="ghost" size="sm" onClick={() => openPdf(`/quotes/${q.id}/pdf`)}><FileText size={13} /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {detailId && !form && (
        <QuoteDetail quoteId={detailId} warehouses={warehousesData ?? []} onClose={() => setDetailId(null)} onChanged={reload}
          onEdit={(quote) => setForm({ quote })} />
      )}
      {form && (
        <QuoteForm quote={form.quote} customers={customersData ?? []} products={productsData ?? []}
          onClose={() => setForm(null)}
          onSaved={(saved) => { setForm(null); reload(); setDetailId(saved.id); }} />
      )}
    </div>
  );
}
