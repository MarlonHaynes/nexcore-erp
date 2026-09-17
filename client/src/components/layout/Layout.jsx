import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  LayoutDashboard, Package, ShoppingCart, Truck,
  Users, Building2, Receipt, BarChart3, LogOut, Settings, FileSignature,
} from 'lucide-react';

const NAV = [
  { to:'/',            label:'Dashboard',    icon:LayoutDashboard },
  { to:'/inventory',   label:'Inventory',    icon:Package },
  { to:'/quotes',      label:'Quotes',       icon:FileSignature },
  { to:'/sales',       label:'Sales Orders', icon:ShoppingCart },
  { to:'/purchasing',  label:'Purchasing',   icon:Truck },
  { to:'/customers',   label:'Customers',    icon:Users },
  { to:'/suppliers',   label:'Suppliers',    icon:Building2 },
  { to:'/finance',     label:'Finance',      icon:Receipt },
  { to:'/reports',     label:'Reports',      icon:BarChart3 },
  { to:'/settings',    label:'Settings',     icon:Settings },
];

export default function Layout({ children }) {
  const { session, logout } = useAuth();
  const toast = useToast();

  async function handleLogout() {
    await logout();
    toast.info('You have been signed out.');
  }

  return (
    <div className="flex min-h-screen bg-zinc-950 text-zinc-200">
      {/* Sidebar */}
      <aside className="w-56 min-h-screen bg-zinc-950 border-r border-zinc-900 flex flex-col fixed top-0 left-0 z-40">
        {/* Logo */}
        <div className="px-4 py-4 border-b border-zinc-900">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center shrink-0 shadow-lg shadow-indigo-900/50">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.9"/>
                <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.5"/>
                <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.5"/>
                <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" fill="white" opacity="0.9"/>
              </svg>
            </div>
            <div>
              <p className="text-sm font-bold text-zinc-100 leading-none">NexCore</p>
              <p className="text-[10px] text-zinc-600 mt-0.5 tracking-wider uppercase">ERP System</p>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2 py-3 overflow-y-auto space-y-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-indigo-600/15 text-indigo-400 border border-indigo-600/20'
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={15} strokeWidth={isActive ? 2.25 : 1.75} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* User */}
        <div className="px-2 py-3 border-t border-zinc-900 space-y-1">
          <div className="flex items-center gap-2.5 px-3 py-2">
            <div className="w-7 h-7 rounded-full bg-indigo-600/20 border border-indigo-600/30 flex items-center justify-center shrink-0">
              <span className="text-[10px] font-bold text-indigo-400">{session?.avatar || session?.name?.charAt(0)}</span>
            </div>
            <div className="flex-1 overflow-hidden">
              <p className="text-xs font-medium text-zinc-300 truncate">{session?.name}</p>
              <p className="text-[10px] text-zinc-600 capitalize">{session?.role}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-zinc-600 hover:text-red-400 hover:bg-red-950/30 transition-all"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 ml-56 min-h-screen">
        <div className="max-w-[1400px] mx-auto px-6 py-6">
          {children}
        </div>
      </main>
    </div>
  );
}
