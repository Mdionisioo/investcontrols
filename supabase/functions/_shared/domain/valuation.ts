// Avaliação da carteira: posições × cotações (com câmbio) + renda fixa pela curva/valor manual.
import type { Asset, DividendReceipt, FixedIncomeContract, PositionState, Quote, Transaction } from './types.ts';
import { valueFixedIncome, type FixedIncomeFlow, type FixedIncomeValuation, type Indicators } from './fixedIncome.ts';
import { quoteHealth, type QuoteHealth } from './quoteStatus.ts';
import type { ISODate } from './dates.ts';

export interface Holding {
  asset: Asset;
  position: PositionState;
  category_id: string | null;
  quote: Quote | null;
  health: QuoteHealth;
  price_brl: number | null;
  market_value: number | null;        // null = sem preço válido
  cost_basis: number | null;          // custo total (null se houver unidades com custo desconhecido)
  known_cost: number;
  unrealized: number | null;          // lucro/prejuízo não realizado
  unrealized_pct: number | null;
  day_change: number | null;          // variação diária em R$ (posição × variação)
  day_change_pct: number | null;
  dividends_total: number;            // proventos líquidos recebidos
  weight_total: number | null;        // % da carteira
  fixed_income?: FixedIncomeValuation;
  value_source: 'quote' | 'curve' | 'manual' | 'none';
}

export interface ValuationInput {
  assets: Map<string, Asset>;
  positions: PositionState[];
  quotes: Map<string, Quote>;
  categories: Map<string, string | null>;   // asset_id -> category_id
  fx: Map<string, number>;                  // 'USD' -> BRL por USD
  fixedIncome: Map<string, FixedIncomeContract>; // asset_id -> contrato
  transactions: Transaction[];
  receipts: DividendReceipt[];
  indicators: Indicators;
  today: ISODate;
  currentAnnualCdi?: number | null;
  ipca12m?: number | null;
  now?: Date;
}

export function valuePortfolio(input: ValuationInput): { holdings: Holding[]; total: number; unpriced: number } {
  const holdings: Holding[] = [];
  const divByAsset = new Map<string, number>();
  for (const r of input.receipts) {
    if (r.status === 'received') divByAsset.set(r.asset_id, (divByAsset.get(r.asset_id) ?? 0) + Number(r.net_amount));
  }
  for (const pos of input.positions) {
    if (pos.quantity <= 0) continue;
    const asset = input.assets.get(pos.asset_id);
    if (!asset) continue;
    const quote = input.quotes.get(asset.id) ?? null;
    const health = quoteHealth(quote, asset.kind, input.now);
    const contract = input.fixedIncome.get(asset.id);
    let price: number | null = null;
    let value: number | null = null;
    let source: Holding['value_source'] = 'none';
    let fi: FixedIncomeValuation | undefined;
    const fxRate = asset.currency === 'BRL' ? 1 : input.fx.get(asset.currency) ?? null;

    if (quote?.price != null && fxRate != null && asset.provider !== 'manual') {
      price = Number(quote.price) * fxRate;
      value = price * pos.quantity;
      source = 'quote';
    }
    if (contract) {
      const flows: FixedIncomeFlow[] = input.transactions
        .filter((t) => t.asset_id === asset.id && (t.type === 'buy' || t.type === 'redemption' || t.type === 'opening_balance'))
        .filter((t) => !(t.type === 'opening_balance' && t.cost_unknown))
        .map((t) => ({
          date: t.trade_date,
          kind: t.type === 'redemption' ? 'redemption' : 'application',
          amount: t.type === 'redemption' ? Number(t.gross_amount ?? 0) : Number(t.net_amount ?? t.gross_amount ?? 0),
        }));
      fi = valueFixedIncome(contract, flows, input.indicators, input.today, {
        currentAnnualCdi: input.currentAnnualCdi, ipca12m: input.ipca12m,
      });
      if (source !== 'quote') {
        if (fi.status === 'curve' && fi.gross_value != null) { value = fi.gross_value; source = 'curve'; }
        else if (fi.status === 'manual' && fi.gross_value != null) { value = fi.gross_value; source = 'manual'; }
      }
    }
    const costKnown = pos.unknown_cost_quantity <= 1e-9;
    const cost = costKnown ? pos.total_cost : null;
    const unrealized = value != null && cost != null ? value - cost : null;
    const dayChange = source === 'quote' && quote?.change != null && fxRate != null && sameTradingDay(quote, input.today)
      ? Number(quote.change) * fxRate * pos.quantity : null;
    holdings.push({
      asset, position: pos, category_id: input.categories.get(asset.id) ?? null, quote, health,
      price_brl: price, market_value: value, cost_basis: cost, known_cost: pos.total_cost,
      unrealized, unrealized_pct: unrealized != null && cost && cost > 0 ? (unrealized / cost) * 100 : null,
      day_change: dayChange,
      day_change_pct: dayChange != null && quote?.change_pct != null ? Number(quote.change_pct) : null,
      dividends_total: divByAsset.get(asset.id) ?? 0,
      weight_total: null,
      fixed_income: fi,
      value_source: source,
    });
  }
  const total = holdings.reduce((s, h) => s + (h.market_value ?? 0), 0);
  for (const h of holdings) h.weight_total = h.market_value != null && total > 0 ? (h.market_value / total) * 100 : null;
  return { holdings, total, unpriced: holdings.filter((h) => h.market_value == null).length };
}

function sameTradingDay(q: Quote, today: ISODate): boolean {
  if (!q.quote_time) return false;
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(q.quote_time));
  return d === today || q.market_state === 'open';
}
