import { createContext, useContext, useState } from 'react';
import { auth } from '../services/db';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => auth.getSession());

  function login(email, password) {
    const result = auth.login(email, password);
    if (result.session) setSession(result.session);
    return result;
  }

  function logout() { auth.logout(); setSession(null); }

  return (
    <AuthContext.Provider value={{ session, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// Exporting the hook beside the provider is the standard context pattern. The
// rule only concerns dev hot-reload (edits here trigger a full page reload).
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
