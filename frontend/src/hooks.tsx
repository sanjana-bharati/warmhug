import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as aws from './aws';
import { Api } from './api';
import type { Me, Profile } from './types';

/** Loads data from the API with loading/error state and a reload function. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const run = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true); setError('');
    try { const d = await load(); if (n === seq.current) setData(d); }
    catch (e: any) { if (n === seq.current) setError(e.message ?? 'Something went wrong'); }
    if (n === seq.current) setLoading(false);
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { data, error, loading, reload: run, setData };
}

interface AuthState {
  status: 'loading' | 'signedOut' | 'signedIn';
  me: Me | null;
  profile: Profile | null;
  isAdmin: boolean;
  error: string;
  refresh: () => Promise<void>;
  signOut: () => void;
}
const AuthCtx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    const s = await aws.session();
    if (!s) { setMe(null); setStatus('signedOut'); return; }
    try { setMe(await Api.me()); setError(''); }
    catch (e: any) { setError(e.message); }
    setStatus('signedIn');
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const signOut = useCallback(() => { aws.signOut(); setMe(null); setStatus('signedOut'); }, []);
  return (
    <AuthCtx.Provider value={{ status, me, profile: me?.profile ?? null, isAdmin: !!me?.isAdmin, error, refresh, signOut }}>
      {children}
    </AuthCtx.Provider>
  );
}

/** Polls the unread notification count while signed in. */
export function useUnread(enabled: boolean) {
  const [unread, setUnread] = useState(0);
  const tick = useCallback(() => { if (enabled) Api.notifications().then(n => setUnread(n.unread)).catch(() => {}); }, [enabled]);
  useEffect(() => {
    tick();
    if (!enabled) return;
    const t = setInterval(() => document.visibilityState === 'visible' && tick(), 60_000);
    return () => clearInterval(t);
  }, [enabled, tick]);
  return { unread, refreshUnread: tick };
}
