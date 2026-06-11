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

export const useAuth = () => useContext(AuthContext);
