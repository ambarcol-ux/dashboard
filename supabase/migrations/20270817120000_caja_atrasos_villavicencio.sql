-- Excepción temporal (orden del dueño, 10/12/2026): Villavicencio puede registrar movimientos de caja
-- de días anteriores a los últimos 31 (desde el inicio de su caja) hasta el 15/12/2026, para cerrar cajas atrasadas.
-- Se vence sola; las demás sedes siguen con la regla de 31 días.
do $m$
declare f text:=pg_get_functiondef('private.registrar_movimiento_caja(jsonb)'::regprocedure);
 viejo constant text:='if f is null or f>private.caja_hoy() or f<private.caja_hoy()-31 then';
 nuevo constant text:='if f is null or f>private.caja_hoy() or (f<private.caja_hoy()-31 and not (s=''011a56fd-a1bc-43a7-8bcc-4a7bb5a60457''::uuid and private.caja_hoy()<=date ''2026-12-15'')) then';
begin
 if position(nuevo in f)=0 then
  if position(viejo in f)=0 then raise exception 'No se encontró la regla de 31 días'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;
