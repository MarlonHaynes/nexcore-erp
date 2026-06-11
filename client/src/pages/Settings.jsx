import { useState, useEffect } from 'react';
import { settingsService } from '../services/db';
import { useToast } from '../context/ToastContext';
import { PageHeader, Card, CardHeader, Button, Input, Select } from '../components/ui/index.jsx';
import { Settings as SettingsIcon, Building2, DollarSign, Bell } from 'lucide-react';

export default function Settings() {
  const toast = useToast();
  const [settings, setSettings] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => { setSettings(settingsService.get()); }, []);

  const f = k => e => setSettings(s=>({...s,[k]:e.type==='checkbox'?e.checked:e.target.value}));

  async function handleSave() {
    setSaving(true);
    await new Promise(r=>setTimeout(r,400));
    settingsService.update(settings);
    toast.success('Settings saved successfully.');
    setSaving(false);
  }

  return (
    <div>
      <PageHeader title="Settings" subtitle="System configuration and preferences" />

      <div className="max-w-2xl space-y-5">
        {/* Company */}
        <Card>
          <CardHeader title="Company Information" subtitle="Your organization details" />
          <div className="p-5 grid grid-cols-2 gap-4">
            <Input label="Company Name" value={settings.companyName||''} onChange={e=>setSettings(s=>({...s,companyName:e.target.value}))} className="col-span-2" />
            <Input label="Email" type="email" value={settings.companyEmail||''} onChange={e=>setSettings(s=>({...s,companyEmail:e.target.value}))} />
            <Input label="Phone" value={settings.companyPhone||''} onChange={e=>setSettings(s=>({...s,companyPhone:e.target.value}))} />
            <Input label="Address" value={settings.companyAddress||''} onChange={e=>setSettings(s=>({...s,companyAddress:e.target.value}))} className="col-span-2" />
          </div>
        </Card>

        {/* Financial */}
        <Card>
          <CardHeader title="Financial Settings" subtitle="Currency, tax, and payment defaults" />
          <div className="p-5 grid grid-cols-2 gap-4">
            <Select label="Currency" value={settings.currency||'CAD'} onChange={e=>setSettings(s=>({...s,currency:e.target.value}))}>
              {['CAD','USD','EUR','GBP','AUD'].map(c=><option key={c} value={c}>{c}</option>)}
            </Select>
            <Input label="Tax Rate (%)" type="number" min="0" max="100" value={settings.taxRate||''} onChange={e=>setSettings(s=>({...s,taxRate:+e.target.value}))} />
            <Input label="Default Payment Terms (days)" type="number" min="1" value={settings.defaultPaymentTerms||30} onChange={e=>setSettings(s=>({...s,defaultPaymentTerms:+e.target.value}))} />
            <Select label="Fiscal Year Start (Month)" value={settings.fiscalYearStart||'01'} onChange={e=>setSettings(s=>({...s,fiscalYearStart:e.target.value}))}>
              {[['01','January'],['02','February'],['03','March'],['04','April'],['07','July'],['10','October']].map(([v,l])=><option key={v} value={v}>{l}</option>)}
            </Select>
          </div>
        </Card>

        {/* Notifications */}
        <Card>
          <CardHeader title="Alerts & Notifications" />
          <div className="p-5 space-y-4">
            {[
              { key:'lowStockAlert',       label:'Low Stock Alerts',       desc:'Show dashboard alerts when products are below minimum stock level.' },
              { key:'emailNotifications',  label:'Email Notifications',    desc:'Send email alerts for overdue invoices and low stock. (UI demo only)' },
            ].map(({ key, label, desc }) => (
              <div key={key} className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-zinc-300">{label}</p>
                  <p className="text-xs text-zinc-600 mt-0.5">{desc}</p>
                </div>
                <button
                  onClick={()=>setSettings(s=>({...s,[key]:!s[key]}))}
                  className={`w-10 h-6 rounded-full transition-colors shrink-0 relative ${settings[key]?'bg-indigo-600':'bg-zinc-700'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${settings[key]?'translate-x-4':''}`}/>
                </button>
              </div>
            ))}
          </div>
        </Card>

        {/* Data */}
        <Card>
          <CardHeader title="Data Management" subtitle="Reset or clear application data" />
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between bg-zinc-900 rounded-lg px-4 py-3">
              <div>
                <p className="text-sm font-medium text-zinc-300">Reset Demo Data</p>
                <p className="text-xs text-zinc-600 mt-0.5">Clear all data and reload the default seed data.</p>
              </div>
              <Button variant="danger" size="sm" onClick={()=>{
                if (confirm('Reset all data to demo defaults? This cannot be undone.')) {
                  Object.keys(localStorage).filter(k=>k.startsWith('nc_')).forEach(k=>localStorage.removeItem(k));
                  window.location.reload();
                }
              }}>
                Reset Data
              </Button>
            </div>
          </div>
        </Card>

        <div className="flex justify-end">
          <Button onClick={handleSave} loading={saving} className="px-8">Save Settings</Button>
        </div>
      </div>
    </div>
  );
}
