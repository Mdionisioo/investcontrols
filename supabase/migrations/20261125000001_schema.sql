-- =====================================================================
-- InvestControl — schema principal
-- Convenções:
--   * Valores monetários: numeric(24,8)  (exibidos com 2 casas)
--   * Quantidades: numeric(30,12)        (cripto com até 12 casas)
--   * Preços unitários: numeric(30,12)   (ex.: SHIB ≈ 0,00002 BRL)
--   * Percentuais de meta: numeric(9,4) em pontos percentuais (35 = 35%)
--   * Datas de negócio: date (fuso America/Sao_Paulo); instantes: timestamptz
--   * Dados públicos compartilhados (catálogo, cotações, indicadores) ficam
--     separados dos dados privados (user_id) e só o service_role escreve neles.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type public.asset_kind as enum (
  'stock', 'fii', 'fiagro', 'etf', 'bdr', 'crypto', 'treasury',
  'fixed_income', 'international', 'index', 'other'
);

create type public.tx_type as enum (
  'buy',                -- compra (inclui reinvestimento quando funding_source = 'dividends')
  'sell',               -- venda
  'deposit',            -- aporte em caixa da carteira
  'withdrawal',         -- saque do caixa da carteira
  'transfer',           -- transferência de custódia entre corretoras (neutra para a posição)
  'bonus',              -- bonificação (quantidade + custo atribuído)
  'split',              -- desdobramento (fator multiplica a quantidade)
  'reverse_split',      -- grupamento (fator divide a quantidade)
  'amortization',       -- amortização (devolução de capital: reduz custo)
  'redemption',         -- resgate (renda fixa / fundos)
  'opening_balance',    -- saldo inicial (pode ter custo desconhecido)
  'dividend_withdrawal' -- retirada de proventos da carteira de dividendos
);

create type public.funding_source as enum ('new_money', 'cash', 'dividends');

create type public.dividend_type as enum ('dividend', 'jcp', 'fii_income', 'fiagro_income', 'other');

create type public.dividend_status as enum ('announced', 'estimated', 'pending', 'received', 'cancelled');

create type public.quote_status as enum ('ok', 'stale', 'error', 'unavailable');

create type public.notification_kind as enum (
  'dividend_announced', 'dividend_upcoming', 'dividend_pending_confirmation',
  'fixed_income_maturity', 'monthly_contribution_goal', 'investment_reminder',
  'price_below_target', 'asset_concentration', 'allocation_off_target',
  'financial_goal_reached', 'quote_sync_failure'
);

-- ---------------------------------------------------------------------
-- Utilitários
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Perfil e configurações
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  hide_values boolean not null default false,
  default_portfolio_id uuid,
  reinvestment_policy text not null default 'ask' check (reinvestment_policy in ('keep', 'reinvest', 'ask')),
  quote_refresh_minutes integer not null default 30 check (quote_refresh_minutes between 30 and 1440),
  crypto_refresh_minutes integer not null default 5 check (crypto_refresh_minutes between 5 and 1440),
  offline_cache_enabled boolean not null default false,
  jcp_withholding_rate numeric(6,4) not null default 0.175 check (jcp_withholding_rate between 0 and 1),
  dividend_withholding_rate numeric(6,4) not null default 0 check (dividend_withholding_rate between 0 and 1),
  notification_prefs jsonb not null default '{
    "dividend_announced": true, "dividend_upcoming": true, "dividend_pending_confirmation": true,
    "fixed_income_maturity": true, "monthly_contribution_goal": true, "investment_reminder": true,
    "price_below_target": true, "asset_concentration": true, "allocation_off_target": true,
    "financial_goal_reached": true, "quote_sync_failure": true,
    "push_enabled": false, "reminder_day": 5, "concentration_threshold_pct": 25
  }'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.portfolios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text,
  is_default boolean not null default false,
  monthly_contribution numeric(24,8) not null default 300 check (monthly_contribution >= 0),
  rebalance_strategy text not null default 'smart' check (rebalance_strategy in ('fixed', 'smart', 'manual')),
  allow_over_target boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);
create unique index portfolios_one_default on public.portfolios (user_id) where is_default;

alter table public.user_settings
  add constraint user_settings_default_portfolio_fk
  foreign key (default_portfolio_id) references public.portfolios (id) on delete set null;

