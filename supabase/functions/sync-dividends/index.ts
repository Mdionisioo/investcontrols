// Proventos anunciados (brapi dividends=true). No plano gratuito da brapi o recurso não está
// disponível: a limitação é registrada em provider_state.capabilities e o cadastro manual continua.
import { adminClient, env } from '../_shared/supabase.ts';
import { isCronRequest } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { startJob } from '../_shared/log.ts';
import { fetchBrapiQuotes } from '../_shared/providers/brapi.ts';
import { addUsage, getProviderState, recordProviderSuccess, usageThisMonth } from '../_shared/budget.ts';
import { getConfig } from '../_shared/log.ts';
import { addDays, todayISO } from '../_shared/domain/dates.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  if (!isCronRequest(req)) return json(req, { error: 'Não autorizado.' }, 401);
  const db = adminClient();
  const log = await startJob(db, 'sync-dividends', 'brapi');
  try {
    const state = await getProviderState(db, 'brapi');
    const lastCheck = state.capabilities?.dividends_checked_at as string | undefined;
    if (state.capabilities?.dividends === false && lastCheck && Date.now() - new Date(lastCheck).getTime() < 7 * 86400000) {
      await log.finish('skipped', { message: 'Proventos automáticos indisponíveis no plano atual da brapi (nova verificação semanal). Use o cadastro manual.' });
      return json(req, { skipped: true, reason: 'plan' });
    }
    // somente ativos com posição (não watchlist) e que pagam proventos
    const { data: pos } = await db.from('positions').select('asset_id').gt('quantity', 0);
    const ids = [...new Set((pos ?? []).map((p: { asset_id: string }) => p.asset_id))];
    if (!ids.length) { await log.finish('skipped', { message: 'Sem posições.' }); return json(req, { skipped: true }); }
    const { data: assets } = await db.from('assets').select('id, provider_id, kind, ticker')
      .in('id', ids).eq('provider', 'brapi').in('kind', ['stock', 'fii', 'fiagro', 'etf', 'bdr']);
    const list = (assets ?? []) as { id: string; provider_id: string; kind: string; ticker: string }[];
    const budget = await getConfig<number>(db, 'brapi_monthly_budget', 14000);
    const remaining = budget - (await usageThisMonth(db, 'brapi'));
    if (remaining < list.length * 2) { await log.finish('skipped', { message: 'Orçamento mensal da brapi reservado para cotações.' }); return json(req, { skipped: true }); }

    const res = await fetchBrapiQuotes(list.map((a) => ({ symbol: a.provider_id, kind: a.kind })), {
      token: env('BRAPI_TOKEN'), maxPerRequest: Number(env('BRAPI_MAX_TICKERS_PER_REQUEST') ?? '1'), dividends: true,
    });
    await addUsage(db, 'brapi', res.requests);
    const planLimited = res.errors.some((e) => e.planLimited) && res.quotes.every((q) => !q.dividends);
    if (planLimited) {
      await recordProviderSuccess(db, 'brapi', { dividends: false, dividends_checked_at: new Date().toISOString(), dividends_message: res.errors[0].error });
      await log.finish('skipped', { requests_made: res.requests, message: `Plano da brapi não cobre proventos: ${res.errors[0].error}` });
      return json(req, { skipped: true, reason: 'plan', message: res.errors[0].error });
    }
    const today = todayISO();
    const horizon = addDays(today, -45);
    let events = 0, receipts = 0, actions = 0;
    const { data: settingsRows } = await db.from('user_settings').select('user_id, jcp_withholding_rate, dividend_withholding_rate, notification_prefs');
    const settings = new Map((settingsRows ?? []).map((s: { user_id: string }) => [s.user_id, s as Record<string, unknown>]));
    for (const q of res.quotes) {
      const asset = list.find((a) => a.provider_id === q.provider_id);
      if (!asset || !q.dividends) continue;
      for (const d of q.dividends) {
        if (!d.record_date && !d.payment_date) continue;
        const { data: ev } = await db.from('dividend_events').upsert({
          asset_id: asset.id, type: d.type, announcement_date: d.announcement_date, record_date: d.record_date,
          ex_date: d.ex_date, payment_date: d.payment_date, amount_per_share: d.amount_per_share, source: 'brapi.dev',
          verified: d.verified, raw: d.raw,
        }, { onConflict: 'asset_id,type,record_date,payment_date,amount_per_share', ignoreDuplicates: false }).select('id').maybeSingle();
        const eventId = (ev as { id: string } | null)?.id;
        if (!eventId) continue;
        events++;
        const recordDate = d.record_date ?? d.ex_date;
        if (!recordDate || (d.payment_date ?? recordDate) < horizon) continue;
        // quantidade elegível na data-com por carteira
        const { data: holders } = await db.rpc('holders_at', { p_asset: asset.id, p_date: recordDate });
        for (const h of (holders ?? []) as { portfolio_id: string; user_id: string; quantity: number }[]) {
          const s = settings.get(h.user_id) ?? {};
          const rate = d.type === 'jcp' ? Number(s.jcp_withholding_rate ?? 0.175) : d.type === 'dividend' ? Number(s.dividend_withholding_rate ?? 0) : 0;
          const gross = Math.round(Number(h.quantity) * d.amount_per_share * 100) / 100;
          const tax = Math.round(gross * rate * 100) / 100;
          const status = d.payment_date && d.payment_date < today ? 'pending' : 'announced';
          const { data: ins, error } = await db.from('dividend_receipts').insert({
            user_id: h.user_id, portfolio_id: h.portfolio_id, asset_id: asset.id, event_id: eventId, type: d.type,
            announcement_date: d.announcement_date, record_date: d.record_date, ex_date: d.ex_date, payment_date: d.payment_date,
            eligible_quantity: h.quantity, amount_per_share: d.amount_per_share, gross_amount: gross, withheld_tax: tax,
            net_amount: gross - tax, status, source: 'auto',
            notes: d.type === 'jcp' ? `IRRF estimado de ${(rate * 100).toLocaleString('pt-BR')}% sobre JCP.` : null,
          }).select('id').maybeSingle();
          if (!error && ins) {
            receipts++;
            await db.from('notifications').insert({
              user_id: h.user_id, kind: 'dividend_announced',
              title: `${asset.ticker}: provento anunciado`,
              body: `R$ ${d.amount_per_share.toLocaleString('pt-BR', { maximumFractionDigits: 8 })} por cota (data-com ${recordDate.split('-').reverse().join('/')}), previsão de ${(gross - tax).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`,
              data: { receipt_id: (ins as { id: string }).id, asset_id: asset.id }, dedupe_key: `div-ann:${eventId}:${h.portfolio_id}`,
            });
          }
        }
      }
      for (const a of q.corporate_actions ?? []) {
        const { error } = await db.from('corporate_actions').upsert({
          asset_id: asset.id, type: a.type, factor: a.factor, ex_date: a.ex_date, announced_date: a.announced_date, source: 'brapi.dev', raw: a.raw,
        }, { onConflict: 'asset_id,type,ex_date,factor', ignoreDuplicates: true });
        if (!error) actions++;
      }
    }
    await recordProviderSuccess(db, 'brapi', { dividends: true, dividends_checked_at: new Date().toISOString() });
    await log.finish(res.errors.length ? 'partial' : 'success', {
      items_total: list.length, items_ok: res.quotes.length, items_failed: res.errors.length, requests_made: res.requests,
      message: `${events} eventos, ${receipts} novos proventos previstos, ${actions} eventos societários.`,
      details: { errors: res.errors.slice(0, 20) },
    });
    return json(req, { events, receipts, actions, errors: res.errors });
  } catch (e) {
    await log.finish('error', { message: (e as Error).message });
    return json(req, { error: (e as Error).message }, 500);
  }
});
