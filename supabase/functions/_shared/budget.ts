// Controle de cota mensal por provedor e estado de backoff (limites dos planos gratuitos).
import type { SupabaseClient } from './supabase.ts';

export function monthStartISO(d = new Date()): string {
  const sp = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(d);
  return `${sp}-01`;
}

export async function usageThisMonth(db: SupabaseClient, provider: string): Promise<number> {
  const { data } = await db.from('api_usage').select('requests')
    .eq('provider', provider).eq('period_start', monthStartISO()).maybeSingle();
  return (data?.requests as number) ?? 0;
}

export async function addUsage(db: SupabaseClient, provider: string, n: number): Promise<void> {
  if (n <= 0) return;
  await db.rpc('increment_api_usage', { p_provider: provider, p_count: n });
}

export interface ProviderState {
  provider: string;
  backoff_until: string | null;
  consecutive_failures: number;
  capabilities: Record<string, unknown>;
}

export async function getProviderState(db: SupabaseClient, provider: string): Promise<ProviderState> {
  const { data } = await db.from('provider_state').select('*').eq('provider', provider).maybeSingle();
  return (data as ProviderState) ?? { provider, backoff_until: null, consecutive_failures: 0, capabilities: {} };
}

export function inBackoff(s: ProviderState): boolean {
  return !!s.backoff_until && new Date(s.backoff_until).getTime() > Date.now();
}

export async function recordProviderSuccess(db: SupabaseClient, provider: string, capabilities?: Record<string, unknown>) {
  const cur = await getProviderState(db, provider);
  await db.from('provider_state').upsert({
    provider, consecutive_failures: 0, backoff_until: null, last_success_at: new Date().toISOString(),
    capabilities: { ...cur.capabilities, ...(capabilities ?? {}) }, updated_at: new Date().toISOString(),
  });
}

/** Falha do provedor: backoff exponencial (2, 4, 8 … até 120 min) ou o Retry-After informado. */
export async function recordProviderFailure(db: SupabaseClient, provider: string, error: string, retryAfterSec?: number | null, capabilities?: Record<string, unknown>) {
  const cur = await getProviderState(db, provider);
  const failures = cur.consecutive_failures + 1;
  const backoffMin = retryAfterSec && retryAfterSec > 0 ? retryAfterSec / 60 : Math.min(120, 2 ** Math.min(failures, 7));
  await db.from('provider_state').upsert({
    provider, consecutive_failures: failures,
    backoff_until: new Date(Date.now() + backoffMin * 60000).toISOString(),
    last_error: error.slice(0, 500), last_error_at: new Date().toISOString(),
    capabilities: { ...cur.capabilities, ...(capabilities ?? {}) }, updated_at: new Date().toISOString(),
  });
}

/**
 * Intervalo mínimo (min) entre atualizações para caber no orçamento mensal:
 * pregões restantes no mês × minutos de pregão × ativos ÷ requisições restantes.
 */
export function adaptiveIntervalMinutes(opts: {
  configuredMinutes: number; assets: number; remainingBudget: number; tradingMinutesLeft: number;
}): number {
  const { configuredMinutes, assets, remainingBudget, tradingMinutesLeft } = opts;
  if (assets <= 0) return configuredMinutes;
  if (remainingBudget <= 0) return Infinity;
  const needed = Math.ceil((tradingMinutesLeft * assets) / remainingBudget);
  return Math.max(configuredMinutes, needed);
}
