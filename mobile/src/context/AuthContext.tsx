import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ServiceResult, User } from '../types';
import * as authService from '../services/authService';
import { getGoogleIdToken } from '../services/googleAuth';
import { setUnauthorizedHandler } from '../services/api';

// 'loading' only while the saved session is read at start-up.
type Status = 'loading' | 'signedOut' | 'signedIn';

type AuthContextType = {
  status: Status;
  user: User | null;
  login: (email: string, password: string) => Promise<ServiceResult<User>>;
  register: (input: authService.RegisterInput) => Promise<ServiceResult<User>>;
  // `cancelled` is true when the user closed Google's account picker (not an error).
  loginWithGoogle: () => Promise<ServiceResult<User> | { ok: false; cancelled: true; error: '' }>;
  updateProfile: (update: authService.ProfileUpdate) => Promise<ServiceResult<User>>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);

  // Shared by email, register and Google login: a successful result signs the user in.
  const signIn = useCallback((result: ServiceResult<User>) => {
    if (result.ok) {
      setUser(result.data);
      setStatus('signedIn');
    }
    return result;
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    setUser(null);
    setStatus('signedOut');
  }, []);

  // Stay logged in: open the app at once with the saved user (works offline, so SOS is
  // always reachable), then refresh the profile from the server in the background.
  useEffect(() => {
    setUnauthorizedHandler(() => void logout());
    (async () => {
      const saved = await authService.getSavedSession();
      if (!saved) {
        setStatus('signedOut');
        return;
      }
      setUser(saved);
      setStatus('signedIn');
      const fresh = await authService.fetchProfile();
      // A 401 already logged the user out through the handler above; other errors
      // (e.g. no internet) keep the saved session.
      if (fresh.ok) setUser(fresh.data);
    })();
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const value = useMemo<AuthContextType>(
    () => ({
      status,
      user,
      logout,
      login: async (email, password) => signIn(await authService.login(email, password)),
      register: async input => signIn(await authService.register(input)),
      loginWithGoogle: async () => {
        const token = await getGoogleIdToken();
        if (!token.ok) return token;
        return signIn(await authService.loginWithGoogle(token.data));
      },
      updateProfile: async update => {
        const result = await authService.updateProfile(update);
        if (result.ok) setUser(result.data);
        return result;
      },
    }),
    [status, user, logout, signIn]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
