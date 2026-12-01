-- AI spend of today (Bogotá) for administración: the panel warns when it passes US$4 a day, before the Anthropic credit runs out.
-- Reversible: drop function public.ia_gasto_hoy().
create or replace function public.ia_gasto_hoy() returns numeric language sql stable security definer set search_path='' as $$
 select case when public.es_admin() then round(coalesce(sum(costo_usd),0)::numeric,2) end from public.ia_consumo
 where created_at>=((now() at time zone 'America/Bogota')::date)::timestamp at time zone 'America/Bogota'; $$;
grant execute on function public.ia_gasto_hoy() to authenticated;