create table public.broker_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  institution text,
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.asset_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  default_kind public.asset_kind,
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_system boolean not null default false,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- ---------------------------------------------------------------------
-- Catálogo de ativos
--   owner_id NULL  -> ativo público (ação, FII, cripto, título público)
--   owner_id = uid -> ativo privado (CDB, LCI, conta remunerada, etc.)
-- ---------------------------------------------------------------------
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users (id) on delete cascade,
  ticker text not null check (char_length(ticker) between 1 and 60),
  name text not null check (char_length(name) between 1 and 200),
  kind public.asset_kind not null,
  provider text not null default 'manual' check (provider in ('brapi', 'coingecko', 'tesouro', 'finnhub', 'manual')),
  provider_id text,
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  segment text,
  sector text,
  logo_url text,
  isin text,
  treasury_type text,
  maturity_date date,
  min_lot numeric(30,12) not null default 1 check (min_lot > 0),
  min_investment numeric(24,8) not null default 0 check (min_investment >= 0),
  quantity_decimals integer not null default 0 check (quantity_decimals between 0 and 12),
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assets_public_provider check (owner_id is not null or provider_id is not null)
);
create unique index assets_public_provider_uq on public.assets (provider, provider_id) where owner_id is null;
create index assets_ticker_idx on public.assets (upper(ticker));
create index assets_owner_idx on public.assets (owner_id) where owner_id is not null;

-- Preferências do usuário por ativo (categoria, favorito, bloqueio para aportes)
create table public.user_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  category_id uuid references public.asset_categories (id) on delete set null,
  favorite boolean not null default false,
  blocked_for_contributions boolean not null default false,
  priority boolean not null default false,
  custom_name text,
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, asset_id)
);
create index user_assets_category_idx on public.user_assets (category_id);

-- ---------------------------------------------------------------------
-- Movimentações (fonte principal dos saldos)
-- ---------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid references public.assets (id) on delete restrict,
  broker_account_id uuid references public.broker_accounts (id) on delete set null,
  to_broker_account_id uuid references public.broker_accounts (id) on delete set null,
  type public.tx_type not null,
  trade_date date not null,
  quantity numeric(30,12) check (quantity is null or quantity > 0),
  unit_price numeric(30,12) check (unit_price is null or unit_price >= 0),
  gross_amount numeric(24,8) check (gross_amount is null or gross_amount >= 0),
  fees numeric(24,8) not null default 0 check (fees >= 0),
  taxes numeric(24,8) not null default 0 check (taxes >= 0),
  net_amount numeric(24,8),
  funding_source public.funding_source,
  factor numeric(30,12) check (factor is null or factor > 0),
  cost_unknown boolean not null default false,
  notes text check (char_length(notes) <= 2000),
  import_id uuid,
  external_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tx_asset_required check (
    (type in ('deposit', 'withdrawal', 'dividend_withdrawal') and asset_id is null)
    or (type not in ('deposit', 'withdrawal', 'dividend_withdrawal') and asset_id is not null)
  ),
  constraint tx_quantity_required check (
    type not in ('buy', 'sell', 'transfer', 'bonus', 'opening_balance', 'redemption') or quantity is not null
  ),
  constraint tx_factor_required check (type not in ('split', 'reverse_split') or factor is not null),
  constraint tx_amount_required check (
    type not in ('deposit', 'withdrawal', 'dividend_withdrawal', 'amortization') or gross_amount is not null
  ),
  constraint tx_funding_only_buy check (funding_source is null or type = 'buy'),
  constraint tx_cost_unknown_only_opening check (not cost_unknown or type = 'opening_balance'),
  constraint tx_transfer_brokers check (type <> 'transfer' or to_broker_account_id is not null)
);
create index transactions_portfolio_asset_idx on public.transactions (portfolio_id, asset_id, trade_date);
create index transactions_user_date_idx on public.transactions (user_id, trade_date desc);
alter table public.transactions add constraint transactions_external_ref_uq unique (portfolio_id, external_ref);

-- Saldos iniciais ficam em transactions (type = 'opening_balance'); esta view facilita consultas
create view public.opening_balances with (security_invoker = true) as
  select id, user_id, portfolio_id, asset_id, trade_date as reference_date, quantity, unit_price,
         net_amount as total_cost, cost_unknown, notes, import_id, created_at
  from public.transactions where type = 'opening_balance';

