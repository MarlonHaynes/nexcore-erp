import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button, Input } from '../components/ui/index.jsx';
import { errorMessage } from '../lib/api';

export default function Login() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: 'admin@nexcore.io', password: 'admin123' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  function validate() {
    const e = {};
    if (!form.email) e.email = 'Email is required.';
    else if (!/\S+@\S+\.\S+/.test(form.email)) e.email = 'Enter a valid email address.';
    if (!form.password) e.password = 'Password is required.';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!validate()) return;
    setLoading(true);
    try {
      const user = await login(form.email, form.password);
      toast.success(`Welcome back, ${user.name.split(' ')[0]}!`);
      navigate('/');
    } catch (err) {
      const message = errorMessage(err);
      setErrors({ auth: message });
      toast.error(message);
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4" style={{
      background: 'radial-gradient(ellipse at 50% -20%, #312e8130 0%, #09090b 55%)',
    }}>
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-12 h-12 bg-indigo-600 rounded-xl flex items-center justify-center mb-4 shadow-lg shadow-indigo-900/60">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.9"/>
              <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.5"/>
              <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.5"/>
              <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.9"/>
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-zinc-100">NexCore ERP</h1>
          <p className="text-sm text-zinc-500 mt-1">Enterprise Resource Planning</p>
        </div>

        {/* Card */}
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-6 shadow-2xl">
          <h2 className="text-base font-semibold text-zinc-200 mb-5">Sign in to your account</h2>

          {errors.auth && (
            <div className="bg-red-950/60 border border-red-800 rounded-lg px-3 py-2.5 mb-4 text-xs text-red-400">
              {errors.auth}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Email Address"
              type="email"
              placeholder="you@company.com"
              value={form.email}
              onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
              error={errors.email}
              required
            />
            <Input
              label="Password"
              type="password"
              placeholder="••••••••"
              value={form.password}
              onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
              error={errors.password}
              required
            />
            <Button type="submit" loading={loading} className="w-full justify-center mt-2">
              {loading ? 'Signing in…' : 'Sign In'}
            </Button>
          </form>
        </div>

        {/* Demo creds */}
        <div className="mt-4 bg-zinc-900/60 border border-zinc-800 rounded-lg p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">Demo Credentials</p>
          {[
            { label: 'Admin', email: 'admin@nexcore.io', pass: 'admin123' },
            { label: 'Staff', email: 'jane@nexcore.io',  pass: 'staff123' },
          ].map(c => (
            <button
              key={c.email}
              onClick={() => setForm({ email: c.email, password: c.pass })}
              className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-zinc-800 transition-colors mb-0.5 group"
            >
              <span className="text-[11px] font-semibold text-zinc-500 group-hover:text-zinc-400 mr-2">{c.label}</span>
              <span className="text-xs text-zinc-600 font-mono">{c.email}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
