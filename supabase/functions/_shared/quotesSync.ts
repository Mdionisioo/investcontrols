// Orquestração da atualização de cotações (usada pelo cron e pela atualização manual).
import type { SupabaseClient } from './supabase.ts';
import { env } from './supabase.ts';
import { fetchBrapiQuotes } from './providers/brapi.ts';
import { fetchCoinGeckoHistory, fetchCoinGeckoQuotes } from './providers/coingecko.ts';
import { fetchFinnhubQuotes } from './providers/finnhub.ts';
import type { NormalizedQuote, ProviderError, ProviderResult } from './providers/types.ts';
import { addUsage, getProviderState, inBackoff, recordProviderFailure, recordProviderSuccess } from './budget.ts';
import { todayISO } from './domain/dates.ts';
import { isB3Open } from './domain/quoteStatus.ts';

export interface AssetRow {
  id: string; ticker: string; name: string; kind: string; provider: string; provider_id: string;
  logo_url: string | null; sector: string | null; currency: string;
}

export interface SyncSummary {
  provider: string;
  requested: number;
  ok: number;
  failed: number;
  requests: number;
  skipped?: string;
  errors: ProviderError[];
}

async function applyResult(db: SupabaseClient, assets: AssetRow[], result: ProviderResult, source: string): Promise<{ ok: number; failed: number }> {
  const byProviderId = new Map(assets.map((a) => [a.provider_id, a]));
  const now = new Date().toISOString();
  let ok = 0;
  const quoteRows: Record<string, unknown>[] = [];
  const historyRows: Record<string, unknown>[] = [];
  for (const q of result.quotes) {
    const asset = byProviderId.get(q.provider_id);
    if (!asset) continue;
    if (q.price == null || !(q.price > 0)) {
      result.errors.push({ provider_id: q.provider_id, error: 'Fonte retornou cotação vazia.' });
      continue;
    }
    ok++;
    quoteRows.push({
      asset_id: asset.id, price: q.price, change: q.change, change_pct: q.change_pct, open: q.open, high: q.high,
      low: q.low, previous_close: q.previous_close, volume: q.volume, currency: q.currency, quote_time: q.quote_time,
      fetched_at: now, last_attempt_at: now, source, market_state: marketState(asset.kind, q),
      delay_minutes: q.delay_minutes, status: 'ok', error: null, consecutive_failures: 0,
      indicators: q.indicators, updated_at: now,
    });
    for (const h of q.history ?? []) {
      historyRows.push({ asset_id: asset.id, date: h.date, open: h.open, high: h.high, low: h.low, close: h.close, volume: h.volume, source });
    }
    // para cripto (24/7) grava o preço do dia corrente como fechamento parcial
    if (asset.kind === 'crypto') {
      historyRows.push({ asset_id: asset.id, date: todayISO(), open: q.open, high: q.high, low: q.low, close: q.price, volume: q.volume, source });
    }
    const meta: Record<string, unknown> = {};
    if (q.meta?.logo_url && !asset.logo_url) meta.logo_url = q.meta.logo_url;
    if (q.meta?.sector && !asset.sector) meta.sector = q.meta.sector;
    if (q.meta?.name && (asset.name === asset.ticker || !asset.name)) meta.name = q.meta.name;
    if (Object.keys(meta).length) await db.from('assets').update(meta).eq('id', asset.id);
  }
  if (quoteRows.length) {
    const { error } = await db.from('quotes').upsert(quoteRows);
    if (error) throw new Error(`Falha ao gravar cotações: ${error.message}`);
  }
  for (let i = 0; i < historyRows.length; i += 500) {
    const { error } = await db.from('price_history').upsert(historyRows.slice(i, i + 500));
    if (error) throw new Error(`Falha ao gravar histórico: ${error.message}`);
  }
  // Falhas: preserva a última cotação válida e marca como desatualizada (nunca zera o preço)
  const failedIds = new Set(result.errors.map((e) => e.provider_id));
  let failed = 0;
  for (const pid of failedIds) {
    const asset = byProviderId.get(pid);
    if (!asset) continue;
    failed++;
    const err = result.errors.find((e) => e.provider_id === pid)!;
    const { data: existing } = await db.from('quotes').select('price, consecutive_failures').eq('asset_id', asset.id).maybeSingle();
    await db.from('quotes').upsert({
      asset_id: asset.id,
      price: existing?.price ?? null,
      status: existing?.price != null ? 'stale' : 'unavailable',
      error: err.error.slice(0, 300),
      last_attempt_at: now,
      consecutive_failures: ((existing?.consecutive_failures as number) ?? 0) + 1,
      source,
      currency: asset.currency,
      updated_at: now,
    }, { onConflict: 'asset_id', ignoreDuplicates: false });
  }
  return { ok, failed };
}

