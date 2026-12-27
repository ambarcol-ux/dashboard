-- Primera cita: se puede agendar hasta un año adelante (antes 90 días). Orden del dueño 27/12/2026.
-- Reversible: volver a cambiar today+366 por today+90 en las dos funciones.
do $m$
declare f text;
begin
 f:=pg_get_functiondef('public.disponibilidad_primera_cita(date,text,uuid)'::regprocedure);
 if position('p_fecha>today+90' in f)>0 then execute replace(f,'p_fecha>today+90','p_fecha>today+366');
 elsif position('p_fecha>today+366' in f)=0 then raise exception 'disponibilidad_primera_cita: no se encontró el límite de 90 días'; end if;
 f:=pg_get_functiondef('public.dias_primera_cita(text,uuid,date,date)'::regprocedure);
 if position('least(p_hasta,today+90)' in f)>0 then execute replace(f,'least(p_hasta,today+90)','least(p_hasta,today+366)');
 elsif position('least(p_hasta,today+366)' in f)=0 then raise exception 'dias_primera_cita: no se encontró el límite de 90 días'; end if;
end $m$;
