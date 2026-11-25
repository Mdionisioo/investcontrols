// Gera notificações internas (alertas de preço, proventos, vencimentos, lembretes, metas, falhas)
// e envia Web Push quando o usuário habilitou e o servidor tem chaves VAPID.
// Com JWT de usuário e { "test": true }, envia uma notificação de teste para o próprio usuário.
import { adminClient } from '../_shared/supabase.ts';
import { isCronRequest, requireUser } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { startJob } from '../_shared/log.ts';
import { pushConfigured, sendPushToUser } from '../_shared/push.ts';
import { fetchAll } from '../_shared/fetchAll.ts';
import { evaluatePortfolios } from '../_shared/portfolioData.ts';
import { addDays, nowInSaoPaulo, todayISO } from '../_shared/domain/dates.ts';

type Prefs = Record<string, unknown>;
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (d: string) => d.split('-').reverse().join('/');

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const db = adminClient();
  if (!isCronRequest(req)) {
    try {
      const user = await requireUser(req);
      const body = await req.json().catch(() => ({})) as { test?: boolean };
      if (!body.test) return json(req, { error: 'Operação não suportada.' }, 400);
      await db.from('notifications').insert({ user_id: user.id, kind: 'investment_reminder', title: 'Notificação de teste', body: 'As notificações do InvestControl estão funcionando.', data: { test: true } });
      const push = await sendPushToUser(db, user.id, { title: 'InvestControl', body: 'Notificação de teste recebida com sucesso.', url: '/notificacoes', tag: 'test' });
      return json(req, { ok: true, push, push_configured: pushConfigured() });
    } catch (e) {
      return json(req, { error: (e as Error).message }, 401);
    }
  }

  const log = await startJob(db, 'notifications-dispatch');
  const today = todayISO();
  const sp = nowInSaoPaulo();
  let created = 0;
  const insert = async (row: Record<string, unknown>) => {
    const { error } = await db.from('notifications').insert(row);
    if (!error) created++;
  };
  try {
    const settings = await fetchAll<{ user_id: string; notification_prefs: Prefs }>((a, b) => db.from('user_settings').select('user_id, notification_prefs').range(a, b));
    const prefsOf = new Map(settings.map((s) => [s.user_id, s.notification_prefs ?? {}]));
    const on = (u: string, k: string) => (prefsOf.get(u) ?? {})[k] !== false;

    // 1) Alertas de preço e preço-alvo da watchlist
    const alerts = await fetchAll<{ id: string; user_id: string; asset_id: string; kind: string; threshold: number; assets: { ticker: string } }>((a, b) =>
      db.from('alerts').select('id, user_id, asset_id, kind, threshold, assets(ticker)').eq('active', true).range(a, b));
    const watch = await fetchAll<{ id: string; user_id: string; asset_id: string; target_price: number | null; assets: { ticker: string } }>((a, b) =>
      db.from('watchlist').select('id, user_id, asset_id, target_price, assets(ticker)').not('target_price', 'is', null).range(a, b));
    const assetIds = [...new Set([...alerts.map((a) => a.asset_id), ...watch.map((w) => w.asset_id)])];
    const quotes = assetIds.length ? await fetchAll<{ asset_id: string; price: number | null; status: string }>((a, b) => db.from('quotes').select('asset_id, price, status').in('asset_id', assetIds).range(a, b)) : [];
    const price = new Map(quotes.filter((q) => q.price != null && q.status === 'ok').map((q) => [q.asset_id, Number(q.price)]));
    for (const a of alerts) {
      const p = price.get(a.asset_id);
      if (p == null || !on(a.user_id, 'price_below_target')) continue;
      const hit = a.kind === 'price_below' ? p <= Number(a.threshold) : p >= Number(a.threshold);
      if (!hit) continue;
      await insert({ user_id: a.user_id, kind: 'price_below_target', title: `${a.assets.ticker}: alerta de preço`,
        body: `Cotação ${brl(p)} ${a.kind === 'price_below' ? 'abaixo' : 'acima'} de ${brl(Number(a.threshold))}.`,
        data: { asset_id: a.asset_id, alert_id: a.id }, dedupe_key: `alert:${a.id}:${today}` });
      await db.from('alerts').update({ last_triggered_at: new Date().toISOString() }).eq('id', a.id);
    }
    for (const w of watch) {
      const p = price.get(w.asset_id);
      if (p == null || w.target_price == null || !on(w.user_id, 'price_below_target')) continue;
      if (p <= Number(w.target_price)) {
        await insert({ user_id: w.user_id, kind: 'price_below_target', title: `${w.assets.ticker} atingiu o preço-alvo`,
          body: `Cotação ${brl(p)} ≤ preço-alvo ${brl(Number(w.target_price))}.`, data: { asset_id: w.asset_id }, dedupe_key: `watch:${w.id}:${today}` });
      }
    }

    // 2) Proventos: próximos pagamentos (3 dias) e pendentes de confirmação
    const receipts = await fetchAll<{ id: string; user_id: string; status: string; payment_date: string | null; net_amount: number; assets: { ticker: string } }>((a, b) =>
      db.from('dividend_receipts').select('id, user_id, status, payment_date, net_amount, assets(ticker)').in('status', ['announced', 'pending']).range(a, b));
    for (const r of receipts) {
      if (!r.payment_date) continue;
      if (r.payment_date >= today && r.payment_date <= addDays(today, 3) && on(r.user_id, 'dividend_upcoming')) {
        await insert({ user_id: r.user_id, kind: 'dividend_upcoming', title: `${r.assets.ticker}: pagamento próximo`,
          body: `Previsão de ${brl(Number(r.net_amount))} em ${br(r.payment_date)}.`, data: { receipt_id: r.id }, dedupe_key: `div-up:${r.id}` });
      }
      if (r.payment_date < today && on(r.user_id, 'dividend_pending_confirmation')) {
        if (r.status === 'announced') await db.from('dividend_receipts').update({ status: 'pending' }).eq('id', r.id);
        await insert({ user_id: r.user_id, kind: 'dividend_pending_confirmation', title: `${r.assets.ticker}: confirme o recebimento`,
          body: `O pagamento previsto para ${br(r.payment_date)} (${brl(Number(r.net_amount))}) aguarda confirmação.`, data: { receipt_id: r.id }, dedupe_key: `div-pend:${r.id}` });
      }
    }

    // 3) Vencimentos de renda fixa (30 e 7 dias)
    const fis = await fetchAll<{ id: string; user_id: string; maturity_date: string | null; assets: { name: string } }>((a, b) =>
      db.from('fixed_income_positions').select('id, user_id, maturity_date, assets(name)').not('maturity_date', 'is', null).range(a, b));
    for (const f of fis) {
      if (!f.maturity_date || !on(f.user_id, 'fixed_income_maturity')) continue;
      for (const days of [30, 7]) {
        if (f.maturity_date >= today && f.maturity_date <= addDays(today, days)) {
          await insert({ user_id: f.user_id, kind: 'fixed_income_maturity', title: `Vencimento em até ${days} dias`,
            body: `${f.assets.name} vence em ${br(f.maturity_date)}.`, data: { fixed_income_id: f.id }, dedupe_key: `fi:${f.id}:${days}` });
          break;
        }
      }
    }

    // 4) Lembrete de aporte mensal (no dia configurado, se ainda não houve compra no mês)
    const portfolios = await fetchAll<{ id: string; user_id: string; name: string; monthly_contribution: number }>((a, b) =>
      db.from('portfolios').select('id, user_id, name, monthly_contribution').eq('archived', false).range(a, b));
    const month = today.slice(0, 7);
    for (const p of portfolios) {
      const prefs = prefsOf.get(p.user_id) ?? {};
      const day = Number(prefs.reminder_day ?? 5);
      if (Number(today.slice(8, 10)) < day || !on(p.user_id, 'investment_reminder') || Number(p.monthly_contribution) <= 0) continue;
      const { count } = await db.from('transactions').select('id', { count: 'exact', head: true })
        .eq('portfolio_id', p.id).in('type', ['buy', 'deposit']).gte('trade_date', `${month}-01`);
      if ((count ?? 0) === 0) {
        await insert({ user_id: p.user_id, kind: 'investment_reminder', title: 'Lembrete de aporte',
          body: `Meta de aporte de ${brl(Number(p.monthly_contribution))} em "${p.name}" ainda sem compras neste mês. Veja a sugestão em Aportes.`,
          data: { portfolio_id: p.id }, dedupe_key: `remind:${p.id}:${month}` });
      } else if (on(p.user_id, 'monthly_contribution_goal')) {
        const { data: buys } = await db.from('transactions').select('net_amount, funding_source, type').eq('portfolio_id', p.id)
          .gte('trade_date', `${month}-01`).in('type', ['buy', 'deposit']);
        const invested = (buys ?? []).filter((b: { type: string; funding_source: string | null }) => b.type === 'deposit' || b.funding_source !== 'dividends')
          .reduce((s: number, b: { net_amount: number }) => s + Number(b.net_amount), 0);
        if (invested >= Number(p.monthly_contribution)) {
          await insert({ user_id: p.user_id, kind: 'monthly_contribution_goal', title: 'Meta mensal de aporte atingida',
            body: `Você aportou ${brl(invested)} em "${p.name}" neste mês.`, data: { portfolio_id: p.id }, dedupe_key: `goal-month:${p.id}:${month}` });
        }
      }
    }

    // 5) Metas financeiras atingidas
    const goals = await fetchAll<{ id: string; user_id: string; portfolio_id: string | null; name: string; kind: string; target_amount: number; manual_current: number | null }>((a, b) =>
      db.from('financial_goals').select('*').is('achieved_at', null).range(a, b));
    if (goals.length) {
      const evals = await evaluatePortfolios(db, portfolios.filter((p) => goals.some((g) => g.user_id === p.user_id)).map((p) => p.id));
      for (const g of goals) {
        const mine = evals.filter((e) => e.user_id === g.user_id && (!g.portfolio_id || e.portfolio_id === g.portfolio_id));
        let current: number | null = null;
        if (g.kind === 'net_worth') current = mine.reduce((s, e) => s + e.investments + e.balances.cash + e.balances.dividendBalance, 0);
        else if (g.kind === 'emergency_reserve') current = g.manual_current ?? mine.reduce((s, e) => s + e.balances.cash, 0);
        else if (g.kind === 'invested') current = mine.reduce((s, e) => s + e.investments, 0);
        else if (g.kind === 'custom') current = g.manual_current;
        if (current != null && current >= Number(g.target_amount) && on(g.user_id, 'financial_goal_reached')) {
          await db.from('financial_goals').update({ achieved_at: new Date().toISOString() }).eq('id', g.id);
          await insert({ user_id: g.user_id, kind: 'financial_goal_reached', title: 'Meta financeira atingida! 🎉',
            body: `"${g.name}": ${brl(current)} de ${brl(Number(g.target_amount))}.`, data: { goal_id: g.id }, dedupe_key: `goal:${g.id}` });
        }
      }
    }

    // 6) Falhas persistentes de atualização de cotações
    const { data: providers } = await db.from('provider_state').select('provider, consecutive_failures, last_error');
    const failing = (providers ?? []).filter((p: { consecutive_failures: number }) => p.consecutive_failures >= 3);
    if (failing.length) {
      for (const u of new Set(portfolios.map((p) => p.user_id))) {
        if (!on(u, 'quote_sync_failure')) continue;
        await insert({ user_id: u, kind: 'quote_sync_failure', title: 'Falha na atualização de cotações',
          body: failing.map((f: { provider: string; last_error: string }) => `${f.provider}: ${f.last_error}`).join(' · ').slice(0, 400),
          data: {}, dedupe_key: `sync-fail:${today}` });
      }
    }

    // 7) Web Push para notificações ainda não enviadas
    let pushed = 0;
    if (pushConfigured()) {
      const pending = await fetchAll<{ id: string; user_id: string; title: string; body: string; kind: string }>((a, b) =>
        db.from('notifications').select('id, user_id, title, body, kind').is('pushed_at', null).gte('created_at', new Date(Date.now() - 86400000).toISOString()).range(a, b));
      for (const n of pending) {
        const prefs = prefsOf.get(n.user_id) ?? {};
        if (prefs.push_enabled !== true || prefs[n.kind] === false) continue;
        if (sp.hour < 7 || sp.hour >= 22) continue; // horário silencioso
        const r = await sendPushToUser(db, n.user_id, { title: n.title, body: n.body, url: '/notificacoes', tag: n.kind });
        if (r.sent > 0) pushed++;
        await db.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', n.id);
      }
    }
    await log.finish('success', { items_ok: created, message: `${created} notificações criadas, ${pushed} enviadas por push.` });
    return json(req, { created, pushed });
  } catch (e) {
    await log.finish('error', { message: (e as Error).message });
    return json(req, { error: (e as Error).message }, 500);
  }
});
