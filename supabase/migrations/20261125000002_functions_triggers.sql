-- =====================================================================
-- Regras de negócio no banco: normalização de movimentações, motor de
-- posições (preço médio ponderado), saldos, reinvestimentos, auditoria e
-- provisionamento de novos usuários.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helpers de propriedade (usados nas políticas RLS e funções)
-- ---------------------------------------------------------------------
create or replace function public.owns_portfolio(p_portfolio uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.portfolios where id = p_portfolio and user_id = (select auth.uid()));
$$;

create or replace function public.can_use_asset(p_asset uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.assets
    where id = p_asset and (owner_id is null or owner_id = (select auth.uid()))
  );
$$;

create or replace function public.owns_category(p_category uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_category is null or exists (
    select 1 from public.asset_categories where id = p_category and user_id = (select auth.uid())
  );
$$;

create or replace function public.owns_broker(p_broker uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_broker is null or exists (
    select 1 from public.broker_accounts where id = p_broker and user_id = (select auth.uid())
  );
$$;

-- Verdadeiro para chamadas do servidor: JWT service_role (Edge Functions) ou sessão administrativa
-- sem SET ROLE (pg_cron / SQL Editor). Funções SECURITY DEFINER não alteram o GUC "role".
create or replace function public.is_service_role()
returns boolean language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
      or (coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role' is null
          and current_setting('role') = 'none'
          and session_user in ('postgres', 'supabase_admin'));
$$;

-- ---------------------------------------------------------------------
-- Normalização das movimentações (BEFORE INSERT/UPDATE)
-- ---------------------------------------------------------------------
create or replace function public.tx_normalize()
returns trigger language plpgsql set search_path = public as $$
declare
  v_owner uuid;
begin
  select user_id into v_owner from public.portfolios where id = new.portfolio_id;
  if v_owner is null then
    raise exception 'Carteira não encontrada.' using errcode = '23503';
  end if;
  new.user_id := v_owner;

  if new.asset_id is not null and not exists (
    select 1 from public.assets a where a.id = new.asset_id and (a.owner_id is null or a.owner_id = v_owner)
  ) then
    raise exception 'Ativo não encontrado.' using errcode = '23503';
  end if;

  if new.broker_account_id is not null and not exists (
    select 1 from public.broker_accounts b where b.id = new.broker_account_id and b.user_id = v_owner
  ) then
    raise exception 'Corretora não encontrada.' using errcode = '23503';
  end if;
  if new.to_broker_account_id is not null and not exists (
    select 1 from public.broker_accounts b where b.id = new.to_broker_account_id and b.user_id = v_owner
  ) then
    raise exception 'Corretora de destino não encontrada.' using errcode = '23503';
  end if;

  if new.type = 'buy' and new.funding_source is null then
    new.funding_source := 'new_money';
  end if;

  -- Valor bruto a partir de quantidade × preço quando não informado
  if new.gross_amount is null and new.unit_price is not null and new.quantity is not null
     and new.type in ('buy', 'sell', 'opening_balance', 'bonus', 'redemption') then
    new.gross_amount := round(new.quantity * new.unit_price, 8);
  end if;

  if new.type = 'opening_balance' and new.cost_unknown then
    new.unit_price := null;
    new.gross_amount := null;
    new.net_amount := null;
    new.fees := 0;
    new.taxes := 0;
  elsif new.type in ('buy', 'opening_balance') then
    if new.gross_amount is null then
      raise exception 'Informe o preço unitário ou o valor bruto da operação.' using errcode = '23514';
    end if;
    new.net_amount := new.gross_amount + new.fees + new.taxes;   -- custo total de aquisição
  elsif new.type = 'bonus' then
    new.gross_amount := coalesce(new.gross_amount, 0);           -- custo atribuído (pode ser zero)
    new.net_amount := new.gross_amount + new.fees + new.taxes;
  elsif new.type in ('sell', 'redemption') then
    if new.gross_amount is null then
      raise exception 'Informe o preço unitário ou o valor bruto da operação.' using errcode = '23514';
    end if;
    new.net_amount := new.gross_amount - new.fees - new.taxes;   -- valor líquido recebido
    if new.net_amount < 0 then
      raise exception 'Taxas e impostos superam o valor bruto.' using errcode = '23514';
    end if;
  elsif new.type in ('deposit', 'amortization') then
    new.net_amount := new.gross_amount - new.fees - new.taxes;
    if new.net_amount < 0 then
      raise exception 'Taxas e impostos superam o valor bruto.' using errcode = '23514';
    end if;
  elsif new.type in ('withdrawal', 'dividend_withdrawal') then
    new.net_amount := new.gross_amount;
  else -- split, reverse_split, transfer
    new.net_amount := 0;
  end if;

  if new.unit_price is null and new.gross_amount is not null and new.quantity is not null and new.quantity > 0
     and new.type in ('buy', 'sell', 'opening_balance', 'redemption') then
    new.unit_price := round(new.gross_amount / new.quantity, 12);
  end if;

  return new;
end $$;

create trigger trg_tx_normalize
  before insert or update on public.transactions
  for each row execute function public.tx_normalize();

-- ---------------------------------------------------------------------
-- Motor de posições
--   * Compras: custo = valor bruto + taxas + impostos (preço médio ponderado)
--   * Vendas/resgates: baixa proporcional do custo (preço médio das unidades
--     restantes não muda); resultado = líquido recebido − custo médio × qtd
--   * Saldos iniciais com custo desconhecido ficam em unknown_cost_quantity;
--     o resultado realizado de vendas que os envolvem é marcado como incompleto
--   * Desdobramento/grupamento alteram quantidade sem alterar custo total
--   * Amortização reduz o custo (devolução de capital)
--   * Vendas acima da quantidade disponível são rejeitadas
-- ---------------------------------------------------------------------
create or replace function public.recalculate_position(p_portfolio uuid, p_asset uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_user uuid;
  v_qty numeric := 0;
  v_cost numeric := 0;
  v_unknown numeric := 0;
  v_realized numeric := 0;
  v_complete boolean := true;
  v_first date;
  v_last date;
  v_count integer := 0;
  v_frac numeric;
  v_cost_out numeric;
  v_unknown_out numeric;
  v_known_share numeric;
  c_eps constant numeric := 0.000000001;
begin
  if p_asset is null then
    return;
  end if;
  select user_id into v_user from public.portfolios where id = p_portfolio;
  if v_user is null then
    delete from public.positions where portfolio_id = p_portfolio and asset_id = p_asset;
    return;
  end if;

  for r in
    select t.*
    from public.transactions t
    where t.portfolio_id = p_portfolio and t.asset_id = p_asset
      and t.type not in ('deposit', 'withdrawal', 'dividend_withdrawal', 'transfer')
    order by t.trade_date,
             case t.type when 'opening_balance' then 0 when 'split' then 1 when 'reverse_split' then 1
                         when 'bonus' then 1 else 2 end,
             t.created_at, t.id
  loop
    v_count := v_count + 1;
    v_first := coalesce(v_first, r.trade_date);
    v_last := r.trade_date;

    if r.type = 'buy' then
      v_qty := v_qty + r.quantity;
      v_cost := v_cost + r.net_amount;
    elsif r.type = 'opening_balance' then
      v_qty := v_qty + r.quantity;
      if r.cost_unknown then
        v_unknown := v_unknown + r.quantity;
      else
        v_cost := v_cost + r.net_amount;
      end if;
    elsif r.type = 'bonus' then
      v_qty := v_qty + r.quantity;
      v_cost := v_cost + coalesce(r.net_amount, 0);
    elsif r.type = 'split' then
      v_qty := v_qty * r.factor;
      v_unknown := v_unknown * r.factor;
    elsif r.type = 'reverse_split' then
      v_qty := v_qty / r.factor;
      v_unknown := v_unknown / r.factor;
    elsif r.type = 'amortization' then
      if v_qty <= c_eps then
        raise exception 'Amortização em % sem posição aberta no ativo.', to_char(r.trade_date, 'DD/MM/YYYY')
          using errcode = '23514';
      end if;
      -- devolução de capital: reduz o custo conhecido proporcionalmente às unidades com custo conhecido
      v_known_share := case when v_qty > 0 then (v_qty - v_unknown) / v_qty else 0 end;
      v_cost := greatest(v_cost - r.net_amount * v_known_share, 0);
      if v_unknown > c_eps then
        v_complete := false;
      end if;
    elsif r.type in ('sell', 'redemption') then
      if r.quantity > v_qty + c_eps then
        raise exception 'Operação de % rejeitada: quantidade (%) superior à disponível (%) em %.',
          case r.type when 'sell' then 'venda' else 'resgate' end,
          trim(to_char(r.quantity, 'FM999999999999990.############')),
          trim(to_char(v_qty, 'FM999999999999990.############')),
          to_char(r.trade_date, 'DD/MM/YYYY')
          using errcode = '23514';
      end if;
      v_frac := least(r.quantity / v_qty, 1);
      v_unknown_out := v_unknown * v_frac;
      v_cost_out := v_cost * v_frac;
      v_known_share := (r.quantity - v_unknown_out) / r.quantity;
      v_realized := v_realized + (r.net_amount * v_known_share) - v_cost_out;
      if v_unknown_out > c_eps then
        v_complete := false;
      end if;
      v_qty := v_qty - r.quantity;
      v_cost := v_cost - v_cost_out;
      v_unknown := v_unknown - v_unknown_out;
      if v_qty <= c_eps then
        v_qty := 0; v_cost := 0; v_unknown := 0;
      end if;
    end if;
  end loop;

  if v_count = 0 then
    delete from public.positions where portfolio_id = p_portfolio and asset_id = p_asset;
    return;
  end if;

  insert into public.positions as p (
    portfolio_id, asset_id, user_id, quantity, total_cost, unknown_cost_quantity, avg_price,
    realized_result, realized_result_complete, first_trade_date, last_trade_date, tx_count, updated_at
  ) values (
    p_portfolio, p_asset, v_user, round(v_qty, 12), round(v_cost, 8), round(v_unknown, 12),
    case when v_qty - v_unknown > c_eps then round(v_cost / (v_qty - v_unknown), 12) else null end,
    round(v_realized, 8), v_complete, v_first, v_last, v_count, now()
  )
  on conflict (portfolio_id, asset_id) do update set
    user_id = excluded.user_id,
    quantity = excluded.quantity,
    total_cost = excluded.total_cost,
    unknown_cost_quantity = excluded.unknown_cost_quantity,
    avg_price = excluded.avg_price,
    realized_result = excluded.realized_result,
    realized_result_complete = excluded.realized_result_complete,
    first_trade_date = excluded.first_trade_date,
    last_trade_date = excluded.last_trade_date,
    tx_count = excluded.tx_count,
    updated_at = now();
end $$;

-- Quantidade detida ao final de uma data (ex.: data-com) — usada para proventos
create or replace function public.position_quantity_at(p_portfolio uuid, p_asset uuid, p_date date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_qty numeric := 0;
begin
  if not (public.is_service_role() or public.owns_portfolio(p_portfolio)) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  for r in
    select type, quantity, factor from public.transactions
    where portfolio_id = p_portfolio and asset_id = p_asset and trade_date <= p_date
      and type not in ('deposit', 'withdrawal', 'dividend_withdrawal', 'transfer', 'amortization')
    order by trade_date,
             case type when 'opening_balance' then 0 when 'split' then 1 when 'reverse_split' then 1
                       when 'bonus' then 1 else 2 end,
             created_at, id
  loop
    if r.type in ('buy', 'opening_balance', 'bonus') then
      v_qty := v_qty + r.quantity;
    elsif r.type in ('sell', 'redemption') then
      v_qty := greatest(v_qty - r.quantity, 0);
    elsif r.type = 'split' then
      v_qty := v_qty * r.factor;
    elsif r.type = 'reverse_split' then
      v_qty := v_qty / r.factor;
    end if;
  end loop;
  return round(v_qty, 12);
end $$;

-- Saldo da carteira de dividendos = recebidos líquidos − reinvestidos − retirados
create or replace function public.dividend_balance(p_portfolio uuid)
returns numeric language sql stable security invoker set search_path = public as $$
  select
    coalesce((select sum(net_amount) from public.dividend_receipts
              where portfolio_id = p_portfolio and status = 'received'), 0)
  - coalesce((select sum(amount) from public.dividend_reinvestments where portfolio_id = p_portfolio), 0)
  - coalesce((select sum(net_amount) from public.transactions
              where portfolio_id = p_portfolio and type = 'dividend_withdrawal'), 0);
$$;

-- Saldo em caixa da carteira (disponível para investir)
create or replace function public.cash_balance(p_portfolio uuid)
returns numeric language sql stable security invoker set search_path = public as $$
  select coalesce(sum(
    case
      when type = 'deposit' then net_amount
      when type = 'withdrawal' then -net_amount
      when type = 'buy' and funding_source = 'cash' then -net_amount
      when type in ('sell', 'redemption', 'amortization') then net_amount
      else 0
    end), 0)
  from public.transactions where portfolio_id = p_portfolio;
$$;

-- ---------------------------------------------------------------------
-- Triggers pós-alteração (adiados para o COMMIT, permitindo operações em lote)
-- ---------------------------------------------------------------------
create or replace function public.tx_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and exists (select 1 from public.portfolios where id = old.portfolio_id) then
    perform public.recalculate_position(old.portfolio_id, old.asset_id);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and (new.portfolio_id, new.asset_id) is distinct from (old.portfolio_id, old.asset_id)) then
    perform public.recalculate_position(new.portfolio_id, new.asset_id);
  end if;
  return null;
end $$;

create constraint trigger trg_tx_recalc
  after insert or update or delete on public.transactions
  deferrable initially deferred
  for each row execute function public.tx_after_change();

-- Vínculo automático compra financiada por dividendos -> dividend_reinvestments (imediato)
create or replace function public.tx_link_reinvestment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'buy' and new.funding_source = 'dividends' then
    insert into public.dividend_reinvestments (user_id, portfolio_id, transaction_id, amount, reinvested_on)
    values (new.user_id, new.portfolio_id, new.id, new.net_amount, new.trade_date)
    on conflict (transaction_id) do update
      set amount = excluded.amount, reinvested_on = excluded.reinvested_on,
          portfolio_id = excluded.portfolio_id, user_id = excluded.user_id;
  else
    delete from public.dividend_reinvestments where transaction_id = new.id;
  end if;
  return null;
end $$;

create trigger trg_tx_link_reinvestment
  after insert or update on public.transactions
  for each row execute function public.tx_link_reinvestment();

-- Saldo de dividendos não pode ficar negativo (verificado no COMMIT)
create or replace function public.check_dividend_balance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_portfolio uuid;
  v_balance numeric;
begin
  if tg_table_name = 'transactions' and coalesce(new.type, old.type) not in ('buy', 'dividend_withdrawal') then
    return null;
  end if;
  v_portfolio := coalesce(new.portfolio_id, old.portfolio_id);
  if not exists (select 1 from public.portfolios where id = v_portfolio) then
    return null;
  end if;
  v_balance := public.dividend_balance(v_portfolio);
  if v_balance < -0.005 then
    raise exception 'Saldo de dividendos insuficiente: a operação deixaria o saldo em R$ %.',
      to_char(v_balance, 'FM999G999G990D00') using errcode = '23514';
  end if;
  return null;
end $$;

-- nome com prefixo "zz" para disparar após trg_tx_link_reinvestment (ordem alfabética)
create constraint trigger trg_tx_zz_dividend_balance
  after insert or update or delete on public.transactions
  deferrable initially deferred
  for each row execute function public.check_dividend_balance();

create constraint trigger trg_receipts_dividend_balance
  after update or delete on public.dividend_receipts
  deferrable initially deferred
  for each row execute function public.check_dividend_balance();

-- ---------------------------------------------------------------------
-- Reconciliação manual (recalcula todas as posições de uma carteira)
-- ---------------------------------------------------------------------
create or replace function public.reconcile_positions(p_portfolio uuid)
returns table (asset_id uuid, quantity numeric, avg_price numeric)
language plpgsql security definer set search_path = public as $$
declare
  v_asset uuid;
begin
  if not (public.is_service_role() or public.owns_portfolio(p_portfolio)) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  -- remove posições órfãs
  delete from public.positions p
  where p.portfolio_id = p_portfolio
    and not exists (select 1 from public.transactions t where t.portfolio_id = p.portfolio_id and t.asset_id = p.asset_id);
  for v_asset in select distinct t.asset_id from public.transactions t
                 where t.portfolio_id = p_portfolio and t.asset_id is not null loop
    perform public.recalculate_position(p_portfolio, v_asset);
  end loop;
  return query select p.asset_id, p.quantity, p.avg_price from public.positions p where p.portfolio_id = p_portfolio;
end $$;

-- ---------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_id text;
begin
  if tg_op = 'DELETE' then
    v_user := old.user_id; v_id := old.id::text;
  else
    v_user := new.user_id; v_id := new.id::text;
  end if;
  if not exists (select 1 from auth.users where id = v_user) then
    return null; -- usuário sendo excluído (cascata)
  end if;
  insert into public.audit_logs (user_id, action, table_name, record_id, old_data, new_data)
  values (
    v_user, lower(tg_op), tg_table_name, v_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;

create trigger trg_audit_transactions after insert or update or delete on public.transactions
  for each row execute function public.audit_row();
create trigger trg_audit_receipts after insert or update or delete on public.dividend_receipts
  for each row execute function public.audit_row();
create trigger trg_audit_fixed_income after insert or update or delete on public.fixed_income_positions
  for each row execute function public.audit_row();
create trigger trg_audit_allocation after insert or update or delete on public.allocation_targets
  for each row execute function public.audit_row();
create trigger trg_audit_asset_targets after insert or update or delete on public.asset_targets
  for each row execute function public.audit_row();
create trigger trg_audit_portfolios after insert or update or delete on public.portfolios
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- Provisionamento: categorias padrão, metas iniciais e novo usuário
-- ---------------------------------------------------------------------
create or replace function public.create_default_categories(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.asset_categories (user_id, name, default_kind, color, is_system, sort_order) values
    (p_user, 'Ações brasileiras',              'stock',         '#10b981', true, 1),
    (p_user, 'FIIs',                           'fii',           '#0ea5e9', true, 2),
    (p_user, 'FIAGROs',                        'fiagro',        '#84cc16', true, 3),
    (p_user, 'Criptomoedas',                   'crypto',        '#f59e0b', true, 4),
    (p_user, 'CDB',                            'fixed_income',  '#6366f1', true, 5),
    (p_user, 'Investimentos atrelados ao CDI', 'fixed_income',  '#14b8a6', true, 6),
    (p_user, 'Tesouro Selic',                  'treasury',      '#0f766e', true, 7),
    (p_user, 'Tesouro IPCA+',                  'treasury',      '#8b5cf6', true, 8),
    (p_user, 'Tesouro Prefixado',              'treasury',      '#a855f7', true, 9),
    (p_user, 'LCI',                            'fixed_income',  '#3b82f6', true, 10),
    (p_user, 'LCA',                            'fixed_income',  '#22c55e', true, 11),
    (p_user, 'ETFs',                           'etf',           '#06b6d4', true, 12),
    (p_user, 'BDRs',                           'bdr',           '#ec4899', true, 13),
    (p_user, 'Investimentos internacionais',   'international', '#f97316', true, 14),
    (p_user, 'Outros investimentos',           'other',         '#64748b', true, 15)
  on conflict (user_id, name) do nothing;
end $$;

-- Metas iniciais da planilha (aba "Alocação de ativos"); FIIs e FIAGROs compartilham a meta de 40%
create or replace function public.create_default_targets(p_portfolio uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_target uuid;
  rec record;
begin
  select user_id into v_user from public.portfolios where id = p_portfolio;
  if v_user is null then
    raise exception 'Carteira não encontrada.';
  end if;
  if not (public.is_service_role() or v_user = auth.uid()) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if exists (select 1 from public.allocation_targets where portfolio_id = p_portfolio) then
    return;
  end if;
  for rec in
    select * from (values
      ('Ações',             35.0, 5.0,  '#10b981', 1, array['Ações brasileiras']),
      ('FIIs e FIAGROs',    40.0, 5.0,  '#0ea5e9', 2, array['FIIs', 'FIAGROs']),
      ('CDI',               10.0, 2.0,  '#14b8a6', 3, array['Investimentos atrelados ao CDI']),
      ('Tesouro Selic',      5.0, 2.0,  '#0f766e', 4, array['Tesouro Selic']),
      ('Tesouro IPCA+',      5.0, 2.0,  '#8b5cf6', 5, array['Tesouro IPCA+']),
      ('Criptomoedas',       5.0, 1.25, '#f59e0b', 6, array['Criptomoedas']),
      ('Tesouro Prefixado',  0.0, 0.0,  '#a855f7', 7, array['Tesouro Prefixado'])
    ) as t(name, target, tol, color, ord, cats)
  loop
    insert into public.allocation_targets (user_id, portfolio_id, name, target_pct, tolerance_pct, color, sort_order)
    values (v_user, p_portfolio, rec.name, rec.target, rec.tol, rec.color, rec.ord)
    returning id into v_target;
    insert into public.allocation_target_categories (allocation_target_id, category_id, portfolio_id, user_id)
    select v_target, c.id, p_portfolio, v_user
    from public.asset_categories c
    where c.user_id = v_user and c.name = any (rec.cats)
    on conflict do nothing;
  end loop;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_portfolio uuid;
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do nothing;

  perform public.create_default_categories(new.id);

  insert into public.portfolios (user_id, name, is_default, monthly_contribution)
  values (new.id, 'Carteira principal', true, 300)
  returning id into v_portfolio;

  insert into public.user_settings (user_id, default_portfolio_id)
  values (new.id, v_portfolio)
  on conflict (user_id) do nothing;

  perform public.create_default_targets(v_portfolio);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Ativos acompanhados (uso exclusivo do servidor)
-- ---------------------------------------------------------------------
create or replace function public.tracked_assets()
returns setof public.assets language sql stable security definer set search_path = public as $$
  select a.* from public.assets a
  where a.owner_id is null and a.is_active and a.provider <> 'manual'
    and (
      exists (select 1 from public.positions p where p.asset_id = a.id and p.quantity > 0)
      or exists (select 1 from public.watchlist w where w.asset_id = a.id)
      or exists (select 1 from public.alerts al where al.asset_id = a.id and al.active)
      or exists (select 1 from public.fixed_income_positions f where f.asset_id = a.id)
      or a.kind = 'index'
    );
$$;

-- Ativos de um usuário (para atualização manual)
create or replace function public.user_tracked_assets(p_user uuid)
returns setof public.assets language sql stable security definer set search_path = public as $$
  select a.* from public.assets a
  where a.owner_id is null and a.is_active and a.provider <> 'manual'
    and (
      exists (select 1 from public.positions p where p.asset_id = a.id and p.user_id = p_user and p.quantity > 0)
      or exists (select 1 from public.watchlist w where w.asset_id = a.id and w.user_id = p_user)
      or exists (select 1 from public.alerts al where al.asset_id = a.id and al.user_id = p_user and al.active)
      or exists (select 1 from public.fixed_income_positions f where f.asset_id = a.id and f.user_id = p_user)
    );
$$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function public.recalculate_position(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.tracked_assets() from public, anon, authenticated;
revoke execute on function public.user_tracked_assets(uuid) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.create_default_categories(uuid) from public, anon, authenticated;
revoke execute on function public.audit_row() from public, anon, authenticated;
revoke execute on function public.tx_after_change() from public, anon, authenticated;
revoke execute on function public.tx_link_reinvestment() from public, anon, authenticated;
revoke execute on function public.check_dividend_balance() from public, anon, authenticated;

revoke execute on function public.position_quantity_at(uuid, uuid, date) from public, anon;
revoke execute on function public.dividend_balance(uuid) from public, anon;
grant execute on function public.dividend_balance(uuid) to authenticated, service_role;
revoke execute on function public.cash_balance(uuid) from public, anon;
grant execute on function public.cash_balance(uuid) to authenticated, service_role;
revoke execute on function public.reconcile_positions(uuid) from public, anon;
revoke execute on function public.create_default_targets(uuid) from public, anon;
grant execute on function public.position_quantity_at(uuid, uuid, date) to authenticated, service_role;
grant execute on function public.reconcile_positions(uuid) to authenticated, service_role;
grant execute on function public.create_default_targets(uuid) to authenticated, service_role;
grant execute on function public.recalculate_position(uuid, uuid) to service_role;
grant execute on function public.tracked_assets() to service_role;
grant execute on function public.user_tracked_assets(uuid) to service_role;
