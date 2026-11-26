-- =====================================================================
-- Row Level Security
--   * Dados privados: somente o dono (user_id = auth.uid()) e somente
--     referenciando carteiras/ativos/categorias/corretoras próprios.
--   * Dados públicos de mercado: leitura para usuários autenticados,
--     escrita apenas pelo service_role (Edge Functions), que ignora RLS.
--   * O papel anon não acessa nenhuma tabela.
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'user_settings', 'portfolios', 'broker_accounts', 'asset_categories', 'assets',
    'user_assets', 'transactions', 'positions', 'quotes', 'price_history', 'corporate_actions',
    'dividend_events', 'economic_indicators', 'dividend_receipts', 'dividend_reinvestments',
    'dividend_projections', 'fixed_income_positions', 'allocation_targets',
    'allocation_target_categories', 'asset_targets', 'monthly_contributions', 'portfolio_snapshots',
    'watchlist', 'financial_goals', 'alerts', 'notifications', 'push_subscriptions', 'import_history',
    'sync_logs', 'api_usage', 'provider_state', 'app_config', 'refresh_requests', 'audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end $$;

revoke all on public.opening_balances from anon;

-- ---------------------------------------------------------------------
-- Perfil e configurações
-- ---------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy settings_select on public.user_settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy settings_update on public.user_settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
              and (default_portfolio_id is null or public.owns_portfolio(default_portfolio_id)));

-- ---------------------------------------------------------------------
-- Tabelas privadas simples (user_id)
-- ---------------------------------------------------------------------
create policy portfolios_all on public.portfolios for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy brokers_all on public.broker_accounts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy categories_all on public.asset_categories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy push_all on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy goals_all on public.financial_goals for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (portfolio_id is null or public.owns_portfolio(portfolio_id)));

-- ---------------------------------------------------------------------
-- Ativos: públicos (somente leitura) + privados do usuário
-- ---------------------------------------------------------------------
create policy assets_select on public.assets for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));
create policy assets_insert_private on public.assets for insert to authenticated
  with check (owner_id = (select auth.uid()) and provider = 'manual');
create policy assets_update_private on public.assets for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and provider = 'manual');
create policy assets_delete_private on public.assets for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy user_assets_all on public.user_assets for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.can_use_asset(asset_id) and public.owns_category(category_id));

create policy watchlist_all on public.watchlist for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.can_use_asset(asset_id));

create policy alerts_all on public.alerts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.can_use_asset(asset_id));

-- ---------------------------------------------------------------------
-- Tabelas ligadas a carteiras
-- ---------------------------------------------------------------------
create policy transactions_all on public.transactions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.owns_portfolio(portfolio_id)
    and (asset_id is null or public.can_use_asset(asset_id))
    and public.owns_broker(broker_account_id)
    and public.owns_broker(to_broker_account_id)
  );

create policy positions_select on public.positions for select to authenticated
  using (user_id = (select auth.uid()));

create policy receipts_all on public.dividend_receipts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.owns_portfolio(portfolio_id)
    and public.can_use_asset(asset_id)
    and public.owns_broker(broker_account_id)
  );

create policy reinvestments_select on public.dividend_reinvestments for select to authenticated
  using (user_id = (select auth.uid()));

create policy projections_all on public.dividend_projections for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_portfolio(portfolio_id) and public.can_use_asset(asset_id));

create policy fixed_income_all on public.fixed_income_positions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.owns_portfolio(portfolio_id)
    and public.can_use_asset(asset_id)
    and public.owns_broker(broker_account_id)
  );

create policy allocation_targets_all on public.allocation_targets for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_portfolio(portfolio_id));

create policy allocation_target_categories_all on public.allocation_target_categories for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.owns_portfolio(portfolio_id)
    and public.owns_category(category_id)
    and exists (select 1 from public.allocation_targets t
                where t.id = allocation_target_id and t.portfolio_id = allocation_target_categories.portfolio_id)
  );

create policy asset_targets_all on public.asset_targets for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_portfolio(portfolio_id) and public.can_use_asset(asset_id));

create policy monthly_contributions_all on public.monthly_contributions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_portfolio(portfolio_id));

create policy snapshots_select on public.portfolio_snapshots for select to authenticated
  using (user_id = (select auth.uid()));
create policy snapshots_insert on public.portfolio_snapshots for insert to authenticated
  with check (user_id = (select auth.uid()) and public.owns_portfolio(portfolio_id) and source in ('manual', 'import'));
create policy snapshots_update on public.portfolio_snapshots for update to authenticated
  using (user_id = (select auth.uid()) and source in ('manual', 'import'))
  with check (user_id = (select auth.uid()) and public.owns_portfolio(portfolio_id) and source in ('manual', 'import'));
create policy snapshots_delete on public.portfolio_snapshots for delete to authenticated
  using (user_id = (select auth.uid()));

create policy import_history_all on public.import_history for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (portfolio_id is null or public.owns_portfolio(portfolio_id)));

-- Notificações: o servidor cria; o usuário lê, marca como lida e exclui
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

create policy audit_select on public.audit_logs for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Dados públicos de mercado e monitoramento: somente leitura
-- ---------------------------------------------------------------------
create policy quotes_read on public.quotes for select to authenticated using (true);
create policy price_history_read on public.price_history for select to authenticated using (true);
create policy corporate_actions_read on public.corporate_actions for select to authenticated using (true);
create policy dividend_events_read on public.dividend_events for select to authenticated using (true);
create policy indicators_read on public.economic_indicators for select to authenticated using (true);
create policy sync_logs_read on public.sync_logs for select to authenticated using (true);
create policy api_usage_read on public.api_usage for select to authenticated using (true);
create policy provider_state_read on public.provider_state for select to authenticated using (true);
create policy app_config_read on public.app_config for select to authenticated using (true);
-- refresh_requests: sem políticas (somente service_role)

-- Escrita em tabelas públicas/derivadas negada explicitamente ao papel authenticated
revoke insert, update, delete, truncate on public.quotes, public.price_history, public.corporate_actions,
  public.dividend_events, public.economic_indicators, public.sync_logs, public.api_usage,
  public.provider_state, public.app_config, public.refresh_requests, public.positions,
  public.dividend_reinvestments, public.audit_logs
  from authenticated;
revoke insert on public.notifications from authenticated;
revoke insert, delete on public.profiles, public.user_settings from authenticated;
