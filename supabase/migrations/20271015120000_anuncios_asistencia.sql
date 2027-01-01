-- Plan Ámbar 2027 · medición semanal de Anuncios (orden del dueño, 01/01/2027): asistencia real de las citas de anuncio,
-- contada solo sobre las citas cuya hora ya pasó (las futuras aún no pueden asistir). Misma selección de cita que private.anuncios_embudo.
-- Reversible: drop function public.whatsapp_anuncios_asistencia(date,date);
create or replace function public.whatsapp_anuncios_asistencia(p_desde date, p_hasta date)
returns table(anuncio_id text, citas_vencidas bigint, asistieron bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.es_admin() then raise exception 'Solo administración puede ver la medición de anuncios.'; end if;
 return query
 with c as (
  select w.anuncio_id, w.anuncio_at, right(regexp_replace(w.telefono,'\D','','g'),10) d from public.whatsapp_conversaciones w
  where w.anuncio_id is not null and (w.anuncio_at at time zone 'America/Bogota')::date between p_desde and p_hasta),
 f as (
  select c.anuncio_id,(select pc from public.primeras_citas pc where right(regexp_replace(coalesce(pc.telefono,''),'\D','','g'),10)=c.d
   and pc.created_at>=c.anuncio_at-interval '1 hour' and pc.estado<>'cancelada' order by pc.created_at limit 1) cita from c)
 select f.anuncio_id,
  count(*) filter (where (f.cita).id is not null and ((f.cita).fecha+(f.cita).hora) at time zone 'America/Bogota'<now()),
  count(*) filter (where (f.cita).id is not null and ((f.cita).fecha+(f.cita).hora) at time zone 'America/Bogota'<now()
   and ((f.cita).estado in ('asistio','seguimiento','no_cerro') or (f.cita).alquilo is true or (f.cita).llegada_at is not null))
 from f group by f.anuncio_id;
end $$;
revoke all on function public.whatsapp_anuncios_asistencia(date,date) from public, anon;
grant execute on function public.whatsapp_anuncios_asistencia(date,date) to authenticated;
