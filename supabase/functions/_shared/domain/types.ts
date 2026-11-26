// Tipos de domínio compartilhados entre o app (React) e as Edge Functions (Deno).
import type { ISODate } from './dates.ts';

export type AssetKind =
  | 'stock' | 'fii' | 'fiagro' | 'etf' | 'bdr' | 'crypto' | 'treasury'
  | 'fixed_income' | 'international' | 'index' | 'other';

export type TxType =
  | 'buy' | 'sell' | 'deposit' | 'withdrawal' | 'transfer' | 'bonus' | 'split'
  | 'reverse_split' | 'amortization' | 'redemption' | 'opening_balance' | 'dividend_withdrawal';

export type FundingSource = 'new_money' | 'cash' | 'dividends';
export type DividendType = 'dividend' | 'jcp' | 'fii_income' | 'fiagro_income' | 'other';
export type DividendStatus = 'announced' | 'estimated' | 'pending' | 'received' | 'cancelled';
export type QuoteStatus = 'ok' | 'stale' | 'error' | 'unavailable';

export interface Transaction {
  id: string;
  portfolio_id: string;
  asset_id: string | null;
  broker_account_id?: string | null;
  to_broker_account_id?: string | null;
  type: TxType;
  trade_date: ISODate;
  quantity: number | null;
  unit_price: number | null;
  gross_amount: number | null;
  fees: number;
  taxes: number;
  net_amount: number | null;
  funding_source: FundingSource | null;
  factor: number | null;
  cost_unknown: boolean;
  notes?: string | null;
  created_at?: string;
  import_id?: string | null;
  external_ref?: string | null;
}

export interface Asset {
  id: string;
  owner_id: string | null;
  ticker: string;
  name: string;
  kind: AssetKind;
  provider: 'brapi' | 'coingecko' | 'tesouro' | 'finnhub' | 'manual';
  provider_id: string | null;
  currency: string;
  segment?: string | null;
  sector?: string | null;
  logo_url?: string | null;
  treasury_type?: string | null;
  maturity_date?: ISODate | null;
  min_lot: number;
  min_investment: number;
  quantity_decimals: number;
  metadata?: Record<string, unknown>;
}

export interface Quote {
  asset_id: string;
  price: number | null;
  change: number | null;
  change_pct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previous_close: number | null;
  volume?: number | null;
  currency: string;
  quote_time: string | null;
  fetched_at: string | null;
  last_attempt_at?: string | null;
  source: string | null;
  market_state: 'open' | 'closed' | 'pre' | 'post' | 'unknown' | null;
  delay_minutes: number | null;
  status: QuoteStatus;
  error: string | null;
  consecutive_failures?: number;
  indicators?: Record<string, unknown>;
}

export interface PositionState {
  asset_id: string;
  quantity: number;
  total_cost: number;            // custo das unidades com custo conhecido
  unknown_cost_quantity: number;
  avg_price: number | null;
  realized_result: number;
  realized_result_complete: boolean;
  first_trade_date: ISODate | null;
  last_trade_date: ISODate | null;
  tx_count: number;
}

export interface DividendReceipt {
  id: string;
  portfolio_id: string;
  asset_id: string;
  event_id?: string | null;
  type: DividendType;
  announcement_date: ISODate | null;
  record_date: ISODate | null;
  ex_date: ISODate | null;
  payment_date: ISODate | null;
  received_date: ISODate | null;
  eligible_quantity: number | null;
  amount_per_share: number | null;
  gross_amount: number;
  withheld_tax: number;
  net_amount: number;
  status: DividendStatus;
  source: 'manual' | 'import' | 'auto';
  notes?: string | null;
}

export interface DividendReinvestment {
  id: string;
  portfolio_id: string;
  transaction_id: string;
  dividend_receipt_id: string | null;
  amount: number;
  reinvested_on: ISODate;
}

export interface AllocationTarget {
  id: string;
  portfolio_id: string;
  name: string;
  target_pct: number;     // 0–100
  tolerance_pct: number;  // pontos percentuais
  color?: string | null;
  sort_order: number;
  category_ids: string[];
}

export interface AssetTarget {
  asset_id: string;
  target_pct: number; // % dentro da classe
}

export interface FixedIncomeContract {
  id: string;
  asset_id: string;
  product_type: string;
  indexer: 'cdi' | 'selic' | 'ipca' | 'prefixado' | 'none' | null;
  indexer_pct: number | null;
  fixed_rate: number | null;
  application_date: ISODate | null;
  maturity_date: ISODate | null;
  tax_regime: 'regressive' | 'exempt';
  custody_fee_rate: number;
  manual_value: number | null;
  manual_value_date: ISODate | null;
  institution?: string | null;
  liquidity?: string | null;
  liquidity_days?: number | null;
}

export interface IndicatorPoint {
  date: ISODate;
  value: number;
}

export interface SnapshotPoint {
  date: ISODate;
  total_value: number;
  investments_value: number;
  cash_balance: number;
  dividend_balance: number;
  net_contributions: number | null;
  has_unknown_cost: boolean;
  unpriced_assets: number;
}
