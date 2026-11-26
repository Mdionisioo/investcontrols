// brapi.dev — ações, FIIs, FIAGROs, ETFs, BDRs e índices da B3.
// Plano gratuito (nov/2026): 15.000 req/mês, 1 ativo por requisição, dados a cada 30 min,
// histórico de 3 meses; dividendos/fundamentos exigem plano pago (tratado como limitação).
import { fetchWithRetry } from '../http.ts';
import { isoDate, numOrNull, type NormalizedDividend, type NormalizedQuote, type ProviderResult, type SearchCandidate } from './types.ts';

const BASE = 'https://brapi.dev/api';
export const BRAPI_TEST_TICKERS = new Set(['PETR4', 'MGLU3', 'VALE3', 'ITUB4']);

interface BrapiQuote {
  symbol: string; shortName?: string; longName?: string; currency?: string;
  regularMarketPrice?: number; regularMarketChange?: number; regularMarketChangePercent?: number;
  regularMarketTime?: string; regularMarketOpen?: number; regularMarketDayHigh?: number;
  regularMarketDayLow?: number; regularMarketPreviousClose?: number; regularMarketVolume?: number;
  marketCap?: number; priceEarnings?: number; earningsPerShare?: number;
  fiftyTwoWeekHigh?: number; fiftyTwoWeekLow?: number; logourl?: string;
  historicalDataPrice?: { date: number; open: number; high: number; low: number; close: number; volume: number }[];
  dividendsData?: { cashDividends?: BrapiCash[]; stockDividends?: BrapiStock[] };
  summaryProfile?: { sector?: string; industry?: string };
  defaultKeyStatistics?: { priceToBook?: number; dividendYield?: number };
}
interface BrapiCash { rate: number; label: string; paymentDate?: string; approvedOn?: string; lastDatePrior?: string; exDate?: string | null; verified?: boolean; relatedTo?: string }
interface BrapiStock { factor: number; label: string; approvedOn?: string; lastDatePrior?: string; exDate?: string | null; completeFactor?: string }

export interface BrapiOptions {
  token?: string;
  maxPerRequest?: number;   // 1 no plano gratuito
  history?: '5d' | '1mo' | '3mo' | null;
  dividends?: boolean;
  planDelayMinutes?: number;
}

function headers(token?: string): HeadersInit {
  return token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' };
}

export function mapCashDividend(c: BrapiCash, kindHint: string): NormalizedDividend | null {
  const rate = numOrNull(c.rate);
  if (rate == null || rate <= 0) return null;
  const label = (c.label ?? '').toUpperCase();
  let type: NormalizedDividend['type'] = 'dividend';
  if (label.includes('JCP') || label.includes('JUROS')) type = 'jcp';
  else if (label.includes('REND')) type = kindHint === 'fiagro' ? 'fiagro_income' : 'fii_income';
  else if (kindHint === 'fii') type = 'fii_income';
  else if (kindHint === 'fiagro') type = 'fiagro_income';
  return {
    type,
    announcement_date: isoDate(c.approvedOn ?? null),
    record_date: isoDate(c.lastDatePrior ?? null),
    ex_date: isoDate(c.exDate ?? null),
    payment_date: isoDate(c.paymentDate ?? null),
    amount_per_share: rate,
    verified: !!c.verified,
    raw: c,
  };
}

