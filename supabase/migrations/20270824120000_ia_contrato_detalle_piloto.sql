-- IA de WhatsApp (sede piloto): cada contrato de la clienta trae accesorios, vestidos (código y talla), asesora,
-- tipo y fecha de entrega y el estado de la devolución del depósito (sin valores). Solo para las sedes de whatsapp_ia_config.piloto_sedes.
-- Revert: restaurar private.whatsapp_contexto de 20270630120000_hora_citas_contrato.sql; alter table public.whatsapp_ia_config drop column piloto_sedes;

alter table public.whatsapp_ia_config add column if not exists piloto_sedes uuid[] not null default '{}';

create or replace function private.whatsapp_contexto(p_tel text)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
 with t as (select right(regexp_replace(coalesce(p_tel,''),'\D','','g'),10) d),
 piloto as (select coalesce((select piloto_sedes from public.whatsapp_ia_config where id=1),'{}'::uuid[]) sedes),
 citas as (
  select pc.id,pc.fecha,pc.hora,pc.estado,pc.modalidad,pc.cliente_nombre,pc.sede_id,s.nombre sede,pc.tipo_vestido,pc.fecha_evento,(pc.fecha_evento<(now() at time zone 'America/Bogota')::date) evento_ya_paso,pc.resultado_comercial,pc.cierre_seguimiento,pc.created_at
  from public.primeras_citas pc left join public.sedes s on s.id=pc.sede_id, t
  where length(t.d)=10 and right(regexp_replace(coalesce(pc.telefono,''),'\D','','g'),10)=t.d
  order by pc.created_at desc limit 3),
 cons as (
  select c.id,c.numero_contrato,c.estado,c.tipo_evento,c.fecha_evento,(c.fecha_evento<(now() at time zone 'America/Bogota')::date) evento_ya_paso,c.entregado_evento,c.fecha_entrega_evento,c.fecha_cita_medidas,to_char(c.hora_cita_medidas,'HH24:MI') hora_cita_medidas,c.estado_medidas,c.fecha_prueba_final,to_char(c.hora_prueba_final,'HH24:MI') hora_prueba_final,c.estado_prueba_final,c.finalizado_at,c.cliente_nombre,c.sede_id,s.nombre sede,c.valor_total,c.created_at,
   case when c.sede_id in (select unnest(sedes) from piloto) then jsonb_build_object(
    'accesorios',coalesce(to_jsonb(c.accesorios),'[]'::jsonb),
    'vestidos',coalesce((select jsonb_agg(jsonb_build_object('codigo',btrim(v.codigo),'talla',coalesce(nullif(btrim(v.talla),''),'sin registrar'))) from public.contrato_items_vestidos i join public.vestidos v on v.id=i.vestido_id where i.contrato_id=c.id),'[]'::jsonb),
    'asesora',coalesce(nullif(btrim(c.nombre_asesora),''),nullif(btrim(c.asesora),'')),
    'tipo_entrega',c.tipo_entrega,
    'fecha_entrega',c.fecha_entrega_envio,
    'deposito',coalesce((select case sd.estado when 'devuelto' then 'devuelto el '||coalesce(to_char(coalesce(sd.fecha_pago,sd.pago_at::date),'DD/MM/YYYY'),'(fecha sin registrar)') when 'pendiente' then 'devolución en trámite con contabilidad (solicitada el '||to_char(sd.created_at at time zone 'America/Bogota','DD/MM/YYYY')||')' end
      from public.solicitudes_depositos sd where sd.contrato_id=c.id and sd.estado in ('devuelto','pendiente') order by sd.created_at desc limit 1),'sin solicitud de devolución todavía')) end detalle
  from public.contratos c left join public.sedes s on s.id=c.sede_id, t
  where length(t.d)=10 and (right(regexp_replace(coalesce(c.whatsapp,''),'\D','','g'),10)=t.d or right(regexp_replace(coalesce(c.cliente_whatsapp,''),'\D','','g'),10)=t.d)
  order by c.created_at desc limit 3)
 select jsonb_build_object(
  'nombre',coalesce((select cliente_nombre from cons limit 1),(select cliente_nombre from citas limit 1)),
  'sede_id',coalesce((select sede_id from cons where sede_id is not null limit 1),(select sede_id from citas where sede_id is not null limit 1)),
  'citas',coalesce((select jsonb_agg(to_jsonb(citas)-'created_at') from citas),'[]'::jsonb),
  'contratos',coalesce((select jsonb_agg((to_jsonb(cons)-'created_at'-'detalle')||coalesce(cons.detalle,'{}'::jsonb)) from cons),'[]'::jsonb))
$function$;
