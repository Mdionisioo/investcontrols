// Linhas das tabelas (camada de dados do app).
import type {
  Asset, DividendReceipt, DividendReinvestment, FixedIncomeContract, PositionState, Quote, Transaction,
} from '@domain/types.ts';

export type { Asset, DividendReceipt, DividendReinvestment, PositionState, Quote, Transaction };

export interface Settings {
  user_id: string;
  theme: 'light' | 'dark' | 'system';
  hide_values: boolean;
  default_portfolio_id: string | null;
  reinvestment_policy: 'keep' | 'reinvest' | 'ask';
  quote_refresh_minutes: number;
  crypto_refresh_minutes: number;
  offline_cache_enabled: boolean;
  jcp_withholding_rate: number;
  dividend_withholding_rate: number;
  notification_prefs: Record<string, unknown>;
}

export interface Profile { id: string; display_name: string | null }

export interface Portfolio {
  id: string; user_id: string; name: string; description: string | null; is_default: boolean;
  monthly_contribution: number; rebalance_strategy: 'fixed' | 'smart' | 'manual'; allow_over_target: boolean; archived: boolean;
  created_at: string;
}

export interface Category { id: string; name: string; default_kind: Asset['kind'] | null; color: string | null; is_system: boolean; sort_order: number }
export interface Broker { id: string; name: string; institution: string | null; notes: string | null }
export interface UserAsset { id: string; asset_id: string; category_id: string | null; favorite: boolean; blocked_for_contributions: boolean; priority: boolean; custom_name: string | null; notes: string | null }

export interface PositionRow extends PositionState { portfolio_id: string; user_id: string; updated_at: string }

export interface FixedIncomeRow extends FixedIncomeContract {
  portfolio_id: string; broker_account_id: string | null; notes: string | null; created_at: string;
}

export interface TargetRow {
  id: string; portfolio_id: string; name: string; target_pct: number; tolerance_pct: number; color: string | null; sort_order: number;
  allocation_target_categories: { category_id: string }[];
}
export interface AssetTargetRow { id: string; portfolio_id: string; asset_id: string; target_pct: number }

export interface ProjectionRow { id: string; portfolio_id: string; asset_id: string; amount_per_share: number; frequency: string; payment_day: number | null; source: string; notes: string | null }

export interface SnapshotRow {
  id: string; portfolio_id: string; date: string; total_value: number; investments_value: number; cash_balance: number;
  dividend_balance: number; net_contributions: number | null; known_cost_basis: number | null; has_unknown_cost: boolean;
  unpriced_assets: number; by_category: Record<string, number>; source: string;
}

export interface WatchRow { id: string; asset_id: string; target_price: number | null; notes: string | null; user_segment: string | null; extra: Record<string, unknown>; created_at: string }
export interface GoalRow { id: string; portfolio_id: string | null; name: string; kind: 'net_worth' | 'invested' | 'monthly_dividends' | 'emergency_reserve' | 'custom'; target_amount: number; manual_current: number | null; target_date: string | null; achieved_at: string | null; created_at: string }
export interface AlertRow { id: string; asset_id: string; kind: 'price_below' | 'price_above'; threshold: number; active: boolean; last_triggered_at: string | null }
export interface NotificationRow { id: string; kind: string; title: string; body: string; data: Record<string, unknown>; read_at: string | null; created_at: string }
export interface MonthlyContributionRow { id: string; portfolio_id: string; month: string; planned_amount: number; strategy: string; plan: Record<string, unknown>; status: string; notes: string | null; created_at: string }
export interface SyncLogRow { id: number; job: string; provider: string | null; started_at: string; finished_at: string | null; status: string; items_total: number; items_ok: number; items_failed: number; requests_made: number; message: string | null }
export interface ProviderStateRow { provider: string; backoff_until: string | null; consecutive_failures: number; last_success_at: string | null; last_error: string | null; last_error_at: string | null; capabilities: Record<string, unknown> }
export interface DividendEventRow { id: string; asset_id: string; type: string; announcement_date: string | null; record_date: string | null; ex_date: string | null; payment_date: string | null; amount_per_share: number; source: string }
export interface CorporateActionRow { id: string; asset_id: string; type: 'split' | 'reverse_split' | 'bonus'; factor: number; ex_date: string | null; announced_date: string | null; source: string }
export interface ImportHistoryRow { id: string; portfolio_id: string | null; kind: string; file_name: string | null; file_hash: string | null; status: string; summary: Record<string, unknown>; created_at: string }
