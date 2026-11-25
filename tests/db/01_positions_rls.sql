-- Testes de banco: motor de posições, saldos, reinvestimento e isolamento RLS.
-- Executado em uma transação que é desfeita ao final (ver scripts/test-db.mjs).

-- Usuários de teste (o trigger handle_new_user cria perfil, carteira, categorias e metas)
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local', '{"full_name":"Usuária A"}', now(), now()),
       ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.local', '{}', now(), now());

insert into public.assets (id, ticker, name, kind, provider, provider_id) values
  ('10000000-0000-0000-0000-000000000001', 'MXRF11', 'Maxi Renda', 'fii', 'brapi', 'MXRF11'),
  ('10000000-0000-0000-0000-000000000002', 'PETR4', 'Petrobras PN', 'stock', 'brapi', 'PETR4');

do $$
declare
  a uuid := '00000000-0000-0000-0000-00000000000a';
  pa uuid; pb uuid; n int; v numeric; pos record; ok boolean;
begin
  -- provisionamento automático
  select id into pa from public.portfolios where user_id = a and is_default;
  assert pa is not null, 'carteira padrão criada';
  select count(*) into n from public.asset_categories where user_id = a;
  assert n = 15, format('15 categorias iniciais (obtido %s)', n);
  select sum(target_pct) into v from public.allocation_targets where portfolio_id = pa;
  assert v = 100, format('metas somam 100%% (obtido %s)', v);
  select count(*) into n from public.allocation_target_categories atc join public.allocation_targets t on t.id = atc.allocation_target_id
    where t.portfolio_id = pa and t.name = 'FIIs e FIAGROs';
  assert n = 2, 'FIIs e FIAGROs compartilham a meta';
  perform set_config('test.pa', pa::text, true);
  select id into pb from public.portfolios where user_id = '00000000-0000-0000-0000-00000000000b';
  perform set_config('test.pb', pb::text, true);
end $$;

-- ===== Atua como usuária A =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

-- Compra 10 @ 10 + 1 de taxa; compra 10 @ 12 + 1; venda 5 @ 15 - 0,50
insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price, fees)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'buy', '2026-01-10', 10, 10, 1),
       (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'buy', '2026-02-10', 10, 12, 1),
       (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'sell', '2026-03-10', 5, 15, 0.5);
set constraints all immediate;

do $$
declare pos record;
begin
  select * into pos from public.positions where asset_id = '10000000-0000-0000-0000-000000000001';
  -- custo = 101 + 121 = 222 para 20 cotas => PM 11,10; venda 5 => custo baixado 55,50; líquido 74,50 => resultado 19,00
  assert pos.quantity = 15, format('quantidade 15 (obtido %s)', pos.quantity);
  assert pos.avg_price = 11.1, format('preço médio 11,10 mantido após venda (obtido %s)', pos.avg_price);
  assert pos.total_cost = 166.5, format('custo restante 166,50 (obtido %s)', pos.total_cost);
  assert pos.realized_result = 19, format('resultado realizado 19,00 (obtido %s)', pos.realized_result);
  assert pos.realized_result_complete, 'resultado completo';
end $$;

-- Venda acima do disponível deve falhar
do $$
begin
  begin
    insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price)
    values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'sell', '2026-03-11', 100, 15);
    set constraints all immediate;
    raise exception 'TESTE FALHOU: venda acima do disponível foi aceita';
  exception when sqlstate '23514' then
    null; -- esperado
  end;
end $$;

-- Saldo inicial com custo desconhecido + desdobramento 1:2
insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, cost_unknown)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000002', 'opening_balance', '2025-12-31', 12, true);
insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000002', 'buy', '2026-01-05', 8, 40);
insert into public.transactions (portfolio_id, asset_id, type, trade_date, factor)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000002', 'split', '2026-02-01', 2);
set constraints all immediate;

do $$
declare pos record;
begin
  select * into pos from public.positions where asset_id = '10000000-0000-0000-0000-000000000002';
  assert pos.quantity = 40, format('quantidade após desdobramento 40 (obtido %s)', pos.quantity);
  assert pos.unknown_cost_quantity = 24, format('24 unidades com custo desconhecido (obtido %s)', pos.unknown_cost_quantity);
  assert pos.total_cost = 320, 'custo conhecido 320';
  assert pos.avg_price = 20, format('PM das unidades conhecidas 20 (obtido %s)', pos.avg_price);
  assert public.position_quantity_at(current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000002', '2026-01-31') = 20,
    'quantidade elegível antes do desdobramento';
end $$;

-- Venda envolvendo custo desconhecido marca resultado como incompleto
insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000002', 'sell', '2026-03-01', 10, 25);
set constraints all immediate;
do $$
declare pos record;
begin
  select * into pos from public.positions where asset_id = '10000000-0000-0000-0000-000000000002';
  assert pos.quantity = 30, 'quantidade 30';
  assert not pos.realized_result_complete, 'resultado marcado como incompleto';
  assert pos.avg_price = 20, 'PM das unidades restantes inalterado';
end $$;

-- Proventos e reinvestimento
insert into public.dividend_receipts (portfolio_id, asset_id, type, received_date, eligible_quantity, amount_per_share, gross_amount, net_amount, status)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'fii_income', '2026-03-15', 15, 1, 15, 15, 'received');
insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price, funding_source)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'buy', '2026-03-16', 1, 10, 'dividends');
set constraints all immediate;
do $$
begin
  assert public.dividend_balance(current_setting('test.pa')::uuid) = 5, 'saldo de dividendos 15 - 10 = 5';
  assert (select count(*) from public.dividend_reinvestments) = 1, 'reinvestimento vinculado à compra';
