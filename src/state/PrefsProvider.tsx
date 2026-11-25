import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { persistQueryClient } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { del, get, set } from 'idb-keyval';
import { useAuth } from './AuthProvider';
import { usePortfolios, useSettings, useUpdateSettings } from '@/data/queries';
import { OFFLINE_STORE } from '@/lib/localData';

type Theme = 'light' | 'dark' | 'system';

interface Prefs {
  theme: Theme;
  setTheme: (t: Theme) => void;
  hideValues: boolean;
  toggleHideValues: () => void;
  portfolioId: string | null;
  setPortfolioId: (id: string) => void;
}

const Ctx = createContext<Prefs>({
  theme: 'system', setTheme: () => {}, hideValues: false, toggleHideValues: () => {}, portfolioId: null, setPortfolioId: () => {},
});

function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]:not([media])')?.setAttribute('content', dark ? '#05080f' : '#f6f8fb');
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const settings = useSettings();
  const portfolios = usePortfolios();
  const update = useUpdateSettings();
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem('ic-theme') as Theme) || 'system');
  const [hideValues, setHide] = useState<boolean>(() => localStorage.getItem('ic-hide') === '1');
  const [portfolioId, setPid] = useState<string | null>(() => localStorage.getItem('ic-portfolio'));

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => theme === 'system' && applyTheme('system');
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [theme]);

  // sincroniza preferências salvas na conta
  useEffect(() => {
    if (!settings.data) return;
    setThemeState(settings.data.theme as Theme);
    localStorage.setItem('ic-theme', settings.data.theme);
    setHide(settings.data.hide_values);
  }, [settings.data]);

  // carteira atual: a escolhida, senão a padrão
  useEffect(() => {
    const list = portfolios.data ?? [];
    if (!list.length) return;
    if (!portfolioId || !list.some((p) => p.id === portfolioId)) {
      const def = list.find((p) => p.id === settings.data?.default_portfolio_id) ?? list.find((p) => p.is_default) ?? list[0];
      setPid(def.id);
      localStorage.setItem('ic-portfolio', def.id);
    }
  }, [portfolios.data, portfolioId, settings.data?.default_portfolio_id]);

  // cache offline opcional (somente se habilitado pelo usuário)
  const offline = !!settings.data?.offline_cache_enabled;
  useEffect(() => {
    if (!user) return;
    const key = `ic-cache-${user.id}`;
    if (!offline) { void del(key, OFFLINE_STORE); return; }
    const persister = createAsyncStoragePersister({
      storage: { getItem: (k) => get(k, OFFLINE_STORE), setItem: (k, v) => set(k, v, OFFLINE_STORE), removeItem: (k) => del(k, OFFLINE_STORE) },
      key,
    });
    const [unsubscribe] = persistQueryClient({ queryClient: qc, persister, maxAge: 7 * 24 * 3600 * 1000, buster: 'v1' });
    return () => unsubscribe();
  }, [offline, user, qc]);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    localStorage.setItem('ic-theme', t);
    if (user) update.mutate({ theme: t });
  }, [user, update]);

  const toggleHideValues = useCallback(() => {
    setHide((h) => {
      const v = !h;
      localStorage.setItem('ic-hide', v ? '1' : '0');
      if (user) update.mutate({ hide_values: v });
      return v;
    });
  }, [user, update]);

  const setPortfolioId = useCallback((id: string) => {
    setPid(id);
    localStorage.setItem('ic-portfolio', id);
  }, []);

  const value = useMemo(() => ({ theme, setTheme, hideValues, toggleHideValues, portfolioId, setPortfolioId }),
    [theme, setTheme, hideValues, toggleHideValues, portfolioId, setPortfolioId]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePrefs = () => useContext(Ctx);
