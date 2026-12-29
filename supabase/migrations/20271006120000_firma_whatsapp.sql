-- Recordatorio de firma por WhatsApp (orden del dueño, 29/12/2026): borradores con evento futuro y celular válido,
-- con o sin correo. 1.º a las 2 horas de guardado, 2.º a las 24 horas y 3.º a los 3 días (máximo 3).
-- Cada envío queda en bitacora_contratos («Firma recordada por WhatsApp»). Reversible: drop function.
create or replace function public.contratos_firma_por_whatsapp(p_limite integer default 20)
returns table(id uuid,numero text,nombre text,telefono text,sede text,envios integer)
language sql stable security definer set search_path='' as $$
 with k as (
  select c.id,c.numero_contrato::text numero,c.cliente_nombre::text nombre,
   right(regexp_replace(coalesce(nullif(c.cliente_whatsapp,''),c.whatsapp,''),'\D','','g'),10) telefono,s.nombre::text sede,c.created_at,
   (select count(*) from public.bitacora_contratos b where b.contrato_id=c.id and b.accion='Firma recordada por WhatsApp')::int envios,
   (select max(b.created_at) from public.bitacora_contratos b where b.contrato_id=c.id and b.accion='Firma recordada por WhatsApp') ultimo
  from public.contratos c left join public.sedes s on s.id=c.sede_id
  where lower(coalesce(c.estado,''))='borrador' and c.fecha_firma_cliente is null
   and c.fecha_evento>=(now() at time zone 'America/Bogota')::date
   and right(regexp_replace(coalesce(nullif(c.cliente_whatsapp,''),c.whatsapp,''),'\D','','g'),10) ~ '^3\d{9}$')
 select k.id,k.numero,k.nombre,k.telefono,k.sede,k.envios from k
 where (k.envios=0 and k.created_at<now()-interval '2 hours') or (k.envios=1 and k.ultimo<now()-interval '24 hours') or (k.envios=2 and k.ultimo<now()-interval '3 days')
 order by k.envios,k.numero limit greatest(1,least(coalesce(p_limite,20),50)); $$;
revoke all on function public.contratos_firma_por_whatsapp(integer) from public,anon,authenticated;
grant execute on function public.contratos_firma_por_whatsapp(integer) to service_role;
