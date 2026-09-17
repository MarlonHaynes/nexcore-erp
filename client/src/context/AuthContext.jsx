import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // undefined = still checking with the server; null = signed out.
  const [session, setSession] = useState(undefined);

  useEffect(() => {
    // The session cookie is httpOnly, so JS can't inspect it — ask the server
    // who we are instead. A 401 simply means "not signed in".
    api.get('/auth/me')
      .then((res) => setSession(res.data.user))
      .catch(() => setSession(null));

    const onExpired = () => setSession(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  async function login(email, password) {
    const res = await api.post('/auth/login', { email, password });
    setSession(res.data.user);
    return res.data.user;
  }

  async function logout() {
    await api.post('/auth/logout').catch(() => {});
    setSession(null);
  }

  const isAdmin = session?.role === 'admin';

  return (
    <AuthContext.Provider value={{ session, loading: session === undefined, isAdmin, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// Exporting the hook beside the provider is the standard context pattern. The
// rule only concerns dev hot-reload (edits here trigger a full page reload).
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