-- Posições consolidadas (cache recalculado por trigger; ver recalculate_position)
create table public.positions (
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  quantity numeric(30,12) not null default 0,
  total_cost numeric(24,8) not null default 0,        -- custo das unidades com custo conhecido
  unknown_cost_quantity numeric(30,12) not null default 0,
  avg_price numeric(30,12),                           -- preço médio das unidades com custo conhecido
  realized_result numeric(24,8) not null default 0,
  realized_result_complete boolean not null default true,
  first_trade_date date,
  last_trade_date date,
  tx_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (portfolio_id, asset_id)
);
create index positions_user_idx on public.positions (user_id);

-- ---------------------------------------------------------------------
-- Dados de mercado (públicos, escritos apenas pelo servidor)
-- ---------------------------------------------------------------------
create table public.quotes (
  asset_id uuid primary key references public.assets (id) on delete cascade,
  price numeric(30,12),
  change numeric(30,12),
  change_pct numeric(14,6),
  open numeric(30,12),
  high numeric(30,12),
  low numeric(30,12),
  previous_close numeric(30,12),
  volume numeric(30,4),
  currency text not null default 'BRL',
  quote_time timestamptz,            -- horário efetivo da cotação informado pela fonte
  fetched_at timestamptz,            -- última tentativa bem-sucedida
  last_attempt_at timestamptz,
  source text,
  market_state text check (market_state in ('open', 'closed', 'pre', 'post', 'unknown')),
  delay_minutes integer,
  status public.quote_status not null default 'unavailable',
  error text,
  consecutive_failures integer not null default 0,
  indicators jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.price_history (
  asset_id uuid not null references public.assets (id) on delete cascade,
  date date not null,
  open numeric(30,12),
  high numeric(30,12),
  low numeric(30,12),
  close numeric(30,12) not null,
  volume numeric(30,4),
  source text not null,
  primary key (asset_id, date)
);

create table public.corporate_actions (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets (id) on delete cascade,
  type text not null check (type in ('split', 'reverse_split', 'bonus')),
  factor numeric(30,12) not null check (factor > 0),
  ex_date date,
  announced_date date,
  source text not null,
  raw jsonb,
  created_at timestamptz not null default now(),
  unique (asset_id, type, ex_date, factor)
);

create table public.dividend_events (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets (id) on delete cascade,
  type public.dividend_type not null,
  announcement_date date,
  record_date date,     -- data-com
  ex_date date,
  payment_date date,
  amount_per_share numeric(30,12) not null check (amount_per_share >= 0),
  source text not null,
  verified boolean not null default false,
  raw jsonb,
  created_at timestamptz not null default now()
);
alter table public.dividend_events
  add constraint dividend_events_uq unique nulls not distinct (asset_id, type, record_date, payment_date, amount_per_share);

create table public.economic_indicators (
  series text not null,          -- CDI, SELIC, SELIC_META, IPCA, USD_BRL, EUR_BRL, CDI_ANUAL
  date date not null,
  value numeric(24,10) not null,
  source text not null,
  primary key (series, date)
);

-- ---------------------------------------------------------------------
-- Proventos (privados)
-- ---------------------------------------------------------------------
create table public.dividend_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete restrict,
  event_id uuid references public.dividend_events (id) on delete set null,
  broker_account_id uuid references public.broker_accounts (id) on delete set null,
  type public.dividend_type not null default 'dividend',
  announcement_date date,
  record_date date,            -- data-com
  ex_date date,
  payment_date date,           -- data prevista
  received_date date,          -- data efetiva de recebimento
  eligible_quantity numeric(30,12) check (eligible_quantity is null or eligible_quantity >= 0),
  amount_per_share numeric(30,12) check (amount_per_share is null or amount_per_share >= 0),
  gross_amount numeric(24,8) not null check (gross_amount >= 0),
  withheld_tax numeric(24,8) not null default 0 check (withheld_tax >= 0),
  net_amount numeric(24,8) not null check (net_amount >= 0),
  status public.dividend_status not null,
  source text not null default 'manual' check (source in ('manual', 'import', 'auto')),
  dedupe_key text,
  notes text,
  import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receipt_net_le_gross check (net_amount <= gross_amount + 0.01),
  constraint receipt_received_date check (status <> 'received' or received_date is not null)
);
create index dividend_receipts_portfolio_idx on public.dividend_receipts (portfolio_id, status, received_date);
create unique index dividend_receipts_event_uq on public.dividend_receipts (portfolio_id, event_id) where event_id is not null;
alter table public.dividend_receipts add constraint dividend_receipts_dedupe_uq unique (portfolio_id, dedupe_key);

