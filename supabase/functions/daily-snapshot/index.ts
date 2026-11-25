// Registro diário do patrimônio (histórico patrimonial) + verificações de concentração e alocação.
import { adminClient } from '../_shared/supabase.ts';
import { isCronRequest, requireUser } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { startJob } from '../_shared/log.ts';
import { evaluatePortfolios } from '../_shared/portfolioData.ts';
import { computeAllocation } from '../_shared/domain/allocation.ts';
import { todayISO } from '../_shared/domain/dates.ts';
import type { AllocationTarget } from '../_shared/domain/types.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const db = adminClient();
  let userId: string | null = null;
  if (!isCronRequest(req)) {
    try { userId = (await requireUser(req)).id; } catch { return json(req, { error: 'Não autorizado.' }, 401); }
  }
  const log = await startJob(db, userId ? 'daily-snapshot:manual' : 'daily-snapshot');
  try {
    let q = db.from('portfolios').select('id, user_id').eq('archived', false);
    if (userId) q = q.eq('user_id', userId);
    const { data: ports, error } = await q;
    if (error) throw error;
    const today = todayISO();
    const evals = await evaluatePortfolios(db, (ports ?? []).map((p: { id: string }) => p.id));
    let written = 0;
    for (const e of evals) {
      const hasUnknown = e.balances.hasUnknownContribution || e.holdings.some((h) => h.position.unknown_cost_quantity > 0);
      const { error: upErr } = await db.from('portfolio_snapshots').upsert({
        user_id: e.user_id, portfolio_id: e.portfolio_id, date: today,
        total_value: round(e.investments + e.balances.cash + e.balances.dividendBalance),
        investments_value: round(e.investments), cash_balance: round(e.balances.cash), dividend_balance: round(e.balances.dividendBalance),
        net_contributions: hasUnknown ? null : round(e.balances.netContributions),
        known_cost_basis: round(e.holdings.reduce((s, h) => s + h.known_cost, 0)),
        has_unknown_cost: hasUnknown, unpriced_assets: e.unpriced, by_category: e.byCategory,
        source: userId ? 'manual' : 'daily_job',
      }, { onConflict: 'portfolio_id,date' });
      if (!upErr) written++;
      if (!userId) await checks(db, e, today);
    }
    await log.finish('success', { items_total: evals.length, items_ok: written, items_failed: evals.length - written });
    return json(req, { portfolios: evals.length, written });
  } catch (e) {
    await log.finish('error', { message: (e as Error).message });
    return json(req, { error: (e as Error).message }, 500);
  }
});

function round(v: number) { return Math.round(v * 100) / 100; }

// deno-lint-ignore no-explicit-any
async function checks(db: any, e: Awaited<ReturnType<typeof evaluatePortfolios>>[number], today: string) {
  const { data: settings } = await db.from('user_settings').select('notification_prefs').eq('user_id', e.user_id).maybeSingle();
  const prefs = (settings?.notification_prefs ?? {}) as Record<string, unknown>;
  const month = today.slice(0, 7);
  if (prefs.asset_concentration !== false) {
    const threshold = Number(prefs.concentration_threshold_pct ?? 25);
    for (const h of e.holdings) {
      if ((h.weight_total ?? 0) > threshold) {
        await db.from('notifications').insert({
          user_id: e.user_id, kind: 'asset_concentration', title: `${h.asset.ticker} concentrado na carteira`,
          body: `${h.asset.ticker} representa ${(h.weight_total ?? 0).toFixed(1).replace('.', ',')}% da carteira (limite configurado: ${threshold}%).`,
          data: { asset_id: h.asset.id, portfolio_id: e.portfolio_id }, dedupe_key: `conc:${e.portfolio_id}:${h.asset.id}:${month}`,
        });
      }
    }
  }
  if (prefs.allocation_off_target !== false) {
    const { data: targets } = await db.from('allocation_targets').select('*, allocation_target_categories(category_id)').eq('portfolio_id', e.portfolio_id);
    const ts: AllocationTarget[] = (targets ?? []).map((t: Record<string, unknown>) => ({
      ...(t as unknown as AllocationTarget), target_pct: Number(t.target_pct), tolerance_pct: Number(t.tolerance_pct),
      category_ids: ((t.allocation_target_categories ?? []) as { category_id: string }[]).map((c) => c.category_id),
    }));
    if (!ts.length) return;
    const alloc = computeAllocation(e.holdings.map((h) => ({ asset_id: h.asset.id, ticker: h.asset.ticker, category_id: h.category_id, value: h.market_value })), ts, []);
    const off = alloc.classes.filter((c) => c.target_id && c.status !== 'balanced');
    if (off.length) {
      const week = `${today.slice(0, 4)}-W${Math.ceil(Number(today.slice(8, 10)) / 7)}-${today.slice(5, 7)}`;
      await db.from('notifications').insert({
        user_id: e.user_id, kind: 'allocation_off_target', title: 'Carteira fora da meta',
        body: off.map((c) => `${c.name}: ${c.pct.toFixed(1).replace('.', ',')}% (meta ${c.target_pct}%)`).join(' · '),
        data: { portfolio_id: e.portfolio_id }, dedupe_key: `alloc:${e.portfolio_id}:${week}`,
      });
    }
  }
}
