import { useState } from 'react';
import { api, errorMessage, fieldErrors } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PageHeader, Card, CardHeader, Button, Input, Select, Confirm, PageLoader, LoadError } from '../components/ui/index.jsx';

// The form is a separate component that receives the loaded settings as its
// initial state. That avoids copying server data into state inside an effect.
function SettingsForm({ initial, onSaved }) {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const [settings, setSettings] = useState(initial);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const set = (key, value) => setSettings(s => ({ ...s, [key]: value }));

  async function handleSave() {
    setSaving(true);
    try {
      await api.put('/settings', settings);
      toast.success('Settings saved successfully.');
      setErrors({});
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    try {
      await api.post('/admin/reset-demo');
      window.location.reload();
    } catch (err) {
      toast.error(errorMessage(err));
      setResetting(false);
      setConfirmReset(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      {!isAdmin && (
        <div className="bg-amber-950/40 border border-amber-900 rounded-lg px-4 py-3 text-xs text-amber-400">
          You are signed in as staff. Settings are read-only; ask an administrator to make changes.
        </div>
      )}

      <fieldset disabled={!isAdmin} className="space-y-5">
        {/* Company */}
        <Card>
          <CardHeader title="Company Information" subtitle="Printed on invoices, purchase orders and packing slips" />
          <div className="p-5 grid grid-cols-2 gap-4">
            <Input label="Company Name" value={settings.companyName} onChange={e=>set('companyName', e.target.value)} error={errors.companyName} className="col-span-2" />
            <Input label="Email" type="email" value={settings.companyEmail} onChange={e=>set('companyEmail', e.target.value)} />
            <Input label="Phone" value={settings.companyPhone} onChange={e=>set('companyPhone', e.target.value)} />
            <Input label="Address" value={settings.companyAddress} onChange={e=>set('companyAddress', e.target.value)} className="col-span-2" />
          </div>
        </Card>

        {/* Financial */}
        <Card>
          <CardHeader title="Financial Settings" subtitle="Applied to new invoices; issued invoices keep the rate they were created with" />
          <div className="p-5 grid grid-cols-2 gap-4">
            <Select label="Currency" value={settings.currency} onChange={e=>set('currency', e.target.value)}>
              {['CAD','USD','EUR','GBP','AUD'].map(c=><option key={c} value={c}>{c}</option>)}
            </Select>
            <Input label="Tax Rate (%)" type="number" min="0" max="100" step="0.01" value={settings.taxRate} onChange={e=>set('taxRate', e.target.value)} error={errors.taxRate} />
            <Input label="Default Payment Terms (days)" type="number" min="1" value={settings.defaultPaymentTerms} onChange={e=>set('defaultPaymentTerms', e.target.value)} error={errors.defaultPaymentTerms} />
            <Select label="Fiscal Year Start (Month)" value={settings.fiscalYearStart} onChange={e=>set('fiscalYearStart', e.target.value)}>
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
                  type="button"
                  role="switch"
                  aria-checked={settings[key]}
                  onClick={()=>set(key, !settings[key])}
                  className={`w-10 h-6 rounded-full transition-colors shrink-0 relative disabled:opacity-50 ${settings[key]?'bg-indigo-600':'bg-zinc-700'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${settings[key]?'translate-x-4':''}`}/>
                </button>
              </div>
            ))}
          </div>
        </Card>
      </fieldset>

      {isAdmin && (
        <>
          <Card>
            <CardHeader title="Data Management" subtitle="Reset the shared demo database" />
            <div className="p-5">
              <div className="flex items-center justify-between bg-zinc-900 rounded-lg px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-zinc-300">Reset Demo Data</p>
                  <p className="text-xs text-zinc-600 mt-0.5">Deletes all records and re-creates ~8 months of demo activity, dated relative to today.</p>
                </div>
                <Button variant="danger" size="sm" onClick={()=>setConfirmReset(true)}>Reset Data</Button>
              </div>
            </div>
          </Card>

          <div className="flex justify-end">
            <Button onClick={handleSave} loading={saving} className="px-8">Save Settings</Button>
          </div>
        </>
      )}

      <Confirm open={confirmReset} onClose={()=>setConfirmReset(false)} onConfirm={handleReset} loading={resetting}
        title="Reset all data?"
        message="Every customer, order, invoice and journal entry will be replaced with fresh demo data. This cannot be undone."
        confirmLabel="Reset Everything"
      />
    </div>
  );
}

export default function Settings() {
  const { data, loading, error, reload } = useApi('/settings');

  return (
    <div>
      <PageHeader title="Settings" subtitle="System configuration and preferences" />
      {error && !data ? <LoadError error={error} onRetry={reload} />
        : loading ? <PageLoader />
        : <SettingsForm initial={data} onSaved={reload} />}
    </div>
  );
}
