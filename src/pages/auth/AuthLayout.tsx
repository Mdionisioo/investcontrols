import type { ReactNode } from 'react';
import { appPath } from '@/lib/paths';

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-app px-4 pt-safe pb-safe">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-gradient-to-br from-brand-500/25 via-sky-500/10 to-transparent blur-3xl" aria-hidden />
      <div className="relative w-full max-w-sm py-10">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={appPath('favicon.svg')} alt="" className="mb-4 h-14 w-14 rounded-2xl shadow-lg shadow-brand-900/30" />
          <h1 className="text-2xl font-bold tracking-tight text-fg">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
        <div className="rounded-[1.5rem] border border-app bg-elevated p-5 shadow-xl shadow-navy-900/5">{children}</div>
        {footer && <div className="mt-5 text-center text-sm text-muted">{footer}</div>}
      </div>
    </div>
  );
}

export function GoogleButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={loading}
      className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-app bg-elevated text-sm font-semibold text-fg hover:bg-muted disabled:opacity-60">
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.8-5.4 3.8-3.3 0-5.9-2.7-5.9-6s2.6-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"/></svg>
      Continuar com Google
    </button>
  );
}

export const googleEnabled = import.meta.env.VITE_ENABLE_GOOGLE_LOGIN === 'true';