function marketState(kind: string, _q: NormalizedQuote): 'open' | 'closed' | 'unknown' {
  if (kind === 'crypto') return 'open';
  if (kind === 'international') return 'unknown';
  return isB3Open() ? 'open' : 'closed';
}

/** B3 (brapi): respeita backoff, orçamento mensal e limite de 1 ativo por requisição no plano gratuito. */
export async function syncB3(db: SupabaseClient, assets: AssetRow[], opts: { history?: '5d' | '3mo' | null; maxRequests: number }): Promise<SyncSummary> {
  const summary: SyncSummary = { provider: 'brapi', requested: assets.length, ok: 0, failed: 0, requests: 0, errors: [] };
  if (!assets.length) return { ...summary, skipped: 'Nenhum ativo da B3 acompanhado.' };
  const state = await getProviderState(db, 'brapi');
  if (inBackoff(state)) return { ...summary, skipped: `Em espera até ${state.backoff_until} após falhas/limite.` };
  const list = assets.slice(0, Math.max(0, opts.maxRequests));
  if (!list.length) return { ...summary, skipped: 'Orçamento mensal da brapi esgotado.' };

  // ativos sem histórico recebem 3 meses (limite do plano gratuito) na primeira consulta
  const { data: hist } = await db.from('price_history').select('asset_id').in('asset_id', list.map((a) => a.id)).limit(10000);
  const withHistory = new Set((hist ?? []).map((h: { asset_id: string }) => h.asset_id));
  const needBackfill = list.filter((a) => !withHistory.has(a.id));
  const regular = list.filter((a) => withHistory.has(a.id));

  const token = env('BRAPI_TOKEN');
  const maxPer = Number(env('BRAPI_MAX_TICKERS_PER_REQUEST') ?? '1');
  const delay = Number(env('BRAPI_PLAN_DELAY_MINUTES') ?? '30');
  const runs: { assets: AssetRow[]; history: '5d' | '3mo' | null }[] = [
    { assets: needBackfill, history: '3mo' },
    { assets: regular, history: opts.history ?? null },
  ];
  for (const run of runs) {
    if (!run.assets.length) continue;
    const res = await fetchBrapiQuotes(run.assets.map((a) => ({ symbol: a.provider_id, kind: a.kind })), {
      token, maxPerRequest: maxPer, history: run.history, planDelayMinutes: delay,
    });
    summary.requests += res.requests;
    const applied = await applyResult(db, run.assets, res, 'brapi.dev');
    summary.ok += applied.ok; summary.failed += applied.failed; summary.errors.push(...res.errors);
    if (res.rateLimited) {
      await recordProviderFailure(db, 'brapi', 'Limite de requisições atingido (429).', res.retryAfterSec);
      break;
    }
  }
  await addUsage(db, 'brapi', summary.requests);
  const caps = { token_configured: !!token, max_per_request: maxPer, delay_minutes: delay };
  if (summary.ok > 0) {
    await recordProviderSuccess(db, 'brapi', caps);
  } else if (summary.errors.length && !summary.errors.some((e) => e.status === 429)) {
    // erro de configuração (ex.: token ausente/inválido) ou indisponibilidade geral
    const fatal = summary.errors.find((e) => e.fatal);
    await recordProviderFailure(db, 'brapi', (fatal ?? summary.errors[0]).error, fatal ? 1800 : null, caps);
  }
  return summary;
}

