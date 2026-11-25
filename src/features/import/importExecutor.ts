// Executa um plano de importação revisado pelo usuário. Idempotente: registros recebem chaves
// externas (external_ref / dedupe_key), então reimportar o mesmo arquivo não duplica dados.
import { supabase } from '@/lib/supabase';
import { callFunction } from '@/lib/functions';
import type { Asset, Category } from '@/data/types';
import type { ImportPlan, PlanAsset } from './spreadsheetMapper';

export interface ImportDecisions {
  referenceDate: string;
  includePossibleDuplicates: number[];   // índices de proventos "possivelmente duplicados" a importar
  replaceTargets: boolean;
  importAssetTargets: boolean;
  importWatchlist: boolean;
  importEstimates: boolean;
  importFixedIncome: boolean;
  brokerId: string | null;
}

export interface ImportResult {
  importId: string;
  assets: number;
  transactions: number;
  receipts: number;
  fixedIncome: number;
  watchlist: number;
  errors: string[];
  positionsCheck: { ticker: string; expected: number; actual: number }[];
}

type Progress = (step: string, pct: number) => void;

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export async function executeImport(
  plan: ImportPlan, d: ImportDecisions,
  ctx: { portfolioId: string; userId: string; categories: Category[]; fileName: string; fileHash: string },
  progress: Progress = () => {},
): Promise<ImportResult> {
  const errors: string[] = [];
  const catId = (name: string) => ctx.categories.find((c) => c.name === name)?.id ?? null;

  // 1) Ativos públicos validados na fonte (brapi / CoinGecko) -------------------------------
  progress('Validando ativos nas fontes de dados', 5);
  const publicItems = new Map<string, { provider: string; provider_id: string }>();
  const wanted = [...plan.assets, ...(d.importWatchlist ? plan.watchlist : [])] as (PlanAsset | ImportPlan['watchlist'][number])[];
  for (const a of wanted) {
    if ((a.provider === 'brapi' || a.provider === 'coingecko') && a.providerId) publicItems.set(`${a.provider}:${a.providerId}`, { provider: a.provider, provider_id: a.providerId });
  }
  const assetByKey = new Map<string, Asset>();
  const byProvider = new Map<string, Asset>();
  for (const part of chunk([...publicItems.values()], 40)) {
    const r = await callFunction<{ assets: Asset[]; errors: string[] }>('asset-search', { method: 'POST', body: { register: part } });
    for (const a of r.assets) byProvider.set(`${a.provider}:${a.provider_id}`, a);
    errors.push(...r.errors);
  }
  for (const a of wanted) {
    const found = a.providerId ? byProvider.get(`${a.provider}:${a.providerId}`) : undefined;
    if (found) assetByKey.set(a.key, found);
  }

  // 2) Histórico de importação ---------------------------------------------------------------
  const { data: hist, error: hErr } = await supabase.from('import_history').insert({
    portfolio_id: ctx.portfolioId, kind: 'xlsx', file_name: ctx.fileName, file_hash: ctx.fileHash, status: 'completed', summary: { started: new Date().toISOString() },
  }).select('id').single();
  if (hErr) throw hErr;
  const importId = hist.id as string;

  // 3) Ativos privados de renda fixa (valores informados na planilha) ------------------------
  progress('Criando posições de renda fixa', 20);
  const fiAssets: { plan: ImportPlan['fixedIncome'][number]; asset: Asset }[] = [];
  if (d.importFixedIncome) {
    for (const f of plan.fixedIncome) {
      const ticker = f.name.toUpperCase().replace(/\s+/g, '-').slice(0, 30);
      const { data: existing } = await supabase.from('assets').select('*').eq('owner_id', ctx.userId).eq('ticker', ticker).maybeSingle();
      let asset = existing as Asset | null;
      if (!asset) {
        const { data, error } = await supabase.from('assets').insert({
          owner_id: ctx.userId, ticker, name: `${f.name} (importado da planilha)`, kind: 'fixed_income', provider: 'manual', currency: 'BRL',
          min_lot: 0.01, quantity_decimals: 2, metadata: { source: 'xlsx', product_type: f.productType },
        }).select('*').single();
        if (error) { errors.push(`${f.name}: ${error.message}`); continue; }
        asset = data as Asset;
      }
      fiAssets.push({ plan: f, asset });
      assetByKey.set(f.key, asset);
    }
  }

  // 4) Categorias por ativo ------------------------------------------------------------------
  progress('Classificando ativos por categoria', 30);
  const uaRows: { asset_id: string; category_id: string | null }[] = [];
  for (const a of plan.assets) {
    const asset = assetByKey.get(a.key);
    if (!asset) continue;
    const name = asset.kind === 'fiagro' ? 'FIAGROs' : asset.kind === 'fii' ? 'FIIs' : asset.kind === 'etf' ? 'ETFs' : asset.kind === 'bdr' ? 'BDRs' : a.categoryName;
    uaRows.push({ asset_id: asset.id, category_id: catId(name) });
  }
  for (const f of fiAssets) uaRows.push({ asset_id: f.asset.id, category_id: catId(f.plan.categoryName) });
  if (uaRows.length) {
    const { error } = await supabase.from('user_assets').upsert(uaRows, { onConflict: 'user_id,asset_id', ignoreDuplicates: true });
    if (error) errors.push(`Categorias: ${error.message}`);
  }

  // 5) Proventos recebidos (antes dos reinvestimentos, por causa do saldo de dividendos) -----
  progress('Importando proventos', 45);
  const include = new Set(d.includePossibleDuplicates);
  const receipts = plan.dividends
    .filter((x) => x.duplicateOf == null && (x.possibleDuplicateOf == null || include.has(x.idx)))
    .map((x) => {
      const asset = assetByKey.get(x.assetKey);
      if (!asset) { errors.push(`Provento da linha ${x.sourceRow}: ativo não resolvido.`); return null; }
      const type = asset.kind === 'fiagro' ? 'fiagro_income' : asset.kind === 'fii' ? 'fii_income' : x.type;
      return {
        portfolio_id: ctx.portfolioId, asset_id: asset.id, type, payment_date: x.date, received_date: x.date,
        eligible_quantity: x.quantity, amount_per_share: x.perShare, gross_amount: x.total, withheld_tax: 0, net_amount: x.total,
        status: 'received', source: 'import', import_id: importId, broker_account_id: d.brokerId,
        dedupe_key: `xlsx:${asset.id}:${x.date}:${x.quantity}:${x.perShare}`,
        notes: `Importado da planilha (Controle de dividendos, linha ${x.sourceRow})${type === 'dividend' ? ' — a planilha não distingue dividendo de JCP' : ''}.`,
      };
    }).filter(Boolean) as Record<string, unknown>[];
  let receiptCount = 0;
  for (const part of chunk(receipts, 200)) {
    const { data, error } = await supabase.from('dividend_receipts').upsert(part, { onConflict: 'portfolio_id,dedupe_key', ignoreDuplicates: true, defaultToNull: false }).select('id');
    if (error) errors.push(`Proventos: ${error.message}`); else receiptCount += data?.length ?? 0;
  }

  // 6) Movimentações: saldos iniciais, compras e reinvestimentos ----------------------------
  progress('Importando saldos iniciais e compras', 65);
  const txs: Record<string, unknown>[] = [];
  for (const a of plan.assets) {
    const asset = assetByKey.get(a.key);
    if (!asset || a.openingQty <= 0) continue;
    txs.push({
      portfolio_id: ctx.portfolioId, asset_id: asset.id, type: 'opening_balance', trade_date: d.referenceDate, quantity: a.openingQty,
      cost_unknown: true, import_id: importId, broker_account_id: d.brokerId, external_ref: `xlsx:open:${asset.id}`,
      notes: `Saldo inicial importado (Portfólio: ${a.portfolioQty}; compras registradas: ${a.purchasedQty}). Custo de aquisição desconhecido.`,
    });
  }
  for (const p of plan.purchases) {
    if (p.duplicateOf != null) continue;
    const asset = assetByKey.get(p.assetKey);
    if (!asset) { errors.push(`Compra da linha ${p.sourceRow}: ativo não resolvido.`); continue; }
    txs.push({
      portfolio_id: ctx.portfolioId, asset_id: asset.id, type: 'buy', trade_date: p.date, quantity: p.quantity, unit_price: p.price,
      funding_source: p.isReinvestment ? 'dividends' : 'new_money', import_id: importId, broker_account_id: d.brokerId,
      external_ref: `xlsx:buy:${asset.id}:${p.date}:${p.quantity}:${p.price}`,
      notes: p.isReinvestment ? `Reinvestimento de dividendos (Controle de compra linha ${p.sourceRow} = Reinvestimento).` : `Importado (Controle de compra, linha ${p.sourceRow}).`,
    });
  }
  for (const r of plan.reinvestments) {
    if (r.matchedPurchase != null) continue;
    const asset = assetByKey.get(r.assetKey);
    if (!asset) continue;
    txs.push({
      portfolio_id: ctx.portfolioId, asset_id: asset.id, type: 'buy', trade_date: r.date, quantity: r.quantity, unit_price: r.price,
      funding_source: 'dividends', import_id: importId, broker_account_id: d.brokerId,
      external_ref: `xlsx:buy:${asset.id}:${r.date}:${r.quantity}:${r.price}`, notes: `Reinvestimento importado (linha ${r.sourceRow}).`,
    });
  }
  for (const f of fiAssets) {
    txs.push({
      portfolio_id: ctx.portfolioId, asset_id: f.asset.id, type: 'opening_balance', trade_date: d.referenceDate, quantity: 1,
      cost_unknown: true, import_id: importId, external_ref: `xlsx:open:${f.asset.id}`,
      notes: `Valor informado na planilha: R$ ${f.plan.value.toLocaleString('pt-BR')} (sem dados do contrato).`,
    });
  }
  let txCount = 0;
  // saldos iniciais primeiro, depois compras (ordem cronológica)
  const ordered = [...txs.filter((t) => t.type === 'opening_balance'), ...txs.filter((t) => t.type !== 'opening_balance')];
  for (const part of chunk(ordered, 200)) {
    // todas as linhas com as mesmas colunas (o PostgREST preencheria colunas ausentes com NULL)
    const rows = part.map((t) => ({ unit_price: null, funding_source: null, cost_unknown: false, broker_account_id: null, ...t }));
    const { data, error } = await supabase.from('transactions').upsert(rows, { onConflict: 'portfolio_id,external_ref', ignoreDuplicates: true, defaultToNull: false }).select('id');
    if (error) errors.push(`Movimentações: ${error.message}`); else txCount += data?.length ?? 0;
  }

  // 7) Contratos de renda fixa (incompletos, com valor manual) ------------------------------
  progress('Registrando renda fixa', 75);
  let fiCount = 0;
  for (const f of fiAssets) {
    const { error } = await supabase.from('fixed_income_positions').upsert({
      portfolio_id: ctx.portfolioId, asset_id: f.asset.id, product_type: f.plan.productType, indexer: f.plan.indexer,
      manual_value: f.plan.value, manual_value_date: f.plan.valueDate, tax_regime: 'regressive',
      custody_fee_rate: f.plan.productType.startsWith('treasury') ? 0.2 : 0,
      notes: 'Importado da planilha apenas com o valor. Complete taxa, datas e valor aplicado para cálculo automático.',
    }, { onConflict: 'portfolio_id,asset_id', ignoreDuplicates: true });
    if (error) errors.push(`${f.plan.name}: ${error.message}`); else fiCount++;
  }

  // 8) Metas ------------------------------------------------------------------------------
  progress('Aplicando metas de alocação', 85);
  if (d.replaceTargets && plan.targets.length) {
    await supabase.from('allocation_targets').delete().eq('portfolio_id', ctx.portfolioId);
    for (const [i, t] of plan.targets.entries()) {
      const { data, error } = await supabase.from('allocation_targets').insert({
        portfolio_id: ctx.portfolioId, name: t.name, target_pct: t.targetPct, tolerance_pct: t.tolerancePct, sort_order: i + 1,
        color: ctx.categories.find((c) => c.name === t.categories[0])?.color ?? null,
      }).select('id').single();
      if (error) { errors.push(`Meta ${t.name}: ${error.message}`); continue; }
      const links = t.categories.map((n) => catId(n)).filter(Boolean).map((cid) => ({ allocation_target_id: data.id, category_id: cid, portfolio_id: ctx.portfolioId }));
      if (links.length) {
        const { error: lErr } = await supabase.from('allocation_target_categories').insert(links);
        if (lErr) errors.push(`Meta ${t.name}: ${lErr.message}`);
      }
    }
  }
  if (d.importAssetTargets) {
    const rows = plan.assetTargets.filter((x) => x.pct != null && assetByKey.get(x.assetKey))
      .map((x) => ({ portfolio_id: ctx.portfolioId, asset_id: assetByKey.get(x.assetKey)!.id, target_pct: x.pct }));
    if (rows.length) {
      const { error } = await supabase.from('asset_targets').upsert(rows, { onConflict: 'portfolio_id,asset_id' });
      if (error) errors.push(`Metas individuais: ${error.message}`);
    }
  }

  // 9) Estimativas e watchlist ---------------------------------------------------------------
  progress('Importando estimativas e watchlist', 92);
  if (d.importEstimates && plan.estimates.length) {
    const rows = plan.estimates.filter((e) => assetByKey.get(e.assetKey)).map((e) => ({
      portfolio_id: ctx.portfolioId, asset_id: assetByKey.get(e.assetKey)!.id, amount_per_share: e.perShare, frequency: e.frequency,
      payment_day: e.paymentDay, source: 'planilha', notes: `Estimativa pessoal (aba Dividendos, linha ${e.sourceRow}).`,
    }));
    const { error } = await supabase.from('dividend_projections').upsert(rows, { onConflict: 'portfolio_id,asset_id' });
    if (error) errors.push(`Estimativas: ${error.message}`);
  }
  let watchCount = 0;
  if (d.importWatchlist) {
    const rows = plan.watchlist.filter((w) => assetByKey.get(w.key)).map((w) => ({ asset_id: assetByKey.get(w.key)!.id, user_segment: w.segment, extra: w.extra, notes: 'Importado da aba Recomendações.' }));
    const unique = [...new Map(rows.map((r) => [r.asset_id, r])).values()];
    const { data, error } = await supabase.from('watchlist').upsert(unique, { onConflict: 'user_id,asset_id', ignoreDuplicates: true }).select('id');
    if (error) errors.push(`Watchlist: ${error.message}`); else watchCount = data?.length ?? 0;
  }

  // 10) Conferência: posições resultantes × quantidades da planilha --------------------------
  progress('Conferindo posições', 97);
  const { data: positions } = await supabase.from('positions').select('asset_id, quantity').eq('portfolio_id', ctx.portfolioId);
  const posMap = new Map((positions ?? []).map((p: { asset_id: string; quantity: number }) => [p.asset_id, Number(p.quantity)]));
  const positionsCheck = plan.assets.filter((a) => a.inPortfolio && assetByKey.get(a.key)).map((a) => ({
    ticker: a.ticker ?? a.name, expected: Math.max(a.portfolioQty ?? 0, a.purchasedQty), actual: posMap.get(assetByKey.get(a.key)!.id) ?? 0,
  }));

  const result: ImportResult = { importId, assets: plan.assets.filter((a) => assetByKey.get(a.key)).length + fiAssets.length, transactions: txCount, receipts: receiptCount, fixedIncome: fiCount, watchlist: watchCount, errors, positionsCheck };
  await supabase.from('import_history').update({ summary: { ...result, finished: new Date().toISOString() }, status: errors.length && !txCount ? 'failed' : 'completed' }).eq('id', importId);
  progress('Concluído', 100);
  return result;
}

/** Desfaz uma importação (remove movimentações e proventos marcados com o import_id). */
export async function revertImport(importId: string) {
  const { error: e1 } = await supabase.from('transactions').delete().eq('import_id', importId);
  if (e1) throw e1;
  const { error: e2 } = await supabase.from('dividend_receipts').delete().eq('import_id', importId);
  if (e2) throw e2;
  await supabase.from('import_history').update({ status: 'reverted' }).eq('id', importId);
}
