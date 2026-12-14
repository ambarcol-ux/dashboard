-- WhatsApp 304 › Anuncios › «Chats por sede»: clientas que escribieron en un rango de fechas, por sede
-- (por anuncio / otro medio) y cuántas agendaron primera cita. Solo administración. Reversible: drop function.
create or replace function public.whatsapp_chats_por_sede(p_desde date, p_hasta date)
returns table(sede text, chats bigint, por_anuncio bigint, otro_medio bigint, citas bigint)
language plpgsql stable security definer set search_path to ''
as $f$
begin
 if not public.es_admin() then raise exception 'Solo administración puede ver los chats por sede.'; end if;
 return query
 with c as (
  select w.sede_id, w.anuncio_id, w.created_at, right(regexp_replace(coalesce(w.telefono,''),'\D','','g'),10) d
  from public.whatsapp_conversaciones w
  where (w.created_at at time zone 'America/Bogota')::date between p_desde and p_hasta)
 select coalesce(s.nombre::text,'Sin sede'), count(*), count(*) filter (where c.anuncio_id is not null),
  count(*) filter (where c.anuncio_id is null),
  count(*) filter (where c.d<>'' and exists(select 1 from public.primeras_citas pc where right(regexp_replace(coalesce(pc.telefono,''),'\D','','g'),10)=c.d
   and pc.created_at>=c.created_at-interval '1 hour' and pc.estado<>'cancelada'))
 from c left join public.sedes s on s.id=c.sede_id
 group by s.nombre order by (s.nombre is null), count(*) desc;
end $f$;
revoke all on function public.whatsapp_chats_por_sede(date,date) from public, anon;
grant execute on function public.whatsapp_chats_por_sede(date,date) to authenticated;
