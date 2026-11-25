// Modelo consolidado da carteira atual: combina movimentações, posições, cotações, renda fixa,
// proventos e metas usando a biblioteca de domínio (mesmos cálculos usados no servidor).
import { useMemo } from 'react';
import { usePrefs } from '@/state/PrefsProvider';
import {
  useAssetTargets, useAssets, useCategories, useFixedIncome, useIndicators, useLatestIndicators, usePortfolios,
  usePositions, useQuotes, useReceipts, useReinvestments, useTargets, useTransactions, useUserAssets,
} from './queries';
import type { Asset, Category, FixedIncomeRow, UserAsset } from './types';
import { valuePortfolio, type Holding } from '@domain/valuation.ts';
import { computeBalances } from '@domain/cashflows.ts';
import { indicatorsFromRows } from '@domain/fixedIncome.ts';
import { computeAllocation } from '@domain/allocation.ts';
import { addMonths, todayISO } from '@domain/dates.ts';
import type { AllocationTarget } from '@domain/types.ts';

const CATEGORY_BY_PRODUCT: Record<string, string> = {
  cdb: 'CDB', lci: 'LCI', lca: 'LCA', cdi_account: 'Investimentos atrelados ao CDI',
  treasury_selic: 'Tesouro Selic', treasury_ipca: 'Tesouro IPCA+', treasury_ipca_semiannual: 'Tesouro IPCA+',
  treasury_prefixado: 'Tesouro Prefixado', treasury_prefixado_semiannual: 'Tesouro Prefixado',
};

export function defaultCategoryFor(asset: Asset, categories: Category[], fi?: FixedIncomeRow): string | null {
  const byName = (n: string) => categories.find((c) => c.name === n)?.id ?? null;
  if (fi && CATEGORY_BY_PRODUCT[fi.product_type]) return byName(CATEGORY_BY_PRODUCT[fi.product_type]);
  if (fi?.indexer === 'cdi') return byName('Investimentos atrelados ao CDI');
  if (asset.kind === 'treasury') {
    const t = (asset.treasury_type ?? asset.name).toLowerCase();
    if (t.includes('selic')) return byName('Tesouro Selic');
    if (t.includes('ipca')) return byName('Tesouro IPCA+');
    if (t.includes('prefixado')) return byName('Tesouro Prefixado');
  }
  return categories.find((c) => c.default_kind === asset.kind)?.id ?? byName('Outros investimentos');
}

export function categoryResolver(categories: Category[], userAssets: UserAsset[], fiRows: FixedIncomeRow[]) {
  const ua = new Map(userAssets.map((u) => [u.asset_id, u]));
  const fi = new Map(fiRows.map((f) => [f.asset_id, f]));
  return (asset: Asset) => ua.get(asset.id)?.category_id ?? defaultCategoryFor(asset, categories, fi.get(asset.id));
}