function normalize(q: BrapiQuote, opts: BrapiOptions, kindHint: string): NormalizedQuote {
  const history = (q.historicalDataPrice ?? [])
    .filter((h) => numOrNull(h.close) != null)
    .map((h) => ({ date: isoDate(h.date)!, open: numOrNull(h.open), high: numOrNull(h.high), low: numOrNull(h.low), close: Number(h.close), volume: numOrNull(h.volume) }));
  const dividends = (q.dividendsData?.cashDividends ?? []).map((c) => mapCashDividend(c, kindHint)).filter((x): x is NormalizedDividend => !!x);
  const corporate = (q.dividendsData?.stockDividends ?? []).map((s) => {
    const label = (s.label ?? '').toUpperCase();
    const factor = Number(s.factor);
    if (!Number.isFinite(factor) || factor <= 0) return null;
    if (label.includes('DESDOBRAMENTO')) return { type: 'split' as const, factor, ex_date: isoDate(s.exDate ?? s.lastDatePrior ?? null), announced_date: isoDate(s.approvedOn ?? null), raw: s };
    if (label.includes('GRUPAMENTO')) return { type: 'reverse_split' as const, factor: factor < 1 ? 1 / factor : factor, ex_date: isoDate(s.exDate ?? s.lastDatePrior ?? null), announced_date: isoDate(s.approvedOn ?? null), raw: s };
    if (label.includes('BONIFICA')) return { type: 'bonus' as const, factor, ex_date: isoDate(s.exDate ?? s.lastDatePrior ?? null), announced_date: isoDate(s.approvedOn ?? null), raw: s };
    return null;
  }).filter((x): x is NonNullable<typeof x> => !!x);
  return {
    provider_id: q.symbol,
    price: numOrNull(q.regularMarketPrice),
    change: numOrNull(q.regularMarketChange),
    change_pct: numOrNull(q.regularMarketChangePercent),
    open: numOrNull(q.regularMarketOpen),
    high: numOrNull(q.regularMarketDayHigh),
    low: numOrNull(q.regularMarketDayLow),
    previous_close: numOrNull(q.regularMarketPreviousClose),
    volume: numOrNull(q.regularMarketVolume),
    currency: q.currency ?? 'BRL',
    quote_time: q.regularMarketTime ? new Date(q.regularMarketTime).toISOString() : null,
    market_state: 'unknown',
    delay_minutes: opts.planDelayMinutes ?? 30,
    indicators: {
      pe: numOrNull(q.priceEarnings), eps: numOrNull(q.earningsPerShare), market_cap: numOrNull(q.marketCap),
      week52_high: numOrNull(q.fiftyTwoWeekHigh), week52_low: numOrNull(q.fiftyTwoWeekLow),
      pvp: numOrNull(q.defaultKeyStatistics?.priceToBook), dy: numOrNull(q.defaultKeyStatistics?.dividendYield),
      source: 'brapi.dev',
    },
    meta: { name: q.longName ?? q.shortName, logo_url: q.logourl, sector: q.summaryProfile?.sector },
    history: history.length ? history : undefined,
    dividends: q.dividendsData ? dividends : undefined,
    corporate_actions: q.dividendsData ? corporate : undefined,
  };
}

