-- Ahorro (orden del dueño 23/12/2026): si la clienta no leyó los 2 últimos mensajes automáticos después de su cita y no ha escrito,
-- el seguimiento se cierra solo (no se paga por mensajes que nadie ve). Reversible: volver a la versión anterior de seguimientos_auto_tomar.
create or replace function private.seg_no_lee(p_tel text, p_desde timestamptz) returns boolean language sql stable security definer set search_path='' as $f$
 with m as (select m.estado from public.whatsapp_mensajes m join public.whatsapp_conversaciones w on w.id=m.conversacion_id
  where right(w.telefono,10)=p_tel and m.direccion='saliente' and m.tipo='template' and m.estado in ('delivered','read')
   and m.created_at>p_desde and m.created_at<now()-interval '1 day' order by m.created_at desc limit 2)
 select p_tel<>'' and (select count(*) from m)=2 and not exists(select 1 from m where estado='read')
  and not exists(select 1 from public.whatsapp_mensajes x join public.whatsapp_conversaciones w on w.id=x.conversacion_id where right(w.telefono,10)=p_tel and x.direccion='entrante' and x.created_at>p_desde);
$f$;

do $m$
declare f text:=pg_get_functiondef('private.seguimientos_auto_tomar(integer)'::regprocedure);
begin
 if position('seg_no_lee' in f)>0 then return; end if;
 f:=regexp_replace(f,'end loop;(\s*)return query',$x$end loop;
 for x in select c.id from public.primeras_citas c where coalesce(c.resultado_comercial,'EN SEGUIMIENTO')='EN SEGUIMIENTO' and c.estado<>'cancelada' and c.cierre_seguimiento is null
  and exists(select 1 from public.primeras_citas_seguimientos s where s.cita_id=c.id and s.realizado_at is null and s.anulado_at is null)
  and private.seg_no_lee(right(regexp_replace(coalesce(c.telefono,''),'\\D','','g'),10),(c.fecha+c.hora) at time zone 'America/Bogota') loop
  perform private.cerrar_plan(x.id,'No leyó los 2 últimos mensajes automáticos','CERRADO SIN RESPUESTA','No necesario');
 end loop;\1return query$x$);
 if position('seg_no_lee' in f)=0 then raise exception 'No se encontró el punto de seguimientos_auto_tomar'; end if;
 execute f;
end $m$;
