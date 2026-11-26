// Interface comum dos provedores de dados (desacoplados para permitir substituição futura).

export interface NormalizedQuote {
  provider_id: string;
  price: number | null;
  change: number | null;
  change_pct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previous_close: number | null;
  volume: number | null;
  currency: string;
  quote_time: string | null;          // ISO (horário efetivo informado pela fonte)
  market_state: 'open' | 'closed' | 'pre' | 'post' | 'unknown';
  delay_minutes: number | null;
  indicators: Record<string, unknown>;
  meta?: { name?: string; logo_url?: string; sector?: string; segment?: string };
  history?: { date: string; open: number | null; high: number | null; low: number | null; close: number; volume: number | null }[];
  dividends?: NormalizedDividend[];
  corporate_actions?: NormalizedCorporateAction[];
}

export interface NormalizedDividend {
  type: 'dividend' | 'jcp' | 'fii_income' | 'fiagro_income' | 'other';
  announcement_date: string | null;
  record_date: string | null;  // data-com
  ex_date: string | null;
  payment_date: string | null;
  amount_per_share: number;
  verified: boolean;
  raw: unknown;
}

export interface NormalizedCorporateAction {
  type: 'split' | 'reverse_split' | 'bonus';
  factor: number;               // split: multiplica; reverse_split: divide; bonus: fração recebida por ação
  ex_date: string | null;
  announced_date: string | null;
  raw: unknown;
}

export interface ProviderError {
  provider_id: string;
  error: string;
  status?: number;
  fatal?: boolean;              // erro de configuração (ex.: token ausente) — não adianta tentar outros ativos
  planLimited?: boolean;        // recurso não coberto pelo plano
}

export interface ProviderResult {
  quotes: NormalizedQuote[];
  errors: ProviderError[];
  requests: number;
  retryAfterSec?: number | null;
  rateLimited?: boolean;
}

export interface SearchCandidate {
  provider: 'brapi' | 'coingecko' | 'tesouro' | 'finnhub';
  provider_id: string;
  ticker: string;
  name: string;
  kind: 'stock' | 'fii' | 'fiagro' | 'etf' | 'bdr' | 'crypto' | 'treasury' | 'international' | 'index';
  logo_url?: string | null;
  sector?: string | null;
  segment?: string | null;
  currency?: string;
  extra?: Record<string, unknown>;
}

export const isoDate = (v: string | number | null | undefined): string | null => {
  if (v == null || v === '') return null;
  const d = typeof v === 'number' ? new Date(v * 1000) : new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
};

export const numOrNull = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
