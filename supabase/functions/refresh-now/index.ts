// Atualização manual solicitada pelo usuário: atualiza apenas cotações vencidas dos ativos dele,
// respeitando o intervalo mínimo entre pedidos, o cache compartilhado e as cotas dos provedores.
import { adminClient } from '../_shared/supabase.ts';
import { HttpError, requireUser } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { getConfig, startJob } from '../_shared/log.ts';
import { usageThisMonth } from '../_shared/budget.ts';
import { syncB3, syncCrypto, syncInternational, type AssetRow } from '../_shared/quotesSync.ts';
import { isB3Open } from '../_shared/domain/quoteStatus.ts';

const B3_KINDS = ['stock', 'fii', 'fiagro', 'etf', 'bdr'];

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  try {
    const user = await requireUser(req);
    const db = adminClient();
    const cooldown = await getConfig<number>(db, 'manual_refresh_cooldown_seconds', 120);
    const { data: last } = await db.from('refresh_requests').select('requested_at').eq('user_id', user.id)
      .order('requested_at', { ascending: false }).limit(1).maybeSingle();
    if (last) {
      const elapsed = (Date.now() - new Date(last.requested_at as string).getTime()) / 1000;
      if (elapsed < cooldown) throw new HttpError(429, `Aguarde ${Math.ceil(cooldown - elapsed)} s para atualizar novamente.`);
    }
    await db.from('refresh_requests').insert({ user_id: user.id });
    const log = await startJob(db, 'refresh-now');

    const { data: assetsData, error } = await db.rpc('user_tracked_assets', { p_user: user.id });
    if (error) throw error;
    const assets = (assetsData ?? []) as AssetRow[];
    const { data: quotes } = await db.from('quotes').select('asset_id, fetched_at, price').in('asset_id', assets.map((a) => a.id));
    const qmap = new Map((quotes ?? []).map((q: { asset_id: string; fetched_at: string | null; price: number | null }) => [q.asset_id, q]));
    const ageMin = (id: string) => {
      const f = qmap.get(id)?.fetched_at;
      return f ? (Date.now() - new Date(f).getTime()) / 60000 : Infinity;
    };
    const open = isB3Open();
    const b3 = assets.filter((a) => a.provider === 'brapi' && B3_KINDS.includes(a.kind) && (ageMin(a.id) > 20 && (open || !qmap.get(a.id)?.price)));
    const crypto = assets.filter((a) => a.provider === 'coingecko' && ageMin(a.id) > 3);
    const intl = assets.filter((a) => a.provider === 'finnhub' && ageMin(a.id) > 15);
    const budget = await getConfig<number>(db, 'brapi_monthly_budget', 14000);
    const remaining = Math.max(0, budget - (await usageThisMonth(db, 'brapi')));
    const results = await Promise.all([
      b3.length ? syncB3(db, b3, { maxRequests: Math.min(remaining, 40) }) : null,
      crypto.length ? syncCrypto(db, crypto) : null,
      intl.length ? syncInternational(db, intl) : null,
    ]);
    const summary = results.filter(Boolean);
    await log.finish('success', {
      items_total: b3.length + crypto.length + intl.length,
      items_ok: summary.reduce((s, r) => s + (r?.ok ?? 0), 0),
      items_failed: summary.reduce((s, r) => s + (r?.failed ?? 0), 0),
      requests_made: summary.reduce((s, r) => s + (r?.requests ?? 0), 0),
      details: { user: user.id },
    });
    return json(req, {
      market_open: open,
      refreshed: summary.map((r) => ({ provider: r!.provider, ok: r!.ok, failed: r!.failed, skipped: r!.skipped ?? null, errors: r!.errors.slice(0, 5).map((e) => `${e.provider_id}: ${e.error}`) })),
      up_to_date: assets.length - b3.length - crypto.length - intl.length,
    });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    return json(req, { error: (e as Error).message }, status);
  }
});
