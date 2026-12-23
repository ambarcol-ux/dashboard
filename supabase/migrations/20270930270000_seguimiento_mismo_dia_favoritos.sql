-- Seguimiento automático (orden del dueño 23/12/2026):
-- 1) A quien vino y no alquiló, el primer mensaje le llega el MISMO DÍA, unas 2 horas después de su cita.
-- 2) La clienta marca sola sus favoritos desde el enlace que le llega (sin depender de la asesora).
-- Reversible: volver a las versiones anteriores de replanificar_seguimientos y seguimientos_auto_tomar, cron.unschedule('seguimientos-automaticos-noche'), drop function public.favoritos_por_clienta.

do $m$
declare f text:=pg_get_functiondef('private.replanificar_seguimientos(uuid)'::regprocedure);
begin
 if position('fechas[1]:=hoy' in f)>0 then return; end if;
 f:=regexp_replace(f,'(fechas:=private\.plan_seguimiento_fechas\([^;]*\);)','\1 if coalesce(c.tipo_seguimiento,''asistida'')=''asistida'' and coalesce(array_length(fechas,1),0)>0 and private.dia_habil(hoy) then fechas[1]:=hoy; end if;');
 if position('fechas[1]:=hoy' in f)=0 then raise exception 'No se encontró el plan en replanificar_seguimientos'; end if;
 execute f;
end $m$;

do $m$
declare f text:=pg_get_functiondef('private.seguimientos_auto_tomar(integer)'::regprocedure); n int;
begin
 if position('seg_mismo_dia' in f)>0 then return; end if;
 n:=(length(f)-length(replace(f,'w.ultimo_entrante_at>now()-interval ''48 hours''','')))/length('w.ultimo_entrante_at>now()-interval ''48 hours''');
 if n<>1 then raise exception 'Se esperaba 1 regla de 48 horas y hay %',n; end if;
 -- Stage 1: she may have written to book or answer the reminder; only skip if she wrote in the last 3 hours (the AI is talking to her).
 f:=replace(f,'w.ultimo_entrante_at>now()-interval ''48 hours''','w.ultimo_entrante_at>now()-(case when s.etapa=1 then interval ''3 hours'' else interval ''48 hours'' end)');
 -- seg_mismo_dia: stage 1 of who came goes out at least 2 hours after her appointment time.
 f:=replace(f,'and s.fecha<=hoy and','and s.fecha<=hoy and (s.etapa>1 or coalesce(c.tipo_seguimiento,''asistida'')<>''asistida'' or ((c.fecha+c.hora) at time zone ''America/Bogota'')<now()-interval ''2 hours'') /*seg_mismo_dia*/ and');
 if position('seg_mismo_dia' in f)=0 then raise exception 'No se encontró la condición de fecha en seguimientos_auto_tomar'; end if;
 execute f;
end $m$;

-- Third run at 7:05 p. m. (Bogotá), Monday to Saturday, so afternoon visits get their message the same day.
select cron.unschedule('seguimientos-automaticos-noche') where exists(select 1 from cron.job where jobname='seguimientos-automaticos-noche');
select cron.schedule('seguimientos-automaticos-noche','5 0 * * 0,2-6',(select command from cron.job where jobname='seguimientos-automaticos'));

-- The customer marks her own favorites from the signed link (only the server, with the service account, calls it).
create or replace function public.favoritos_por_clienta(p_id uuid, p_codigos text[])
returns text[] language plpgsql security definer set search_path='' as $$
declare c public.primeras_citas; cods text[];
begin
 select * into c from public.primeras_citas where id=p_id for update;
 if c.id is null then raise exception 'Visita no encontrada.'; end if;
 select coalesce(array_agg(distinct upper(btrim(x))),'{}') into cods from unnest(coalesce(p_codigos,'{}')) x
  where btrim(x)<>'' and exists(select 1 from public.vestidos v where upper(btrim(v.codigo))=upper(btrim(x)) and not coalesce(v.archivado,false) and (v.sede_actual_id=c.sede_id or v.sede_principal_id=c.sede_id));
 if cardinality(cods)=0 then raise exception 'Elige al menos un vestido.'; end if;
 if cardinality(cods)>3 then raise exception 'Máximo 3 vestidos favoritos.'; end if;
 update public.primeras_citas set favoritos=cods, updated_at=clock_timestamp() where id=p_id;
 insert into public.primeras_citas_historial(cita_id,usuario_id,accion,detalle) values(p_id,null,'Favoritos marcados por la clienta',array_to_string(cods,', '));
 return cods;
end $$;
revoke all on function public.favoritos_por_clienta(uuid,text[]) from public, anon, authenticated;
grant execute on function public.favoritos_por_clienta(uuid,text[]) to service_role;
