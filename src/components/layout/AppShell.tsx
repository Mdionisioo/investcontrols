import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Link, Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bell, Eye, EyeOff, LogOut, Moon, RefreshCw, Sun, WifiOff, ChevronDown, Check } from 'lucide-react';
import { useAuth } from '@/state/AuthProvider';
import { usePrefs } from '@/state/PrefsProvider';
import { useNotifications, usePortfolios } from '@/data/queries';
import { callFunction } from '@/lib/functions';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { Menu } from '@/components/ui/menu';
import { MORE_ICON, MORE_NAV, PRIMARY_NAV } from './nav';
import { useOnline } from '@/lib/useOnline';
import { appPath } from '@/lib/paths';

function Logo({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn('flex items-center gap-2', className)} aria-label="InvestControl — início">
      <img src={appPath('favicon.svg')} alt="" className="h-8 w-8 rounded-[10px]" />
      <span className="text-[15px] font-bold tracking-tight text-fg">Invest<span className="text-brand-600 dark:text-brand-400">Control</span></span>
    </Link>
  );
}

export function useRefreshQuotes() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await callFunction<{ refreshed: { provider: string; ok: number; failed: number; skipped: string | null; errors: string[] }[]; up_to_date: number; market_open: boolean }>('refresh-now', { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['quotes'] });
      const ok = r.refreshed.reduce((s, x) => s + x.ok, 0);
      const failed = r.refreshed.reduce((s, x) => s + x.failed, 0);
      const skipped = r.refreshed.filter((x) => x.skipped).map((x) => x.skipped);
      if (ok === 0 && failed === 0 && !skipped.length) toast.success('Cotações já estão atualizadas (cache compartilhado).');
      else if (failed > 0 || skipped.length) toast.warning(`${ok} cotação(ões) atualizada(s); ${failed} falha(s).`, { description: [...skipped, ...r.refreshed.flatMap((x) => x.errors)].slice(0, 3).join(' · ') });
      else toast.success(`${ok} cotação(ões) atualizada(s).`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

function PortfolioSwitcher() {
  const { portfolioId, setPortfolioId } = usePrefs();
  const { data } = usePortfolios();
  const list = (data ?? []).filter((p) => !p.archived);
  const current = list.find((p) => p.id === portfolioId);
  if (list.length <= 1) return <span className="truncate text-sm font-semibold text-fg">{current?.name ?? 'Carteira'}</span>;
  return (
    <Menu align="start" trigger={
      <button className="flex min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 text-sm font-semibold text-fg hover:bg-muted" aria-label="Trocar de carteira">
        <span className="truncate">{current?.name ?? 'Carteira'}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted" />
      </button>}
      items={list.map((p) => ({ label: p.name, icon: p.id === portfolioId ? <Check className="h-4 w-4 text-brand-500" /> : <span className="w-4" />, onSelect: () => setPortfolioId(p.id) }))} />
  );
}

function TopActions() {
  const { hideValues, toggleHideValues, theme, setTheme } = usePrefs();
  const { signOut, user } = useAuth();
  const { run, busy } = useRefreshQuotes();
  const notifications = useNotifications();
  const unread = (notifications.data ?? []).filter((n) => !n.read_at).length;
  const isDark = document.documentElement.classList.contains('dark');
  const btn = 'relative rounded-xl p-2.5 text-muted hover:bg-muted hover:text-fg';
  return (
    <div className="flex items-center gap-0.5">
      <button className={btn} onClick={run} disabled={busy} aria-label="Atualizar cotações" title="Atualizar cotações">
        <RefreshCw className={cn('h-5 w-5', busy && 'animate-spin')} />
      </button>
      <button className={btn} onClick={toggleHideValues} aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'} aria-pressed={hideValues} title={hideValues ? 'Mostrar valores' : 'Ocultar valores'}>
        {hideValues ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
      <Link to="/notificacoes" className={btn} aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ''}`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
      </Link>
      <Menu trigger={<button className={cn(btn, 'hidden sm:inline-flex')} aria-label="Menu da conta"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-500/15 text-[11px] font-bold text-brand-700 dark:text-brand-300">{(user?.email ?? '?')[0].toUpperCase()}</span></button>}
        items={[
          { label: theme === 'system' ? 'Tema: automático' : isDark ? 'Tema claro' : 'Tema escuro', icon: isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />, onSelect: () => setTheme(isDark ? 'light' : 'dark') },
          { label: 'Configurações', onSelect: () => { window.location.href = appPath('configuracoes'); } },
          'separator',
          { label: 'Sair', icon: <LogOut className="h-4 w-4" />, destructive: true, onSelect: () => void signOut() },
        ]} />
    </div>
  );
}

function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="flex items-center justify-center gap-2 bg-amber-500 px-4 py-1.5 text-center text-xs font-semibold text-navy-950" role="status">
      <WifiOff className="h-3.5 w-3.5" /> Sem conexão — exibindo os últimos dados disponíveis. Alterações serão enviadas quando a conexão voltar.
    </div>
  );
}

/** Ao abrir o app (uma vez por sessão), pede ao servidor que atualize as cotações vencidas. */
function useRefreshOnOpen() {
  const qc = useQueryClient();
  const online = useOnline();
  useEffect(() => {
    if (!online) return;
    try { if (sessionStorage.getItem('ic-opened-refresh')) return; sessionStorage.setItem('ic-opened-refresh', '1'); } catch { /* modo privado */ }
    const t = setTimeout(() => {
      callFunction('refresh-now', { method: 'POST', body: {} })
        .then(() => qc.invalidateQueries({ queryKey: ['quotes'] }))
        .catch(() => { /* intervalo mínimo ou sem conexão: os dados atuais continuam sinalizados */ });
    }, 1500);
    return () => clearTimeout(t);
  }, [online, qc]);
}

export function AppShell({ children }: { children?: ReactNode }) {
  const location = useLocation();
  useRefreshOnOpen();
  useEffect(() => { window.scrollTo({ top: 0 }); }, [location.pathname]);
  const moreActive = MORE_NAV.some((n) => location.pathname.startsWith(n.to)) || location.pathname === '/mais';
  return (
    <div className="min-h-dvh bg-app lg:flex">
      {/* Menu lateral (computador) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-app bg-elevated lg:flex">
        <div className="px-5 py-5"><Logo /></div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4" aria-label="Navegação principal">
          {PRIMARY_NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition', isActive ? 'bg-brand-500/12 text-brand-700 dark:text-brand-300' : 'text-muted hover:bg-muted hover:text-fg')}>
              <n.icon className="h-[18px] w-[18px]" />{n.label}
            </NavLink>
          ))}
          <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted/80">Mais</p>
          {MORE_NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition', isActive ? 'bg-brand-500/12 text-brand-700 dark:text-brand-300' : 'text-muted hover:bg-muted hover:text-fg')}>
              <n.icon className="h-[18px] w-[18px]" />{n.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 border-b border-app pt-safe">
          <OfflineBanner />
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <Logo className="lg:hidden [&>span]:hidden sm:[&>span]:inline" />
              <PortfolioSwitcher />
            </div>
            <TopActions />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-4 sm:pt-6 lg:px-6 lg:pb-10">
          {children ?? <Outlet />}
        </main>

        {/* Menu inferior fixo (celular) */}
        <nav className="glass fixed inset-x-0 bottom-0 z-40 border-t border-app pb-safe lg:hidden" aria-label="Navegação principal">
          <div className="mx-auto grid max-w-lg grid-cols-5">
            {PRIMARY_NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[10.5px] font-semibold transition', isActive ? 'text-brand-600 dark:text-brand-400' : 'text-muted')}>
                <n.icon className="h-[22px] w-[22px]" />{n.label}
              </NavLink>
            ))}
            <NavLink to="/mais" className={cn('flex flex-col items-center gap-0.5 py-2 text-[10.5px] font-semibold', moreActive ? 'text-brand-600 dark:text-brand-400' : 'text-muted')}>
              <MORE_ICON className="h-[22px] w-[22px]" />Mais
            </NavLink>
          </div>
        </nav>
      </div>
    </div>
  );
}