-- Vínculo reinvestimento -> compra (criado automaticamente para compras com funding_source = 'dividends')
create table public.dividend_reinvestments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  transaction_id uuid not null unique references public.transactions (id) on delete cascade,
  dividend_receipt_id uuid references public.dividend_receipts (id) on delete set null,
  amount numeric(24,8) not null check (amount >= 0),
  reinvested_on date not null,
  created_at timestamptz not null default now()
);
create index dividend_reinvestments_portfolio_idx on public.dividend_reinvestments (portfolio_id);

-- Estimativas pessoais de proventos (ex.: aba "Dividendos" da planilha) — nunca tratadas como pagamento
create table public.dividend_projections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  amount_per_share numeric(30,12) not null check (amount_per_share >= 0),
  frequency text not null check (frequency in ('monthly', 'quarterly', 'semiannual', 'annual', 'irregular')),
  payment_day integer check (payment_day between 1 and 31),
  source text not null default 'manual',
  notes text,
  created_at timestamptz not null default now(),
  unique (portfolio_id, asset_id)
);

-- ---------------------------------------------------------------------
-- Renda fixa
-- ---------------------------------------------------------------------
create table public.fixed_income_positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete restrict,
  broker_account_id uuid references public.broker_accounts (id) on delete set null,
  institution text,
  product_type text not null check (product_type in (
    'cdb', 'lci', 'lca', 'lc', 'rdb', 'cri', 'cra', 'debenture', 'cdi_account',
    'treasury_selic', 'treasury_ipca', 'treasury_ipca_semiannual', 'treasury_prefixado',
    'treasury_prefixado_semiannual', 'treasury_renda', 'treasury_educa', 'other')),
  indexer text check (indexer in ('cdi', 'selic', 'ipca', 'prefixado', 'none')),
  indexer_pct numeric(9,4) check (indexer_pct is null or indexer_pct > 0),     -- ex.: 110 (% do CDI)
  fixed_rate numeric(9,4),                                                    -- % a.a. (prefixado ou spread)
  application_date date,
  maturity_date date,
  liquidity text check (liquidity in ('daily', 'at_maturity', 'd_plus')),
  liquidity_days integer check (liquidity_days is null or liquidity_days >= 0),
  tax_regime text not null default 'regressive' check (tax_regime in ('regressive', 'exempt')),
  custody_fee_rate numeric(9,4) not null default 0 check (custody_fee_rate >= 0),  -- % a.a.
  manual_value numeric(24,8) check (manual_value is null or manual_value >= 0),
  manual_value_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (portfolio_id, asset_id),
  constraint fi_dates check (maturity_date is null or application_date is null or maturity_date >= application_date)
);

-- ---------------------------------------------------------------------
-- Alocação e metas
-- ---------------------------------------------------------------------
create table public.allocation_targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  target_pct numeric(9,4) not null check (target_pct between 0 and 100),
  tolerance_pct numeric(9,4) not null default 5 check (tolerance_pct between 0 and 100),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  unique (portfolio_id, name)
);

create table public.allocation_target_categories (
  allocation_target_id uuid not null references public.allocation_targets (id) on delete cascade,
  category_id uuid not null references public.asset_categories (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (allocation_target_id, category_id),
  unique (portfolio_id, category_id)
);

create table public.asset_targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  target_pct numeric(9,4) not null check (target_pct between 0 and 100),  -- % dentro da classe de alocação
  created_at timestamptz not null default now(),
  unique (portfolio_id, asset_id)
);

