-- Siigo caído (5xx, timeout): reintentar cada 30 min hasta 3 días sin gastar intentos (orden del dueño 23/12/2026).
do $m$
declare f text:=pg_get_functiondef('public.siigo_resultado_servidor(uuid,boolean,text,text,text,jsonb,boolean)'::regprocedure);
 viejo text:='intentos=intentos+case when p_ok or p_esperar then 0 else 1 end';
 nuevo text:='intentos=intentos+case when p_ok or p_esperar or (coalesce(p_error,'''') like ''Siigo caído:%'' and created_at>now()-interval ''3 days'') then 0 else 1 end';
begin
 if position(nuevo in f)=0 then
  if position(viejo in f)=0 then raise exception 'No se encontró el conteo de intentos'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;
