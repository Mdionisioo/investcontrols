// CoinGecko — criptomoedas em BRL, identificadas pelo id único da moeda (evita confusão de tickers).
// Sem chave: limite baixo e instável. Com chave Demo gratuita (COINGECKO_API_KEY): 30 req/min, 10.000/mês.
import { fetchWithRetry } from '../http.ts';
import { numOrNull, type NormalizedQuote, type ProviderResult, type SearchCandidate } from './types.ts';

export interface CoinGeckoOptions { apiKey?: string; pro?: boolean }

function base(o: CoinGeckoOptions) {
  return o.pro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
}
function headers(o: CoinGeckoOptions): HeadersInit {
  const h: Record<string, string> = { Accept: 'application/json' };
  if (o.apiKey) h[o.pro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = o.apiKey;
  return h;
}

interface Market {
  id: string; symbol: string; name: string; image?: string; current_price?: number;
  high_24h?: number; low_24h?: number; price_change_24h?: number; price_change_percentage_24h?: number;
  total_volume?: number; market_cap?: number; last_updated?: string;
}

/** Consulta agrupada (até 250 moedas por requisição). */
export async function fetchCoinGeckoQuotes(ids: string[], o: CoinGeckoOptions = {}): Promise<ProviderResult> {
  const result: ProviderResult = { quotes: [], errors: [], requests: 0 };
  for (let i = 0; i < ids.length; i += 250) {
    const chunk = ids.slice(i, i + 250);
    const url = `${base(o)}/coins/markets?vs_currency=brl&ids=${chunk.map(encodeURIComponent).join(',')}&per_page=250&price_change_percentage=24h`;
    const res = await fetchWithRetry<Market[]>(url, { headers: headers(o), retries: 2, baseDelayMs: 1500 });
    result.requests += res.attempts;
    if (res.status === 429) {
      result.rateLimited = true;
      result.retryAfterSec = Number(res.headers.get('retry-after')) || 120;
      for (const id of chunk) result.errors.push({ provider_id: id, error: 'Limite de requisições da CoinGecko atingido (429).', status: 429 });
      continue;
    }
    if (!res.ok || !Array.isArray(res.data)) {
      for (const id of chunk) result.errors.push({ provider_id: id, error: res.error ?? `HTTP ${res.status}`, status: res.status, fatal: res.status === 401 });
      continue;
    }
    for (const m of res.data) {
      const price = numOrNull(m.current_price);
      const change = numOrNull(m.price_change_24h);
      result.quotes.push({
        provider_id: m.id,
        price,
        change,
        change_pct: numOrNull(m.price_change_percentage_24h),
        open: price != null && change != null ? price - change : null,
        high: numOrNull(m.high_24h),
        low: numOrNull(m.low_24h),
        previous_close: price != null && change != null ? price - change : null,
        volume: numOrNull(m.total_volume),
        currency: 'BRL',
        quote_time: m.last_updated ?? null,
        market_state: 'open',
        delay_minutes: null,
        indicators: { market_cap: numOrNull(m.market_cap), symbol: m.symbol?.toUpperCase(), basis: 'variação em 24h', source: 'CoinGecko' },
        meta: { name: m.name, logo_url: m.image },
      });
    }
    for (const id of chunk) if (!res.data.some((m) => m.id === id)) result.errors.push({ provider_id: id, error: 'Moeda não encontrada na CoinGecko.' });
  }
  return result;
}

/** Histórico diário em BRL (até 365 dias na API pública). */
export async function fetchCoinGeckoHistory(id: string, days: number, o: CoinGeckoOptions = {}) {
  const url = `${base(o)}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=brl&days=${days}&interval=daily`;
  const res = await fetchWithRetry<{ prices?: [number, number][] }>(url, { headers: headers(o), retries: 1, baseDelayMs: 1500 });
  if (!res.ok || !res.data?.prices) return { ok: false as const, error: res.error ?? `HTTP ${res.status}`, requests: res.attempts };
  const byDate = new Map<string, number>();
  for (const [ts, price] of res.data.prices) {
    const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ts));
    byDate.set(d, price);
  }
  return { ok: true as const, requests: res.attempts, points: [...byDate.entries()].map(([date, close]) => ({ date, close })) };
}

export async function searchCoinGecko(query: string, o: CoinGeckoOptions = {}): Promise<SearchCandidate[]> {
  const res = await fetchWithRetry<{ coins?: { id: string; name: string; symbol: string; thumb?: string; large?: string; market_cap_rank?: number | null }[] }>(
    `${base(o)}/search?query=${encodeURIComponent(query)}`, { headers: headers(o), retries: 1 });
  if (!res.ok || !res.data?.coins) return [];
  return res.data.coins.slice(0, 12).map((c) => ({
    provider: 'coingecko' as const, provider_id: c.id, ticker: c.symbol.toUpperCase(), name: c.name,
    kind: 'crypto' as const, logo_url: c.large ?? c.thumb ?? null, currency: 'BRL',
    extra: { market_cap_rank: c.market_cap_rank ?? null },
  }));
}

export { COINGECKO_ALIASES } from '../domain/aliases.ts';