create table public.monthly_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  planned_amount numeric(24,8) not null check (planned_amount >= 0),
  strategy text not null check (strategy in ('fixed', 'smart', 'manual')),
  plan jsonb not null default '{}'::jsonb,
  status text not null default 'planned' check (status in ('planned', 'partially_executed', 'executed', 'discarded')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index monthly_contributions_portfolio_idx on public.monthly_contributions (portfolio_id, month desc);

create table public.portfolio_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  date date not null,
  total_value numeric(24,8) not null,          -- patrimônio (investimentos + caixa + proventos disponíveis)
  investments_value numeric(24,8) not null,
  cash_balance numeric(24,8) not null default 0,
  dividend_balance numeric(24,8) not null default 0,
  net_contributions numeric(24,8),             -- capital próprio líquido acumulado (null se desconhecido)
  known_cost_basis numeric(24,8),
  has_unknown_cost boolean not null default false,
  unpriced_assets integer not null default 0,  -- ativos sem cotação válida no momento do registro
  by_category jsonb not null default '{}'::jsonb,
  source text not null default 'daily_job' check (source in ('daily_job', 'manual', 'import')),
  created_at timestamptz not null default now(),
  unique (portfolio_id, date)
);

-- ---------------------------------------------------------------------
-- Watchlist, metas financeiras, alertas e notificações
-- ---------------------------------------------------------------------
create table public.watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  target_price numeric(30,12) check (target_price is null or target_price > 0),
  notes text,
  user_segment text,
  extra jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, asset_id)
);

create table public.financial_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid references public.portfolios (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  kind text not null check (kind in ('net_worth', 'invested', 'monthly_dividends', 'emergency_reserve', 'custom')),
  target_amount numeric(24,8) not null check (target_amount > 0),
  manual_current numeric(24,8),
  target_date date,
  achieved_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  kind text not null check (kind in ('price_below', 'price_above')),
  threshold numeric(30,12) not null check (threshold > 0),
  active boolean not null default true,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.notification_kind not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  dedupe_key text,
  read_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create unique index notifications_dedupe_uq on public.notifications (user_id, dedupe_key) where dedupe_key is not null;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  failure_count integer not null default 0,
  last_success_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Importação, sincronização e auditoria
-- ---------------------------------------------------------------------
create table public.import_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  portfolio_id uuid references public.portfolios (id) on delete set null,
  kind text not null default 'xlsx' check (kind in ('xlsx', 'backup_json', 'csv')),
  file_name text,
  file_hash text,
  status text not null default 'completed' check (status in ('completed', 'failed', 'reverted')),
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.sync_logs (
  id bigint generated always as identity primary key,
  job text not null,
  provider text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'success', 'partial', 'error', 'skipped')),
  items_total integer not null default 0,
  items_ok integer not null default 0,
  items_failed integer not null default 0,
  requests_made integer not null default 0,
  message text,
  details jsonb not null default '{}'::jsonb
);
create index sync_logs_job_idx on public.sync_logs (job, started_at desc);

-- Controle de cota e estado por provedor (limites gratuitos)
create table public.api_usage (
  provider text not null,
  period_start date not null,     -- 1º dia do mês
  requests integer not null default 0,
  primary key (provider, period_start)
);

create table public.provider_state (
  provider text primary key,
  backoff_until timestamptz,
  consecutive_failures integer not null default 0,
  last_success_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  capabilities jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Parâmetros do agendamento (editáveis pelo administrador via SQL)
create table public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.refresh_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now()
);
create index refresh_requests_user_idx on public.refresh_requests (user_id, requested_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  action text not null,
  table_name text not null,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_user_idx on public.audit_logs (user_id, created_at desc);

-- updated_at automáticos
create trigger trg_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger trg_settings_touch before update on public.user_settings for each row execute function public.touch_updated_at();
create trigger trg_portfolios_touch before update on public.portfolios for each row execute function public.touch_updated_at();
create trigger trg_assets_touch before update on public.assets for each row execute function public.touch_updated_at();
create trigger trg_transactions_touch before update on public.transactions for each row execute function public.touch_updated_at();
create trigger trg_receipts_touch before update on public.dividend_receipts for each row execute function public.touch_updated_at();
create trigger trg_fi_touch before update on public.fixed_income_positions for each row execute function public.touch_updated_at();
create trigger trg_mc_touch before update on public.monthly_contributions for each row execute function public.touch_updated_at();
