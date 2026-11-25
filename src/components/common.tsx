// Componentes compartilhados do app: valores com privacidade, selo de cotação, logotipo, cabeçalho de página.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CircleAlert, Clock, WifiOff, Zap } from 'lucide-react';
import { usePrefs } from '@/state/PrefsProvider';
import { formatBRL, formatDateTime, formatPct, signClass } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge } from './ui/misc';
import type { QuoteHealth } from '@domain/quoteStatus.ts';
import type { Asset, Quote } from '@/data/types';

export function Money({ value, signed, compact, className, colored }: { value: number | null | undefined; signed?: boolean; compact?: boolean; className?: string; colored?: boolean }) {
  const { hideValues } = usePrefs();
  return <span className={cn('tabular', colored && !hideValues && signClass(value), className)}>{formatBRL(value, { hidden: hideValues, signed, compact })}</span>;
}

export function Pct({ value, signed = true, className, colored = true, digits }: { value: number | null | undefined; signed?: boolean; className?: string; colored?: boolean; digits?: number }) {
  return <span className={cn('tabular', colored && signClass(value), className)}>{formatPct(value, { signed, digits })}</span>;
}

export function QuoteBadge({ health, quote, compact }: { health: QuoteHealth; quote?: Quote | null; compact?: boolean }) {
  const tone = health.freshness === 'live' ? 'gain' : health.freshness === 'delayed' || health.freshness === 'closed' ? 'neutral' : health.freshness === 'stale' ? 'warn' : 'loss';
  const Icon = health.freshness === 'live' ? Zap : health.freshness === 'unavailable' || health.freshness === 'error' ? CircleAlert : health.freshness === 'stale' ? WifiOff : Clock;
  const title = [health.detail, quote?.quote_time ? `Horário da cotação: ${formatDateTime(quote.quote_time)}` : null, quote?.source ? `Fonte: ${quote.source}` : null, quote?.fetched_at ? `Atualizada em ${formatDateTime(quote.fetched_at)}` : null].filter(Boolean).join(' · ');
  return (
    <Badge tone={tone} title={title} aria-label={`${health.label}. ${title}`}>
      <Icon className="h-3 w-3" aria-hidden />{compact ? null : health.label}
    </Badge>
  );
}

export function AssetLogo({ asset, size = 36 }: { asset: Pick<Asset, 'ticker' | 'logo_url' | 'kind'>; size?: number }) {
  const initials = asset.ticker.replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase();
  const palette: Record<string, string> = {
    stock: 'from-emerald-500 to-teal-600', fii: 'from-sky-500 to-blue-600', fiagro: 'from-lime-500 to-green-600',
    crypto: 'from-amber-400 to-orange-500', treasury: 'from-violet-500 to-purple-600', fixed_income: 'from-indigo-500 to-navy-600',
    etf: 'from-cyan-500 to-sky-600', bdr: 'from-pink-500 to-rose-600', international: 'from-orange-500 to-red-500',
  };
  return (
    <span className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br text-[10px] font-bold text-white', palette[asset.kind] ?? 'from-slate-500 to-slate-700')}
      style={{ width: size, height: size }} aria-hidden>
      {initials}
      {asset.logo_url && !asset.logo_url.endsWith('BRAPI.svg') && (
        <img src={asset.logo_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full bg-white object-contain p-1"
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
      )}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        {back && <Link to={back} className="-ml-1 rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Voltar"><ArrowLeft className="h-5 w-5" /></Link>}
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight text-fg sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs text-muted sm:text-sm">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({ label, value, sub, className, icon }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <div className={cn('rounded-2xl border border-app bg-elevated p-3.5 sm:p-4', className)}>
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">{icon}{label}</div>
      <div className="mt-1 text-lg font-bold text-fg sm:text-xl">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export const KIND_LABEL: Record<string, string> = {
  stock: 'Ação', fii: 'FII', fiagro: 'FIAGRO', etf: 'ETF', bdr: 'BDR', crypto: 'Cripto', treasury: 'Tesouro Direto',
  fixed_income: 'Renda fixa', international: 'Internacional', index: 'Índice', other: 'Outro',
};

export const TX_LABEL: Record<string, string> = {
  buy: 'Compra', sell: 'Venda', deposit: 'Aporte (caixa)', withdrawal: 'Saque', transfer: 'Transferência', bonus: 'Bonificação',
  split: 'Desdobramento', reverse_split: 'Grupamento', amortization: 'Amortização', redemption: 'Resgate',
  opening_balance: 'Saldo inicial', dividend_withdrawal: 'Retirada de proventos',
};

export const DIV_TYPE_LABEL: Record<string, string> = {
  dividend: 'Dividendo', jcp: 'JCP', fii_income: 'Rendimento FII', fiagro_income: 'Rendimento FIAGRO', other: 'Outro provento',
};

export const DIV_STATUS: Record<string, { label: string; tone: 'gain' | 'info' | 'warn' | 'neutral' | 'loss' }> = {
  announced: { label: 'Anunciado', tone: 'info' },
  estimated: { label: 'Estimado', tone: 'neutral' },
  pending: { label: 'Pendente', tone: 'warn' },
  received: { label: 'Recebido', tone: 'gain' },
  cancelled: { label: 'Cancelado', tone: 'loss' },
};