/** Criptomoedas (CoinGecko): consulta agrupada; histórico de 90 dias para moedas novas. */
export async function syncCrypto(db: SupabaseClient, assets: AssetRow[]): Promise<SyncSummary> {
  const summary: SyncSummary = { provider: 'coingecko', requested: assets.length, ok: 0, failed: 0, requests: 0, errors: [] };
  if (!assets.length) return { ...summary, skipped: 'Nenhuma criptomoeda acompanhada.' };
  const state = await getProviderState(db, 'coingecko');
  if (inBackoff(state)) return { ...summary, skipped: `Em espera até ${state.backoff_until}.` };
  const apiKey = env('COINGECKO_API_KEY');
  const pro = env('COINGECKO_PLAN') === 'pro';
  const res = await fetchCoinGeckoQuotes(assets.map((a) => a.provider_id), { apiKey, pro });
  summary.requests += res.requests;
  const applied = await applyResult(db, assets, res, 'CoinGecko');
  summary.ok = applied.ok; summary.failed = applied.failed; summary.errors = res.errors;
  if (res.rateLimited) await recordProviderFailure(db, 'coingecko', 'Limite de requisições atingido (429).', res.retryAfterSec);
  else if (applied.ok > 0) await recordProviderSuccess(db, 'coingecko', { api_key_configured: !!apiKey });

  // backfill de histórico (no máximo 2 moedas por execução para respeitar o limite)
  const { data: hist } = await db.from('price_history').select('asset_id').in('asset_id', assets.map((a) => a.id)).limit(20000);
  const counts = new Map<string, number>();
  for (const h of hist ?? []) counts.set(h.asset_id, (counts.get(h.asset_id) ?? 0) + 1);
  const missing = assets.filter((a) => (counts.get(a.id) ?? 0) < 5).slice(0, 2);
  for (const a of missing) {
    const h = await fetchCoinGeckoHistory(a.provider_id, 90, { apiKey, pro });
    summary.requests += h.requests;
    if (h.ok) {
      await db.from('price_history').upsert(h.points.map((p) => ({ asset_id: a.id, date: p.date, close: p.close, source: 'CoinGecko' })));
    }
  }
  await addUsage(db, 'coingecko', summary.requests);
  return summary;
}

/** Internacionais (Finnhub) — preços em USD; a conversão usa a PTAX no app. */
export async function syncInternational(db: SupabaseClient, assets: AssetRow[]): Promise<SyncSummary> {
  const summary: SyncSummary = { provider: 'finnhub', requested: assets.length, ok: 0, failed: 0, requests: 0, errors: [] };
  if (!assets.length) return { ...summary, skipped: 'Nenhum ativo internacional acompanhado.' };
  const state = await getProviderState(db, 'finnhub');
  if (inBackoff(state)) return { ...summary, skipped: `Em espera até ${state.backoff_until}.` };
  const res = await fetchFinnhubQuotes(assets.map((a) => a.provider_id), env('FINNHUB_API_KEY'));
  summary.requests = res.requests;
  const applied = await applyResult(db, assets, res, 'Finnhub');
  summary.ok = applied.ok; summary.failed = applied.failed; summary.errors = res.errors;
  if (res.errors.some((e) => e.fatal)) await recordProviderFailure(db, 'finnhub', res.errors[0].error, 3600);
  else if (applied.ok > 0) await recordProviderSuccess(db, 'finnhub');
  await addUsage(db, 'finnhub', summary.requests);
  return summary;
}
