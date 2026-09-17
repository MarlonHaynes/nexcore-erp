import { useState, useMemo } from 'react';
import { api, errorMessage, fieldErrors } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { fmtCurrency, fmtNumber } from '../utils/format';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Card, StatCard, Badge, Button, Input, Select, Textarea,
  SearchBar, FilterPill, Modal, Confirm, EmptyState, Table, PageLoader, LoadError,
} from '../components/ui/index.jsx';
import { Plus, Package, Edit2, Trash2, AlertTriangle, TrendingUp } from 'lucide-react';

const EMPTY = { name:'', sku:'', category:'', price:'', cost:'', stock:'0', minStock:'', supplierId:'', description:'', barcode:'' };

function validate(form) {
  const e = {};
  if (!form.name.trim())    e.name = 'Product name is required.';
  if (!form.sku.trim())     e.sku  = 'SKU is required.';
  if (!form.category.trim())e.category = 'Category is required.';
  if (form.price === '' || isNaN(form.price) || +form.price < 0)    e.price = 'Enter a valid price.';
  if (form.cost === ''  || isNaN(form.cost)  || +form.cost  < 0)    e.cost  = 'Enter a valid cost.';
  if (form.stock === '' || isNaN(form.stock) || +form.stock < 0)  e.stock    = 'Enter stock quantity.';
  if (form.minStock === '' || isNaN(form.minStock) || +form.minStock < 0) e.minStock = 'Enter minimum stock.';
  return e;
}

