import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { clearLocalData } from '@/lib/localData';

interface AuthState {
  session: Session | null;
  user: User | null;
  loading: boolean;
  needsMfa: boolean;
  refreshAal: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState>({
  session: null, user: null, loading: true, needsMfa: false, refreshAal: async () => {}, signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsMfa, setNeedsMfa] = useState(false);

  const refreshAal = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setNeedsMfa(!!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2');
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session) await refreshAal();
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (s) void refreshAal(); else setNeedsMfa(false);
      if (event === 'SIGNED_OUT') void clearLocalData();
    });
    return () => { mounted = false; sub.subscription.unsubscribe(); };
  }, [refreshAal]);

  const signOut = useCallback(async () => {
    await clearLocalData();
    await supabase.auth.signOut({ scope: 'local' });
  }, []);

  return (
    <Ctx.Provider value={{ session, user: session?.user ?? null, loading, needsMfa, refreshAal, signOut }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
