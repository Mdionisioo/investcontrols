// Indicadores econômicos (BCB/SGS) e preços do Tesouro Direto (Tesouro Transparente).
import { adminClient } from '../_shared/supabase.ts';
import { isCronRequest, requireUser } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { startJob } from '../_shared/log.ts';
import { DAILY_SERIES, fetchSgs, windows, type SgsKey } from '../_shared/providers/bcb.ts';
import { fetchTreasuryRecent, treasuryDisplayName, treasuryProviderId } from '../_shared/providers/tesouro.ts';
import { addUsage, recordProviderFailure, recordProviderSuccess } from '../_shared/budget.ts';
import { addDays, todayISO } from '../_shared/domain/dates.ts';

const ALL: SgsKey[] = [...DAILY_SERIES, 'IPCA'];

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  if (!isCronRequest(req)) {
    try { await requireUser(req); } catch { return json(req, { error: 'Não autorizado.' }, 401); }
  }
  const body = await req.json().catch(() => ({})) as { only?: 'bcb' | 'tesouro'; tesouro_bytes?: number };
  const db = adminClient();
  const out: Record<string, unknown> = {};

  if (body.only !== 'tesouro') {
    const log = await startJob(db, 'sync-indicators:bcb', 'bcb');
    let ok = 0, failed = 0, requests = 0, inserted = 0;
    const errors: string[] = [];
    const today = todayISO();
    for (const key of ALL) {
      const { data: last } = await db.from('economic_indicators').select('date').eq('series', key).order('date', { ascending: false }).limit(1).maybeSingle();
      // primeira carga: 10 anos (diárias) / 12 anos (IPCA); depois, incremental com 10 dias de sobreposição
      const from = last?.date ? addDays(last.date as string, -10) : addDays(today, key === 'IPCA' ? -365 * 12 : -365 * 10 + 5);
      let seriesOk = true;
      for (const [a, b] of windows(from, today)) {
        const res = await fetchSgs(key, a, b);
        requests += res.requests;
        if (!res.ok) { seriesOk = false; errors.push(`${key}: ${res.error}`); break; }
        const rows = res.points.map((p) => ({ series: key, date: p.date, value: p.value, source: 'BCB/SGS' }));
        for (let i = 0; i < rows.length; i += 1000) {
          const { error } = await db.from('economic_indicators').upsert(rows.slice(i, i + 1000));
          if (error) { seriesOk = false; errors.push(`${key}: ${error.message}`); break; }
          inserted += Math.min(1000, rows.length - i);
        }
      }
      if (seriesOk) ok++; else failed++;
    }
    await addUsage(db, 'bcb', requests);
    if (failed === 0) await recordProviderSuccess(db, 'bcb');
    else await recordProviderFailure(db, 'bcb', errors.join('; '));
    await log.finish(failed ? (ok ? 'partial' : 'error') : 'success', {
      items_total: ALL.length, items_ok: ok, items_failed: failed, requests_made: requests,
      message: errors[0], details: { rows_upserted: inserted, errors },
    });
    out.bcb = { ok, failed, requests, inserted, errors };
  }

  if (body.only !== 'bcb') {
    const log = await startJob(db, 'sync-indicators:tesouro', 'tesouro');
    const res = await fetchTreasuryRecent(Math.min(Math.max(body.tesouro_bytes ?? 200_000, 50_000), 8_000_000));
    await addUsage(db, 'tesouro', res.requests);
    if (!res.ok || !res.rows.length) {
      await recordProviderFailure(db, 'tesouro', res.error ?? 'Arquivo vazio');
      await log.finish('error', { message: res.error ?? 'Arquivo vazio', requests_made: res.requests });
      out.tesouro = { error: res.error };
    } else {
      const latestDate = res.rows.reduce((m, r) => (r.base_date > m ? r.base_date : m), '');
      // catálogo público de títulos (todos os títulos da data mais recente)
      const latest = res.rows.filter((r) => r.base_date === latestDate);
      const catalogue = latest.map((r) => ({
        ticker: treasuryDisplayName(r.type, r.maturity), name: `${r.type} ${r.maturity.split('-').reverse().join('/')}`,
        kind: 'treasury', provider: 'tesouro', provider_id: treasuryProviderId(r.type, r.maturity), currency: 'BRL',
        treasury_type: r.type, maturity_date: r.maturity, min_lot: 0.01, quantity_decimals: 2, min_investment: 0,
      }));
      const { data: existing } = await db.from('assets').select('id, provider_id').eq('provider', 'tesouro').is('owner_id', null);
      const known = new Map((existing ?? []).map((a: { id: string; provider_id: string }) => [a.provider_id, a.id]));
      const toInsert = catalogue.filter((c) => !known.has(c.provider_id));
      if (toInsert.length) {
        const { data: ins } = await db.from('assets').insert(toInsert).select('id, provider_id');
        for (const a of ins ?? []) known.set(a.provider_id, a.id);
      }
      const now = new Date().toISOString();
      const quotes = latest.filter((r) => known.has(treasuryProviderId(r.type, r.maturity)) && r.pu_base).map((r) => ({
        asset_id: known.get(treasuryProviderId(r.type, r.maturity)), price: r.pu_base, currency: 'BRL',
        quote_time: `${r.base_date}T12:00:00-03:00`, fetched_at: now, last_attempt_at: now, source: 'Tesouro Transparente',
        market_state: 'closed', delay_minutes: null, status: 'ok', error: null, consecutive_failures: 0, updated_at: now,
        indicators: { base_date: r.base_date, buy_rate: r.buy_rate, sell_rate: r.sell_rate, pu_buy: r.pu_buy, pu_sell: r.pu_sell, source_last_modified: res.lastModified },
      }));
      if (quotes.length) await db.from('quotes').upsert(quotes);
      const history = res.rows.filter((r) => known.has(treasuryProviderId(r.type, r.maturity)) && r.pu_base).map((r) => ({
        asset_id: known.get(treasuryProviderId(r.type, r.maturity)), date: r.base_date, close: r.pu_base, source: 'Tesouro Transparente',
      }));
      for (let i = 0; i < history.length; i += 1000) await db.from('price_history').upsert(history.slice(i, i + 1000));
      await recordProviderSuccess(db, 'tesouro', { latest_base_date: latestDate });
      await log.finish('success', {
        items_total: latest.length, items_ok: quotes.length, requests_made: res.requests,
        message: `Data-base mais recente: ${latestDate.split('-').reverse().join('/')}`,
        details: { new_bonds: toInsert.length, history_rows: history.length, last_modified: res.lastModified },
      });
      out.tesouro = { latestDate, bonds: latest.length, newBonds: toInsert.length, historyRows: history.length };
    }
  }
  return json(req, out);
});
