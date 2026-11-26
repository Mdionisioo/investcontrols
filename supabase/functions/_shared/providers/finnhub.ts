// Finnhub — cotações de ações/ETFs internacionais (plano gratuito: 60 req/min, requer FINNHUB_API_KEY).
// Conversão para BRL feita com a PTAX (Banco Central) armazenada em economic_indicators.
import { fetchWithRetry } from '../http.ts';
import { numOrNull, type ProviderResult, type SearchCandidate } from './types.ts';

const BASE = 'https://finnhub.io/api/v1';

export async function fetchFinnhubQuotes(symbols: string[], apiKey?: string): Promise<ProviderResult> {
  const result: ProviderResult = { quotes: [], errors: [], requests: 0 };
  if (!apiKey) {
    for (const s of symbols) result.errors.push({ provider_id: s, error: 'Chave FINNHUB_API_KEY não configurada.', fatal: true });
    return result;
  }
  for (const s of symbols) {
    const res = await fetchWithRetry<{ c?: number; d?: number; dp?: number; h?: number; l?: number; o?: number; pc?: number; t?: number }>(
      `${BASE}/quote?symbol=${encodeURIComponent(s)}`, { headers: { 'X-Finnhub-Token': apiKey }, retries: 1 });
    result.requests += res.attempts;
    if (res.status === 429) { result.rateLimited = true; result.retryAfterSec = 60; result.errors.push({ provider_id: s, error: 'Limite (429).', status: 429 }); break; }
    if (!res.ok || !res.data || !res.data.c) {
      result.errors.push({ provider_id: s, error: res.error ?? 'Sem cotação.', status: res.status, fatal: res.status === 401 });
      continue;
    }
    const q = res.data;
    result.quotes.push({
      provider_id: s, price: numOrNull(q.c), change: numOrNull(q.d), change_pct: numOrNull(q.dp), open: numOrNull(q.o),
      high: numOrNull(q.h), low: numOrNull(q.l), previous_close: numOrNull(q.pc), volume: null, currency: 'USD',
      quote_time: q.t ? new Date(q.t * 1000).toISOString() : null, market_state: 'unknown', delay_minutes: 15,
      indicators: { source: 'Finnhub' },
    });
  }
  return result;
}

export async function searchFinnhub(query: string, apiKey?: string): Promise<SearchCandidate[]> {
  if (!apiKey) return [];
  const res = await fetchWithRetry<{ result?: { symbol: string; description: string; type: string }[] }>(
    `${BASE}/search?q=${encodeURIComponent(query)}`, { headers: { 'X-Finnhub-Token': apiKey }, retries: 1 });
  if (!res.ok || !res.data?.result) return [];
  return res.data.result.filter((r) => !r.symbol.includes('.')).slice(0, 10).map((r) => ({
    provider: 'finnhub' as const, provider_id: r.symbol, ticker: r.symbol, name: r.description,
    kind: 'international' as const, currency: 'USD',
  }));
}