export function usePortfolioModel() {
  const { portfolioId: pid } = usePrefs();
  const portfolios = usePortfolios();
  const txs = useTransactions(pid);
  const positions = usePositions(pid);
  const receipts = useReceipts(pid);
  const reinvestments = useReinvestments(pid);
  const fi = useFixedIncome(pid);
  const categories = useCategories();
  const userAssets = useUserAssets();
  const targets = useTargets(pid);
  const assetTargets = useAssetTargets(pid);
  const latest = useLatestIndicators();

  const assetIds = useMemo(() => [
    ...(positions.data ?? []).map((p) => p.asset_id),
    ...(txs.data ?? []).map((t) => t.asset_id).filter((x): x is string => !!x),
    ...(receipts.data ?? []).map((r) => r.asset_id),
    ...(fi.data ?? []).map((f) => f.asset_id),
  ], [positions.data, txs.data, receipts.data, fi.data]);
  const assets = useAssets(assetIds);
  const quotedIds = useMemo(() => [...(assets.data?.values() ?? [])].filter((a) => a.provider !== 'manual').map((a) => a.id), [assets.data]);
  const quotes = useQuotes(quotedIds);
  const minApp = useMemo(() => (fi.data ?? []).map((f) => f.application_date).filter(Boolean).sort()[0] ?? addMonths(todayISO(), -1), [fi.data]);
  const indicators = useIndicators(fi.data?.length ? ['CDI', 'SELIC', 'IPCA'] : [], addMonths(minApp as string, -1));

  const loading = [portfolios, txs, positions, receipts, reinvestments, fi, categories, userAssets, targets, assetTargets, assets].some((x) => x.isLoading);
  const error = [portfolios, txs, positions, receipts, reinvestments, fi, categories, userAssets, targets, assets].find((x) => x.error)?.error ?? null;

  const model = useMemo(() => {
    if (!assets.data || !positions.data || !txs.data || !categories.data || !userAssets.data || !fi.data || !receipts.data || !reinvestments.data) return null;
    const today = todayISO();
    const catOf = categoryResolver(categories.data, userAssets.data, fi.data);
    const catMap = new Map<string, string | null>();
    for (const a of assets.data.values()) catMap.set(a.id, catOf(a));
    const fx = new Map<string, number>();
    if (latest.data?.USD_BRL) fx.set('USD', latest.data.USD_BRL.value);
    if (latest.data?.EUR_BRL) fx.set('EUR', latest.data.EUR_BRL.value);
    const valuation = valuePortfolio({
      assets: assets.data,
      positions: positions.data,
      quotes: quotes.data ?? new Map(),
      categories: catMap,
      fx,
      fixedIncome: new Map(fi.data.map((f) => [f.asset_id, f])),
      transactions: txs.data,
      receipts: receipts.data,
      indicators: indicatorsFromRows(indicators.data ?? []),
      today,
      currentAnnualCdi: latest.data?.CDI_ANUAL?.value ?? null,
      ipca12m: latest.data?.IPCA_12M?.value ?? null,
    });
    const balances = computeBalances(txs.data, receipts.data, reinvestments.data);
    const targetList: AllocationTarget[] = (targets.data ?? []).map((t) => ({
      id: t.id, portfolio_id: t.portfolio_id, name: t.name, target_pct: Number(t.target_pct), tolerance_pct: Number(t.tolerance_pct),
      color: t.color, sort_order: t.sort_order, category_ids: t.allocation_target_categories.map((c) => c.category_id),
    }));
    const allocation = computeAllocation(
      valuation.holdings.map((h) => ({ asset_id: h.asset.id, ticker: h.asset.ticker, name: h.asset.name, category_id: h.category_id, value: h.market_value })),
      targetList,
      (assetTargets.data ?? []).map((t) => ({ asset_id: t.asset_id, target_pct: Number(t.target_pct) })),
    );
    const holdings = valuation.holdings;
    const withCost = holdings.filter((h) => h.cost_basis != null && h.market_value != null);
    const unrealized = withCost.reduce((s, h) => s + (h.unrealized ?? 0), 0);
    const unrealizedBase = withCost.reduce((s, h) => s + (h.cost_basis ?? 0), 0);
    const dayChange = holdings.reduce((s, h) => s + (h.day_change ?? 0), 0);
    const dayBase = holdings.reduce((s, h) => s + (h.day_change != null && h.market_value != null ? h.market_value - h.day_change : 0), 0);
    const realized = positions.data.reduce((s, p) => s + Number(p.realized_result), 0);
    const realizedComplete = positions.data.every((p) => p.realized_result_complete);
    const lastQuote = [...(quotes.data?.values() ?? [])].map((q) => q.fetched_at).filter(Boolean).sort().at(-1) ?? null;
    const unknownCostHoldings = holdings.filter((h) => h.position.unknown_cost_quantity > 0);
    const categoryById = new Map(categories.data.map((c) => [c.id, c]));
    return {
      today,
      holdings,
      investments: valuation.total,
      patrimony: valuation.total + balances.cash + balances.dividendBalance,
      balances,
      allocation,
      targets: targetList,
      unrealized,
      unrealizedPct: unrealizedBase > 0 ? (unrealized / unrealizedBase) * 100 : null,
      unrealizedPartial: unknownCostHoldings.length > 0 || holdings.some((h) => h.market_value == null),
      realized,
      realizedComplete,
      dayChange,
      dayChangePct: dayBase > 0 ? (dayChange / dayBase) * 100 : null,
      lastQuote,
      unpriced: holdings.filter((h) => h.market_value == null),
      unknownCostHoldings,
      categoryById,
      categoryOf: catOf,
      byAsset: new Map<string, Holding>(holdings.map((h) => [h.asset.id, h])),
    };
  }, [assets.data, positions.data, txs.data, categories.data, userAssets.data, fi.data, receipts.data, reinvestments.data, quotes.data, latest.data, indicators.data, targets.data, assetTargets.data]);

  const portfolio = portfolios.data?.find((p) => p.id === pid) ?? null;
  return {
    pid, portfolio, loading, error, model,
    data: {
      transactions: txs.data ?? [], positions: positions.data ?? [], receipts: receipts.data ?? [], reinvestments: reinvestments.data ?? [],
      fixedIncome: fi.data ?? [], categories: categories.data ?? [], userAssets: userAssets.data ?? [], targets: targets.data ?? [],
      assetTargets: assetTargets.data ?? [], assets: assets.data ?? new Map<string, Asset>(), quotes: quotes.data ?? new Map(),
      latest: latest.data ?? {},
    },
    quotesUpdatedAt: quotes.dataUpdatedAt,
  };
}

export type PortfolioModel = NonNullable<ReturnType<typeof usePortfolioModel>['model']>;
