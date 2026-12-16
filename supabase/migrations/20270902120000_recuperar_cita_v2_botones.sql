-- Botones de la plantilla ambar_cita_reprogramar_v2 (cita perdida): rp_reagendar envía los horarios; rp_asesora pasa el chat a «Atender persona».
-- Reversión: volver a aplicar la definición anterior de public.respuesta_whatsapp_primera_cita (sin la rama m.tipo='recuperar').
do $m$
declare f text:=pg_get_functiondef('public.respuesta_whatsapp_primera_cita(text,text,text,text)'::regprocedure);
 ancla text:=$a$ elsif m.tipo='resena' and p_accion='rs_no' then$a$;
 rama text:=$r$ elsif m.tipo='recuperar' and p_accion in ('rp_reagendar','rp_asesora') and c.estado='no_asistio' then
  if p_accion='rp_reagendar' then next_type:='reagendar';
  else
   update public.whatsapp_conversaciones set ia_atender=true,ia_motivo='Cita perdida: la clienta pidió hablar con una asesora',ia_at=now()
    where right(regexp_replace(telefono,'\D','','g'),10)=right(regexp_replace(coalesce(p_telefono,''),'\D','','g'),10);
   reason:='Pidió hablar con una asesora';
  end if;
$r$;
begin
 if position($x$m.tipo='recuperar' and p_accion in ('rp_reagendar'$x$ in f)>0 then return; end if;
 if position(ancla in f)=0 then raise exception 'No se encontró el punto de inserción'; end if;
 execute replace(f,ancla,rama||ancla);
end $m$;