export default function Inventory() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/products');
  const { data: suppliersData } = useApi('/suppliers');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const products = useMemo(() => data ?? [], [data]);
  const suppliers = suppliersData ?? [];
  const categories = useMemo(() => [...new Set(products.map(p => p.category))].sort(), [products]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return products.filter(p =>
      (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) &&
      (!catFilter || p.category === catFilter) &&
      (stockFilter !== 'low' || p.stock <= p.minStock));
  }, [products, search, catFilter, stockFilter]);

  const stats = useMemo(() => ({
    total: products.length,
    // Display-only aggregate; the authoritative valuation is computed in SQL
    // (Reports → inventory valuation, reconciled to the GL).
    value: products.reduce((s,p)=>s+p.stock*p.cost,0),
    lowStock: products.filter(p=>p.stock<=p.minStock).length,
  }), [products]);

  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (loading) return <PageLoader />;

  function openNew() { setEditing(null); setForm(EMPTY); setErrors({}); setModal(true); }
  function openEdit(p) {
    setEditing(p.id);
    setForm({ name:p.name, sku:p.sku, category:p.category, price:String(p.price), cost:String(p.cost),
      stock:String(p.stock), minStock:String(p.minStock), supplierId:p.supplierId ? String(p.supplierId) : '',
      description:p.description||'', barcode:p.barcode||'' });
    setErrors({});
    setModal(true);
  }

  async function handleSave() {
    const e = validate(form);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    const body = { ...form, supplierId: form.supplierId ? +form.supplierId : null };
    try {
      if (editing) {
        await api.put(`/products/${editing}`, body);
        toast.success('Product updated successfully.');
      } else {
        await api.post('/products', body);
        toast.success('Product added to inventory.');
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
      await api.delete(`/products/${target.id}`);
      toast.success(`${target.name} has been removed.`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const f = (k) => e => setForm(f=>({...f,[k]:e.target.value}));
  const stockLocked = !isAdmin;

  const columns = [
    { key:'name',     label:'Product',   render:p=>(
      <div>
        <p className="font-medium text-zinc-200">{p.name}</p>
        <p className="text-xs text-zinc-600 font-mono mt-0.5">{p.sku}</p>
      </div>
    )},
    { key:'category', label:'Category',  render:p=><span className="text-xs text-zinc-400 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded">{p.category}</span> },
    { key:'price',    label:'Price',     render:p=><span className="font-medium text-emerald-400">{fmtCurrency(p.price)}</span> },
    { key:'cost',     label:'Cost',      render:p=><span className="text-zinc-500">{fmtCurrency(p.cost)}</span> },
    { key:'margin',   label:'Margin',    render:p=>{
      const m = p.price > 0 ? ((p.price-p.cost)/p.price*100).toFixed(0) : 0;
      return <span className={m>=30?'text-emerald-400':m>=15?'text-amber-400':'text-red-400'}>{m}%</span>;
    }},
    { key:'stock',    label:'Stock',     render:p=>(
      <span className={`font-bold ${p.stock<=p.minStock?'text-red-400':p.stock<=p.minStock*2?'text-amber-400':'text-zinc-300'}`}>
        {fmtNumber(p.stock)}
      </span>
    )},
    { key:'minStock', label:'Min',       render:p=><span className="text-zinc-600">{p.minStock}</span> },
    { key:'status',   label:'Status',    render:p=><Badge status={p.stock<=p.minStock?'low':'ok'} label={p.stock<=p.minStock?'Low Stock':'In Stock'} /> },
    { key:'supplier', label:'Supplier',  render:p=><span className="text-xs text-zinc-500">{p.supplierName||'—'}</span> },
    { key:'actions',  label:'',          tdClass:'text-right', render:p=>(
      <div className="flex items-center justify-end gap-1">
        <Button variant="ghost" size="sm" onClick={e=>{e.stopPropagation();openEdit(p)}}><Edit2 size={13}/></Button>
        {isAdmin && <Button variant="danger" size="sm" onClick={e=>{e.stopPropagation();setDeleteTarget(p)}}><Trash2 size={13}/></Button>}
      </div>
    )},
  ];

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${stats.total} products · ${stats.lowStock} low stock`}
        actions={<Button onClick={openNew}><Plus size={14}/>Add Product</Button>}
      />

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Products" value={fmtNumber(stats.total)} icon={Package} iconColor="text-indigo-400" iconBg="bg-indigo-950/60" />
        <StatCard label="Inventory Value" value={fmtCurrency(stats.value)} sub="At cost" icon={TrendingUp} iconColor="text-emerald-400" iconBg="bg-emerald-950/60" />
        <StatCard label="Low Stock" value={stats.lowStock} sub="Need restocking" icon={AlertTriangle} iconColor="text-red-400" iconBg="bg-red-950/60" />
        <StatCard label="Categories" value={categories.length} icon={Package} iconColor="text-amber-400" iconBg="bg-amber-950/60" />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Search products, SKU…" className="w-72" />
        <div className="flex gap-2 flex-wrap">
          <FilterPill label="All" active={!catFilter} onClick={()=>setCatFilter('')} />
          {categories.map(c=>(
            <FilterPill key={c} label={c} active={catFilter===c} onClick={()=>setCatFilter(catFilter===c?'':c)} />
          ))}
        </div>
        <FilterPill label="⚠ Low Stock" active={stockFilter==='low'} onClick={()=>setStockFilter(stockFilter==='low' ? '' : 'low')} />
      </div>

      {/* Table */}
      <Card>
        <Table
          columns={columns}
          data={filtered}
          emptyState={
            <EmptyState icon={Package} title="No products found" message="Try adjusting your search or filters."
              action={!search&&!catFilter&&<Button onClick={openNew}><Plus size={14}/>Add first product</Button>}
            />
          }
        />
      </Card>

      {/* Add/Edit Modal */}
      <Modal
        open={modal}
        onClose={()=>setModal(false)}
        title={editing ? 'Edit Product' : 'Add Product'}
        subtitle={editing ? 'Update product details and pricing.' : 'Add a new product to inventory.'}
        maxWidth="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={()=>setModal(false)}>Cancel</Button>
            <Button onClick={handleSave} loading={saving}>{editing?'Save Changes':'Add Product'}</Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Product Name" required value={form.name} onChange={f('name')} error={errors.name} placeholder="e.g. Industrial Sensor Module" className="sm:col-span-2" />
          <Input label="SKU" required value={form.sku} onChange={f('sku')} error={errors.sku} placeholder="e.g. ISM-001" />
          <Input label="Category" required value={form.category} onChange={f('category')} error={errors.category} placeholder="e.g. Electronics" hint="Type a category or pick an existing one." />
          <Input label="Sale Price (CAD)" required type="number" min="0" step="0.01" value={form.price} onChange={f('price')} error={errors.price} placeholder="0.00" />
          <Input label="Cost Price (CAD)" required type="number" min="0" step="0.01" value={form.cost} onChange={f('cost')} error={errors.cost} placeholder="0.00" />
          {form.price && form.cost && +form.price > 0 && +form.cost > 0 && (
            <div className="sm:col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2">
              <p className="text-xs text-zinc-500">
                Gross margin: <span className="text-emerald-400 font-semibold">{(((+form.price-+form.cost)/+form.price)*100).toFixed(1)}%</span>
                {' '}· Markup: <span className="text-indigo-400 font-semibold">{(((+form.price-+form.cost)/+form.cost)*100).toFixed(1)}%</span>
              </p>
            </div>
          )}
          <Input label="Stock Quantity" required type="number" min="0" value={form.stock} onChange={f('stock')} error={errors.stock} placeholder="0"
            disabled={stockLocked}
            hint={stockLocked ? 'Only admins can adjust stock. Use purchase orders to receive stock.' : 'Changing this posts an inventory adjustment to the ledger.'} />
          <Input label="Minimum Stock" required type="number" min="0" value={form.minStock} onChange={f('minStock')} error={errors.minStock} placeholder="0" hint="Alert threshold for low stock." />
          <Select label="Supplier" value={form.supplierId} onChange={f('supplierId')}>
            <option value="">— No supplier —</option>
            {suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Input label="Barcode / UPC" value={form.barcode} onChange={f('barcode')} placeholder="Optional" />
          <Textarea label="Description" value={form.description} onChange={f('description')} placeholder="Optional product description" className="sm:col-span-2" />
        </div>
      </Modal>

      {/* Delete Confirm */}
      <Confirm
        open={!!deleteTarget}
        onClose={()=>setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Product"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Products used on orders or with stock on hand cannot be deleted.`}
        confirmLabel="Delete Product"
      />
    </div>
  );
}
