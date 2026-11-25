// Atualização periódica de cotações (chamada pelo pg_cron).
// Corpo: { "mode": "b3" | "crypto" | "international", "history"?: boolean, "force"?: boolean }
import { adminClient } from '../_shared/supabase.ts';
import { isCronRequest } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { getConfig, startJob } from '../_shared/log.ts';
import { adaptiveIntervalMinutes, usageThisMonth } from '../_shared/budget.ts';
import { syncB3, syncCrypto, syncInternational, type AssetRow } from '../_shared/quotesSync.ts';
import { addDays, isBusinessDay, nowInSaoPaulo, todayISO } from '../_shared/domain/dates.ts';
import { isB3Open } from '../_shared/domain/quoteStatus.ts';

const B3_KINDS = ['stock', 'fii', 'fiagro', 'etf', 'bdr'];

function tradingMinutesLeftInMonth(): number {
  const today = todayISO();
  const sp = nowInSaoPaulo();
  let days = 0;
  for (let d = today; d.slice(0, 7) === today.slice(0, 7); d = addDays(d, 1)) if (isBusinessDay(d)) days++;
  const minutesToday = isBusinessDay(today) ? Math.max(0, 18 * 60 - (sp.hour * 60 + sp.minute)) : 0;
  return Math.max(60, (days - (isBusinessDay(today) ? 1 : 0)) * 480 + Math.min(480, minutesToday));
}

// deno-lint-ignore no-explicit-any
async function userPreference(db: any, column: 'quote_refresh_minutes' | 'crypto_refresh_minutes'): Promise<number> {
  const { data } = await db.from('user_settings').select(column).order(column, { ascending: true }).limit(1).maybeSingle();
  return Number(data?.[column] ?? 0) || 0;
}

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  if (!isCronRequest(req)) return json(req, { error: 'Não autorizado.' }, 401);
  const body = await req.json().catch(() => ({})) as { mode?: string; history?: boolean; force?: boolean };
  const mode = body.mode ?? 'b3';
  const db = adminClient();
  const log = await startJob(db, `sync-quotes:${mode}`, mode === 'crypto' ? 'coingecko' : mode === 'international' ? 'finnhub' : 'brapi');
  try {
    const { data: tracked, error } = await db.rpc('tracked_assets');
    if (error) throw error;
    const assets = (tracked ?? []) as (AssetRow & { kind: string })[];
    const { data: quotes } = await db.from('quotes').select('asset_id, fetched_at, price');
    const qmap = new Map((quotes ?? []).map((q: { asset_id: string; fetched_at: string | null; price: number | null }) => [q.asset_id, q]));
    const age = (id: string) => {
      const f = qmap.get(id)?.fetched_at;
      return f ? (Date.now() - new Date(f).getTime()) / 60000 : Infinity;
    };

    if (mode === 'crypto') {
      const list = assets.filter((a) => a.provider === 'coingecko');
      const interval = Math.max(await getConfig<number>(db, 'crypto_quote_interval_minutes', 5), await userPreference(db, 'crypto_refresh_minutes'));
      const due = body.force ? list : list.filter((a) => age(a.id) >= interval - 1);
      if (!due.length) { await log.finish('skipped', { message: 'Nenhuma cotação vencida.' }); return json(req, { skipped: true }); }
      const s = await syncCrypto(db, due);
      await log.finish(s.skipped ? 'skipped' : s.failed ? (s.ok ? 'partial' : 'error') : 'success', {
        items_total: s.requested, items_ok: s.ok, items_failed: s.failed, requests_made: s.requests,
        message: s.skipped ?? s.errors[0]?.error, details: { errors: s.errors.slice(0, 20) },
      });
      return json(req, s);
    }

    if (mode === 'international') {
      const list = assets.filter((a) => a.provider === 'finnhub');
      const s = await syncInternational(db, list);
      await log.finish(s.skipped ? 'skipped' : s.failed ? (s.ok ? 'partial' : 'error') : 'success', {
        items_total: s.requested, items_ok: s.ok, items_failed: s.failed, requests_made: s.requests, message: s.skipped ?? s.errors[0]?.error,
      });
      return json(req, s);
    }

    // ---- B3 ----
    const b3 = assets.filter((a) => a.provider === 'brapi' && B3_KINDS.includes(a.kind));
    const indexes = assets.filter((a) => a.provider === 'brapi' && a.kind === 'index');
    const budget = await getConfig<number>(db, 'brapi_monthly_budget', 14000);
    const used = await usageThisMonth(db, 'brapi');
    const remaining = Math.max(0, budget - used);
    let due: AssetRow[];
    let history: '5d' | null = null;
    let interval = 0;
    if (body.history) {
      due = [...b3, ...indexes];
      history = '5d';
    } else {
      // preferência dos usuários (menor valor entre eles), nunca abaixo do limite configurado no servidor
      const configured = Math.max(await getConfig<number>(db, 'b3_quote_interval_minutes', 30), await userPreference(db, 'quote_refresh_minutes'));
      interval = adaptiveIntervalMinutes({ configuredMinutes: configured, assets: b3.length, remainingBudget: remaining, tradingMinutesLeft: tradingMinutesLeftInMonth() });
      const open = isB3Open();
      // fora do pregão, só busca ativos que ainda não têm nenhuma cotação
      due = b3.filter((a) => body.force || (open ? age(a.id) >= interval - 2 : !qmap.get(a.id)?.price));
    }
    if (!due.length) {
      await log.finish('skipped', { message: isB3Open() ? `Cotações dentro do intervalo (${interval} min).` : 'Mercado fechado.', details: { interval, remaining } });
      return json(req, { skipped: true, interval, remaining });
    }
    const s = await syncB3(db, due, { history, maxRequests: remaining });
    await log.finish(s.skipped ? 'skipped' : s.failed ? (s.ok ? 'partial' : 'error') : 'success', {
      items_total: s.requested, items_ok: s.ok, items_failed: s.failed, requests_made: s.requests,
      message: s.skipped ?? s.errors[0]?.error,
      details: { interval_minutes: interval, budget, used_before: used, errors: s.errors.slice(0, 20) },
    });
    return json(req, { ...s, interval, remaining });
  } catch (e) {
    await log.finish('error', { message: (e as Error).message });
    return json(req, { error: (e as Error).message }, 500);
  }
});
