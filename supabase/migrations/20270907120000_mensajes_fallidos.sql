-- Primeras visitas › «Mensajes que no salieron»: mensajes automáticos (no campañas) que WhatsApp no entregó,
-- separados en «Aún sirven» (se pueden reenviar) y «Ya no aplican» (solo descartar). Cada sede ve las suyas.
-- Aditivo. Reversión: drop function public.mensajes_fallidos(), public.mensajes_fallidos_accion(uuid[],text), private.mensaje_fallido_aplica(uuid);

create or replace function private.mensaje_fallido_aplica(p_id uuid) returns text language sql stable security definer set search_path='' as $$
 select case
  when c.estado='cancelada' or c.resultado_comercial='NO CONTACTAR' then 'La cita se canceló o la clienta no quiere contacto'
  when c.revision<>m.revision then 'La cita cambió después de este mensaje'
  when m.tipo in ('confirmacion','recordatorio24','recordatorio2') and ((c.fecha+c.hora) at time zone 'America/Bogota')<=now() then 'La cita ya pasó'
  when m.tipo in ('confirmacion','recordatorio24','recordatorio2') and c.estado not in ('agendada','confirmada') then 'La cita ya no está agendada'
  when m.tipo='post_cita' and (c.respuesta_asistencia is not null or c.estado not in ('agendada','confirmada') or now()>((c.fecha+c.hora) at time zone 'America/Bogota')+interval '7 days') then 'Ya se sabe si asistió o pasaron más de 7 días'
  when m.tipo='recuperar' and (c.estado<>'no_asistio' or c.fecha<(now() at time zone 'America/Bogota')::date-7) then 'Ya reagendó o pasaron más de 7 días'
  when m.tipo='encuesta_visita' and (c.satisfaccion is not null or c.fecha<(now() at time zone 'America/Bogota')::date-3) then 'Ya respondió o pasaron más de 3 días'
  when m.tipo='resena' and (c.fecha<(now() at time zone 'America/Bogota')::date-7 or exists(select 1 from public.primeras_citas_mensajes r where r.cita_id=m.cita_id and r.tipo='resena' and r.estado='enviado') or not private.resena_permitida(c.telefono,c.email)) then 'Ya se le pidió reseña o pasaron más de 7 días'
  when m.tipo not in ('confirmacion','recordatorio24','recordatorio2','post_cita','recuperar','encuesta_visita','resena') then 'Era la respuesta a un botón y ya venció'
 end
 from public.primeras_citas_mensajes m join public.primeras_citas c on c.id=m.cita_id where m.id=p_id;
$$;
revoke all on function private.mensaje_fallido_aplica(uuid) from public;

create or replace function public.mensajes_fallidos() returns table(id uuid,cliente text,sede text,telefono text,tipo text,cita_at timestamptz,fallo_at timestamptz,error text,error_codigo int,no_aplica text)
language plpgsql stable security definer set search_path='' as $$
declare s uuid:=private.metas_sede_usuario();
begin
 if auth.uid() is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
 return query
 select m.id,c.cliente_nombre::text,se.nombre::text,right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10),m.tipo,((c.fecha+c.hora) at time zone 'America/Bogota'),m.updated_at,m.error,m.error_codigo,private.mensaje_fallido_aplica(m.id)
 from public.primeras_citas_mensajes m join public.primeras_citas c on c.id=m.cita_id left join public.sedes se on se.id=c.sede_id
 where m.campana_id is null and m.tipo not like 'promo_campana%' and m.tipo<>'correo_interno'
  and (m.estado='error' or (m.estado='revisar' and (m.entrega_estado='failed' or m.error_codigo is not null)))
  and (s is null or c.sede_id=s)
 order by m.updated_at desc limit 300;
end $$;

create or replace function public.mensajes_fallidos_accion(p_ids uuid[],p_accion text) returns int language plpgsql security definer set search_path='' as $$
declare s uuid:=private.metas_sede_usuario(); n int:=0;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
 if p_accion not in ('reenviar','descartar') then raise exception 'Acción no válida.'; end if;
 update public.primeras_citas_mensajes m set
  estado=case when p_accion='reenviar' then 'pendiente' else 'omitido' end,
  intentos=case when p_accion='reenviar' then 0 else m.intentos end,
  programado_at=case when p_accion='reenviar' then now() else m.programado_at end,
  entrega_estado=case when p_accion='reenviar' then null else m.entrega_estado end,
  error_codigo=case when p_accion='reenviar' then null else m.error_codigo end,
  error_detalle=case when p_accion='reenviar' then null else m.error_detalle end,
  error=case when p_accion='reenviar' then null else left('Descartado: '||coalesce(m.error,''),500) end,
  updated_at=now()
 from public.primeras_citas c
 where m.id=any(p_ids) and c.id=m.cita_id and (s is null or c.sede_id=s) and m.campana_id is null
  and (m.estado='error' or (m.estado='revisar' and (m.entrega_estado='failed' or m.error_codigo is not null)))
  and (p_accion='descartar' or private.mensaje_fallido_aplica(m.id) is null);
 get diagnostics n=row_count;
 return n;
end $$;
