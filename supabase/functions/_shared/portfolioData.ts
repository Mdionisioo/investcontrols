// Carrega os dados de carteiras (service role) e calcula avaliação/saldos com a biblioteca de domínio.
import type { SupabaseClient } from './supabase.ts';
import { fetchAll } from './fetchAll.ts';
import { valuePortfolio, type Holding } from './domain/valuation.ts';
import { computeBalances, type PortfolioBalances } from './domain/cashflows.ts';
import { indicatorsFromRows } from './domain/fixedIncome.ts';
import { addMonths, todayISO } from './domain/dates.ts';
import type { Asset, DividendReceipt, DividendReinvestment, FixedIncomeContract, PositionState, Quote, Transaction } from './domain/types.ts';

export interface PortfolioEvaluation {
  portfolio_id: string;
  user_id: string;
  holdings: Holding[];
  investments: number;
  balances: PortfolioBalances;
  unpriced: number;
  byCategory: Record<string, number>;
}

export async function evaluatePortfolios(db: SupabaseClient, portfolioIds: string[]): Promise<PortfolioEvaluation[]> {
  if (!portfolioIds.length) return [];
  const today = todayISO();
  const [portfolios, positions, txs, receipts, reinvest, fi] = await Promise.all([
    fetchAll<{ id: string; user_id: string }>((a, b) => db.from('portfolios').select('id, user_id').in('id', portfolioIds).range(a, b)),
    fetchAll<PositionState & { portfolio_id: string; user_id: string }>((a, b) => db.from('positions').select('*').in('portfolio_id', portfolioIds).range(a, b)),
    fetchAll<Transaction>((a, b) => db.from('transactions').select('*').in('portfolio_id', portfolioIds).order('trade_date').range(a, b)),
    fetchAll<DividendReceipt>((a, b) => db.from('dividend_receipts').select('*').in('portfolio_id', portfolioIds).range(a, b)),
    fetchAll<DividendReinvestment>((a, b) => db.from('dividend_reinvestments').select('*').in('portfolio_id', portfolioIds).range(a, b)),
    fetchAll<FixedIncomeContract & { portfolio_id: string }>((a, b) => db.from('fixed_income_positions').select('*').in('portfolio_id', portfolioIds).range(a, b)),
  ]);
  const assetIds = [...new Set(positions.map((p) => p.asset_id))];
  const userIds = [...new Set(portfolios.map((p) => p.user_id))];
  const [assets, quotes, userAssets, categories] = await Promise.all([
    assetIds.length ? fetchAll<Asset>((a, b) => db.from('assets').select('*').in('id', assetIds).range(a, b)) : [],
    assetIds.length ? fetchAll<Quote>((a, b) => db.from('quotes').select('*').in('asset_id', assetIds).range(a, b)) : [],
    fetchAll<{ user_id: string; asset_id: string; category_id: string | null }>((a, b) => db.from('user_assets').select('user_id, asset_id, category_id').in('user_id', userIds).range(a, b)),
    fetchAll<{ id: string; user_id: string; default_kind: string | null; sort_order: number }>((a, b) => db.from('asset_categories').select('id, user_id, default_kind, sort_order').in('user_id', userIds).order('sort_order').range(a, b)),
  ]);
  const minApplication = fi.map((f) => f.application_date).filter(Boolean).sort()[0] ?? addMonths(today, -1);
  const indicatorRows = await fetchAll<{ series: string; date: string; value: number }>((a, b) =>
    db.from('economic_indicators').select('series, date, value').in('series', ['CDI', 'SELIC', 'IPCA']).gte('date', addMonths(minApplication as string, -1)).order('date').range(a, b));
  const latest = async (series: string) => {
    const { data } = await db.from('economic_indicators').select('value').eq('series', series).order('date', { ascending: false }).limit(1).maybeSingle();
    return data ? Number(data.value) : null;
  };
  const [cdiAnnual, usd, eur] = await Promise.all([latest('CDI_ANUAL'), latest('USD_BRL'), latest('EUR_BRL')]);
  const ipcaRows = indicatorRows.filter((r) => r.series === 'IPCA').slice(-12);
  const ipca12m = ipcaRows.length === 12 ? (ipcaRows.reduce((acc, r) => acc * (1 + Number(r.value) / 100), 1) - 1) * 100 : null;
  const indicators = indicatorsFromRows(indicatorRows);
  const fx = new Map<string, number>();
  if (usd) fx.set('USD', usd);
  if (eur) fx.set('EUR', eur);
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const quoteMap = new Map(quotes.map((q) => [q.asset_id, q]));

  return portfolios.map((p) => {
    const cat = new Map(userAssets.filter((u) => u.user_id === p.user_id).map((u) => [u.asset_id, u.category_id]));
    // sem preferência explícita: categoria padrão do tipo do ativo (mesma regra do app)
    for (const pos of positions.filter((x) => x.portfolio_id === p.id)) {
      if (cat.get(pos.asset_id)) continue;
      const kind = assetMap.get(pos.asset_id)?.kind;
      const def = categories.find((c) => c.user_id === p.user_id && c.default_kind === kind);
      cat.set(pos.asset_id, def?.id ?? null);
    }
    const ptx = txs.filter((t) => t.portfolio_id === p.id).map((t) => ({ ...t, quantity: num(t.quantity), unit_price: num(t.unit_price), gross_amount: num(t.gross_amount), net_amount: num(t.net_amount), fees: Number(t.fees), taxes: Number(t.taxes), factor: num(t.factor) }));
    const pRec = receipts.filter((r) => r.portfolio_id === p.id);
    const val = valuePortfolio({
      assets: assetMap,
      positions: positions.filter((x) => x.portfolio_id === p.id).map((x) => ({ ...x, quantity: Number(x.quantity), total_cost: Number(x.total_cost), unknown_cost_quantity: Number(x.unknown_cost_quantity), avg_price: num(x.avg_price), realized_result: Number(x.realized_result) })),
      quotes: quoteMap, categories: cat, fx,
      fixedIncome: new Map(fi.filter((f) => f.portfolio_id === p.id).map((f) => [f.asset_id, { ...f, indexer_pct: num(f.indexer_pct), fixed_rate: num(f.fixed_rate), custody_fee_rate: Number(f.custody_fee_rate ?? 0), manual_value: num(f.manual_value) }])),
      transactions: ptx, receipts: pRec, indicators, today, currentAnnualCdi: cdiAnnual, ipca12m,
    });
    const balances = computeBalances(ptx, pRec, reinvest.filter((r) => r.portfolio_id === p.id));
    const byCategory: Record<string, number> = {};
    for (const h of val.holdings) {
      const k = h.category_id ?? 'sem_categoria';
      byCategory[k] = (byCategory[k] ?? 0) + (h.market_value ?? 0);
    }
    return { portfolio_id: p.id, user_id: p.user_id, holdings: val.holdings, investments: val.total, balances, unpriced: val.unpriced, byCategory };
  });
}

function num(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
