-- Funções auxiliares para as Edge Functions e ativos de referência (índices).

create or replace function public.increment_api_usage(p_provider text, p_count integer)
returns void language sql security definer set search_path = public as $$
  insert into public.api_usage (provider, period_start, requests)
  values (p_provider, date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date, p_count)
  on conflict (provider, period_start) do update set requests = public.api_usage.requests + excluded.requests;
$$;
revoke execute on function public.increment_api_usage(text, integer) from public, anon, authenticated;
grant execute on function public.increment_api_usage(text, integer) to service_role;

-- Índices de referência para comparação de rentabilidade (Ibovespa e IFIX via brapi)
insert into public.assets (ticker, name, kind, provider, provider_id, currency)
values ('IBOV', 'Ibovespa', 'index', 'brapi', '^BVSP', 'BRL'),
       ('IFIX', 'Índice de Fundos Imobiliários (IFIX)', 'index', 'brapi', 'IFIX.SA', 'BRL')
on conflict do nothing;

-- Quantidade elegível por carteira na data-com (uso do servidor ao gerar proventos anunciados)
create or replace function public.holders_at(p_asset uuid, p_date date)
returns table (portfolio_id uuid, user_id uuid, quantity numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
begin
  if not public.is_service_role() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  for r in select distinct t.portfolio_id, t.user_id from public.transactions t where t.asset_id = p_asset loop
    portfolio_id := r.portfolio_id;
    user_id := r.user_id;
    quantity := public.position_quantity_at(r.portfolio_id, p_asset, p_date);
    if quantity > 0 then
      return next;
    end if;
  end loop;
end $$;
revoke execute on function public.holders_at(uuid, date) from public, anon, authenticated;
grant execute on function public.holders_at(uuid, date) to service_role;
