import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './state/AuthProvider';
import { PrefsProvider } from './state/PrefsProvider';
import { queryClient } from './lib/queryClient';
import { supabaseConfigured } from './lib/supabase';
import { ConfirmProvider } from './components/ui/dialog';
import { AppShell } from './components/layout/AppShell';
import { Spinner } from './components/ui/misc';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ROUTER_BASENAME } from './lib/paths';

const Login = lazy(() => import('./pages/auth/Login'));
const Signup = lazy(() => import('./pages/auth/Signup'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'));
const AuthCallback = lazy(() => import('./pages/auth/AuthCallback'));
const MfaChallenge = lazy(() => import('./pages/auth/MfaChallenge'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Portfolio = lazy(() => import('./pages/Portfolio'));
const AssetDetail = lazy(() => import('./pages/AssetDetail'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Dividends = lazy(() => import('./pages/Dividends'));
const Contributions = lazy(() => import('./pages/Contributions'));
const FixedIncome = lazy(() => import('./pages/FixedIncome'));
const Performance = lazy(() => import('./pages/Performance'));
const Watchlist = lazy(() => import('./pages/Watchlist'));
const Simulator = lazy(() => import('./pages/Simulator'));
const Goals = lazy(() => import('./pages/Goals'));
const Reports = lazy(() => import('./pages/Reports'));
const Settings = lazy(() => import('./pages/Settings'));
const ImportExport = lazy(() => import('./pages/ImportExport'));
const Notifications = lazy(() => import('./pages/Notifications'));
const More = lazy(() => import('./pages/More'));
const Install = lazy(() => import('./pages/Install'));
const Help = lazy(() => import('./pages/Help'));
const NotFound = lazy(() => import('./pages/NotFound'));

function FullSpinner() {
  return <div className="flex min-h-[50dvh] items-center justify-center"><Spinner className="h-7 w-7" /></div>;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading, needsMfa } = useAuth();
  const location = useLocation();
  if (loading) return <FullSpinner />;
  if (!session) return <Navigate to="/entrar" replace state={{ from: location.pathname }} />;
  if (needsMfa) return <Navigate to="/mfa" replace />;
  return <PrefsProvider>{children}</PrefsProvider>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading, needsMfa } = useAuth();
  if (loading) return <FullSpinner />;
  if (session && !needsMfa) return <Navigate to="/" replace />;
  return <>{children}</>;
}

const S = (el: ReactNode) => <ErrorBoundary><Suspense fallback={<FullSpinner />}>{el}</Suspense></ErrorBoundary>;

const router = createBrowserRouter([
  { path: '/entrar', element: S(<PublicOnly><Login /></PublicOnly>) },
  { path: '/cadastro', element: S(<PublicOnly><Signup /></PublicOnly>) },
  { path: '/esqueci-senha', element: S(<ForgotPassword />) },
  { path: '/redefinir-senha', element: S(<ResetPassword />) },
  { path: '/auth/callback', element: S(<AuthCallback />) },
  { path: '/mfa', element: S(<MfaChallenge />) },
  {
    path: '/',
    element: <RequireAuth><AppShell><Outlet /></AppShell></RequireAuth>,
    children: [
      { index: true, element: S(<Dashboard />) },
      { path: 'carteira', element: S(<Portfolio />) },
      { path: 'carteira/:assetId', element: S(<AssetDetail />) },
      { path: 'movimentacoes', element: S(<Transactions />) },
      { path: 'dividendos', element: S(<Dividends />) },
      { path: 'aportes', element: S(<Contributions />) },
      { path: 'renda-fixa', element: S(<FixedIncome />) },
      { path: 'rentabilidade', element: S(<Performance />) },
      { path: 'watchlist', element: S(<Watchlist />) },
      { path: 'simulador', element: S(<Simulator />) },
      { path: 'metas', element: S(<Goals />) },
      { path: 'relatorios', element: S(<Reports />) },
      { path: 'configuracoes', element: S(<Settings />) },
      { path: 'importar-exportar', element: S(<ImportExport />) },
      { path: 'notificacoes', element: S(<Notifications />) },
      { path: 'mais', element: S(<More />) },
      { path: 'instalar', element: S(<Install />) },
      { path: 'ajuda', element: S(<Help />) },
      { path: '*', element: S(<NotFound />) },
    ],
  },
], { basename: ROUTER_BASENAME });

function MissingConfig() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 p-6 text-fg">
      <h1 className="text-xl font-bold">Configuração pendente</h1>
      <p className="text-sm text-muted">Faltam as chaves do Supabase. No GitHub: <strong>Settings › Secrets and variables › Actions</strong>, crie <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> e rode de novo a ação “Publicar no GitHub Pages”. (Vercel/Netlify: variáveis de ambiente do projeto.) Veja docs/PUBLICAR-GITHUB-PAGES.md.</p>
    </div>
  );
}

export function App() {
  if (!supabaseConfigured) return <MissingConfig />;
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ConfirmProvider>
          <RouterProvider router={router} />
        </ConfirmProvider>
      </AuthProvider>
      <Toaster position="top-center" richColors closeButton toastOptions={{ className: 'rounded-xl' }} offset="calc(env(safe-area-inset-top) + 12px)" />
    </QueryClientProvider>
  );
}