end $$;

-- Reinvestir mais do que o saldo deve falhar
do $$
begin
  begin
    insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price, funding_source)
    values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000001', 'buy', '2026-03-17', 1, 10, 'dividends');
    set constraints all immediate;
    raise exception 'TESTE FALHOU: reinvestimento acima do saldo aceito';
  exception when sqlstate '23514' then null;
  end;
end $$;

-- Caixa: aporte 1000, compra com caixa 500, venda gera crédito
insert into public.transactions (portfolio_id, type, trade_date, gross_amount)
values (current_setting('test.pa')::uuid, 'deposit', '2026-01-01', 1000);
insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price, funding_source)
values (current_setting('test.pa')::uuid, '10000000-0000-0000-0000-000000000002', 'buy', '2026-03-02', 10, 50, 'cash');
set constraints all immediate;
do $$
declare v numeric;
begin
  v := public.cash_balance(current_setting('test.pa')::uuid);
  -- 1000 - 500 + 74,50 (venda MXRF11) + 250 (venda PETR4) = 824,50
  assert v = 824.5, format('caixa 824,50 (obtido %s)', v);
end $$;

-- Edição recalcula: muda a primeira compra para 10 @ 9
update public.transactions set unit_price = 9, gross_amount = null
where asset_id = '10000000-0000-0000-0000-000000000001' and trade_date = '2026-01-10';
set constraints all immediate;
do $$
declare pos record;
begin
  select * into pos from public.positions where asset_id = '10000000-0000-0000-0000-000000000001';
  -- custo 91 + 121 = 212/20 = 10,60; venda 5 baixa 53 => restante 159 (15 cotas) + compra 10 (reinvest.) => 169/16
  assert pos.quantity = 16, format('qtd 16 (obtido %s)', pos.quantity);
  assert round(pos.avg_price, 6) = round(169.0/16, 6), format('PM recalculado (obtido %s)', pos.avg_price);
end $$;

-- ===== Isolamento: usuária A não enxerga nem altera dados de B =====
do $$
declare n int;
begin
  select count(*) into n from public.portfolios where id = current_setting('test.pb')::uuid;
  assert n = 0, 'A não vê carteira de B';
  begin
    insert into public.transactions (portfolio_id, asset_id, type, trade_date, quantity, unit_price)
    values (current_setting('test.pb')::uuid, '10000000-0000-0000-0000-000000000001', 'buy', '2026-01-01', 1, 1);
    raise exception 'TESTE FALHOU: A inseriu movimentação na carteira de B';
  exception when sqlstate '23503' or sqlstate '42501' then null;
  end;
  begin
    insert into public.quotes (asset_id, price) values ('10000000-0000-0000-0000-000000000001', 1);
    raise exception 'TESTE FALHOU: usuário escreveu cotação pública';
  exception when sqlstate '42501' then null;
  end;
  begin
    insert into public.assets (ticker, name, kind, provider, provider_id) values ('FAKE3', 'Falso', 'stock', 'brapi', 'FAKE3');
    raise exception 'TESTE FALHOU: usuário criou ativo público';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.position_quantity_at(current_setting('test.pb')::uuid, '10000000-0000-0000-0000-000000000001', '2026-01-01');
    raise exception 'TESTE FALHOU: consultou quantidade de B';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.recalculate_position(current_setting('test.pb')::uuid, '10000000-0000-0000-0000-000000000001');
    raise exception 'TESTE FALHOU: executou função interna';
  exception when sqlstate '42501' then null;
  end;
  select count(*) into n from public.audit_logs;
  assert n > 0, 'auditoria registrada';
end $$;

-- ===== Atua como usuária B =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$
declare n int; v numeric;
begin
  select count(*) into n from public.transactions; assert n = 0, format('B não vê movimentações de A (viu %s)', n);
  select count(*) into n from public.positions; assert n = 0, 'B não vê posições de A';
  select count(*) into n from public.dividend_receipts; assert n = 0, 'B não vê proventos de A';
  select count(*) into n from public.audit_logs where user_id <> '00000000-0000-0000-0000-00000000000b'; assert n = 0, 'B não vê auditoria de A';
  v := public.dividend_balance(current_setting('test.pa')::uuid); assert v = 0, 'saldo de A invisível para B';
  v := public.cash_balance(current_setting('test.pa')::uuid); assert v = 0, 'caixa de A invisível para B';
  update public.transactions set quantity = 999; get diagnostics n = row_count; assert n = 0, 'B não altera dados de A';
  delete from public.dividend_receipts; get diagnostics n = row_count; assert n = 0, 'B não exclui dados de A';
  select count(*) into n from public.assets where provider_id in ('MXRF11', 'PETR4'); assert n = 2, 'ativos públicos visíveis';
end $$;

-- anon não lê nada
reset role;
set local role anon;
do $$
begin
  begin
    perform 1 from public.assets limit 1;
    raise exception 'TESTE FALHOU: anon leu ativos';
  exception when sqlstate '42501' then null;
  end;
end $$;
reset role;
select 'DB TESTS PASSED' as result;
