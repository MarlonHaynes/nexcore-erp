import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import Layout from './components/layout/Layout';
import Login    from './pages/Login';
import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import SalesOrders from './pages/SalesOrders';
import Purchasing from './pages/Purchasing';
import Customers from './pages/Customers';
import Suppliers from './pages/Suppliers';
import Finance   from './pages/Finance';
import Reports   from './pages/Reports';
import Settings  from './pages/Settings';
import Quotes    from './pages/Quotes';
import { Spinner } from './components/ui/index.jsx';

function Guard({ children }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

function AppRoutes() {
  const { session, loading } = useAuth();
  // Wait for /auth/me before routing, otherwise a signed-in user would be
  // bounced to /login for a split second on every page refresh.
  if (loading) {
    return <div className="min-h-screen bg-zinc-950 flex items-center justify-center"><Spinner size={24} /></div>;
  }
  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/"          element={<Guard><Dashboard /></Guard>} />
      <Route path="/inventory" element={<Guard><Inventory /></Guard>} />
      <Route path="/quotes"    element={<Guard><Quotes /></Guard>} />
      <Route path="/sales"     element={<Guard><SalesOrders /></Guard>} />
      <Route path="/purchasing"element={<Guard><Purchasing /></Guard>} />
      <Route path="/customers" element={<Guard><Customers /></Guard>} />
      <Route path="/suppliers" element={<Guard><Suppliers /></Guard>} />
      <Route path="/finance"   element={<Guard><Finance /></Guard>} />
      <Route path="/reports"   element={<Guard><Reports /></Guard>} />
      <Route path="/settings"  element={<Guard><Settings /></Guard>} />
      <Route path="*"          element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
