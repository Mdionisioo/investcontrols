-- =====================================================================
-- Agendamentos no servidor (Supabase Cron = pg_cron + pg_net)
-- As URLs/segredos ficam no Supabase Vault (ver docs/CONFIGURACAO.md):
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<valor aleatório>', 'cron_secret');
-- O mesmo cron_secret deve ser cadastrado como secret CRON_SECRET das Edge Functions.
-- Horários em UTC (São Paulo = UTC−3, sem horário de verão).
-- =====================================================================

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

grant usage on schema cron to postgres;

-- Parâmetros padrão (ajustáveis; as funções respeitam os limites dos planos gratuitos)
insert into public.app_config (key, value) values
  ('b3_quote_interval_minutes', '30'::jsonb),
  ('crypto_quote_interval_minutes', '5'::jsonb),
  ('international_quote_interval_minutes', '60'::jsonb),
  ('brapi_monthly_budget', '14000'::jsonb),           -- plano gratuito: 15.000 req/mês (margem de segurança)
  ('coingecko_monthly_budget', '9500'::jsonb),         -- Demo: 10.000 chamadas/mês
  ('finnhub_daily_budget', '2000'::jsonb),
  ('b3_market_hours', '{"open": "10:00", "close": "18:00", "tz": "America/Sao_Paulo"}'::jsonb),
  ('manual_refresh_cooldown_seconds', '120'::jsonb),
  ('stale_after_minutes', '{"b3": 90, "crypto": 30, "international": 240, "treasury": 4320}'::jsonb)
on conflict (key) do nothing;

-- Invoca uma Edge Function usando os segredos do Vault
create or replace function public.invoke_edge_function(p_name text, p_body jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if v_url is null or v_secret is null then
    insert into public.sync_logs (job, status, message, finished_at)
    values (p_name, 'skipped', 'Segredos project_url/cron_secret não configurados no Vault.', now());
    return null;
  end if;
  select net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := p_body,
    timeout_milliseconds := 150000
  ) into v_request_id;
  return v_request_id;
end $$;

revoke execute on function public.invoke_edge_function(text, jsonb) from public, anon, authenticated;

-- Remove agendamentos antigos com o mesmo nome (idempotente)
do $$
declare
  j text;
begin
  foreach j in array array['ic-quotes-b3', 'ic-quotes-b3-close', 'ic-quotes-crypto', 'ic-quotes-intl',
                           'ic-indicators', 'ic-indicators-evening', 'ic-dividends', 'ic-snapshot',
                           'ic-notifications', 'ic-cleanup'] loop
    if exists (select 1 from cron.job where jobname = j) then
      perform cron.unschedule(j);
    end if;
  end loop;
end $$;

-- Ações/FIIs/ETFs/BDRs: a cada 30 min no pregão (10h–18h30 BRT = 13h–21h30 UTC), seg–sex.
-- A função ajusta a frequência efetiva ao orçamento mensal da brapi.
select cron.schedule('ic-quotes-b3', '*/30 13-21 * * 1-5', $$select public.invoke_edge_function('sync-quotes', '{"mode":"b3"}')$$);
-- Fechamento: grava o histórico diário (19h BRT)
select cron.schedule('ic-quotes-b3-close', '0 22 * * 1-5', $$select public.invoke_edge_function('sync-quotes', '{"mode":"b3","history":true}')$$);
-- Criptomoedas: a cada 5 minutos (consulta agrupada)
select cron.schedule('ic-quotes-crypto', '*/5 * * * *', $$select public.invoke_edge_function('sync-quotes', '{"mode":"crypto"}')$$);
-- Internacionais: de hora em hora no pregão americano
select cron.schedule('ic-quotes-intl', '15 14-21 * * 1-5', $$select public.invoke_edge_function('sync-quotes', '{"mode":"international"}')$$);
-- Indicadores (CDI, Selic, IPCA, câmbio) e Tesouro Direto: 2x ao dia
select cron.schedule('ic-indicators', '20 12 * * *', $$select public.invoke_edge_function('sync-indicators', '{}')$$);
select cron.schedule('ic-indicators-evening', '40 23 * * *', $$select public.invoke_edge_function('sync-indicators', '{}')$$);
-- Proventos anunciados: diariamente (quando o plano da API oferecer cobertura)
select cron.schedule('ic-dividends', '50 10 * * *', $$select public.invoke_edge_function('sync-dividends', '{}')$$);
-- Histórico patrimonial: registro diário
select cron.schedule('ic-snapshot', '10 23 * * *', $$select public.invoke_edge_function('daily-snapshot', '{}')$$);
-- Notificações (alertas de preço, proventos, metas): a cada hora
select cron.schedule('ic-notifications', '5 * * * *', $$select public.invoke_edge_function('notifications-dispatch', '{}')$$);
-- Limpeza de logs antigos
select cron.schedule('ic-cleanup', '0 6 * * 0', $$
  delete from public.sync_logs where started_at < now() - interval '60 days';
  delete from public.refresh_requests where requested_at < now() - interval '2 days';
  delete from public.notifications where read_at is not null and created_at < now() - interval '180 days';
$$);