/** Busca cotações. `tickers` com o tipo de cada ativo (para classificar proventos). */
export async function fetchBrapiQuotes(
  tickers: { symbol: string; kind: string }[], opts: BrapiOptions,
): Promise<ProviderResult> {
  const result: ProviderResult = { quotes: [], errors: [], requests: 0 };
  const per = Math.max(1, opts.maxPerRequest ?? 1);
  const groups: { symbol: string; kind: string }[][] = [];
  for (let i = 0; i < tickers.length; i += per) groups.push(tickers.slice(i, i + per));
  for (const group of groups) {
    const symbols = group.map((g) => g.symbol);
    // sem token, apenas os ativos de teste da brapi respondem
    if (!opts.token && symbols.some((s) => !BRAPI_TEST_TICKERS.has(s))) {
      for (const s of symbols) {
        if (!BRAPI_TEST_TICKERS.has(s)) {
          result.errors.push({ provider_id: s, error: 'Token da brapi (BRAPI_TOKEN) não configurado.', fatal: true });
        }
      }
      const testOnly = group.filter((g) => BRAPI_TEST_TICKERS.has(g.symbol));
      if (testOnly.length === 0) continue;
      group.splice(0, group.length, ...testOnly);
    }
    const params = new URLSearchParams();
    if (opts.history) { params.set('range', opts.history); params.set('interval', '1d'); }
    if (opts.dividends) params.set('dividends', 'true');
    const url = `${BASE}/quote/${group.map((g) => encodeURIComponent(g.symbol)).join(',')}${params.size ? `?${params}` : ''}`;
    const res = await fetchWithRetry<{ results?: BrapiQuote[]; error?: boolean; message?: string; code?: string }>(url, {
      headers: headers(opts.token), retries: 2, timeoutMs: 20000,
    });
    result.requests += res.attempts;
    if (res.status === 429) {
      result.rateLimited = true;
      result.retryAfterSec = Number(res.headers.get('retry-after')) || 60;
      for (const g of group) result.errors.push({ provider_id: g.symbol, error: 'Limite de requisições atingido (429).', status: 429 });
      break;
    }
    if (!res.ok || !res.data?.results) {
      const msg = res.data?.message ?? res.error ?? `HTTP ${res.status}`;
      const code = res.data?.code ?? '';
      const fatal = res.status === 401 || code === 'MISSING_TOKEN' || code === 'INVALID_TOKEN';
      const planLimited = res.status === 402 || res.status === 403 || /plano|plan|upgrade/i.test(msg);
      // se o pedido com dividendos falhou por limitação do plano, repete sem dividendos
      if (planLimited && opts.dividends) {
        for (const g of group) result.errors.push({ provider_id: g.symbol, error: msg, status: res.status, planLimited: true });
        continue;
      }
      for (const g of group) result.errors.push({ provider_id: g.symbol, error: msg, status: res.status, fatal, planLimited });
      if (fatal) break;
      continue;
    }
    const byKind = new Map(group.map((g) => [g.symbol, g.kind]));
    for (const q of res.data.results) result.quotes.push(normalize(q, opts, byKind.get(q.symbol) ?? 'stock'));
    for (const g of group) {
      if (!res.data.results.some((q) => q.symbol === g.symbol)) result.errors.push({ provider_id: g.symbol, error: 'Ativo não retornado pela API.' });
    }
  }
  return result;
}

/** Busca de ativos (endpoint público de listagem, não consome cotação). */
export async function searchBrapi(query: string, token?: string): Promise<SearchCandidate[]> {
  const url = `${BASE}/quote/list?search=${encodeURIComponent(query)}&limit=15`;
  const res = await fetchWithRetry<{ stocks?: { stock: string; name: string; logo?: string; sector?: string | null; subsector?: string | null; type?: string; subType?: string }[]; indexes?: { stock: string; name: string }[] }>(url, { headers: headers(token), retries: 1 });
  if (!res.ok || !res.data) return [];
  const out: SearchCandidate[] = [];
  for (const s of res.data.stocks ?? []) {
    out.push({
      provider: 'brapi', provider_id: s.stock, ticker: s.stock, name: s.name ?? s.stock,
      kind: classifyBrapi(s.type, s.subType, s.stock), logo_url: s.logo ?? null,
      sector: s.sector ?? null, segment: s.subsector ?? null, currency: 'BRL',
    });
  }
  for (const i of res.data.indexes ?? []) {
    out.push({ provider: 'brapi', provider_id: i.stock, ticker: i.stock, name: i.name, kind: 'index', currency: 'BRL' });
  }
  return out;
}

export function classifyBrapi(type?: string, subType?: string, symbol = ''): SearchCandidate['kind'] {
  const st = (subType ?? '').toLowerCase();
  if (st === 'fii') return 'fii';
  if (st.includes('agro')) return 'fiagro';
  if (st === 'etf' || st.includes('etf')) return 'etf';
  if ((type ?? '').toLowerCase() === 'bdr' || st === 'bdr') return 'bdr';
  if ((type ?? '').toLowerCase() === 'fund') return /11$/.test(symbol) ? 'fii' : 'etf';
  return 'stock';
}
