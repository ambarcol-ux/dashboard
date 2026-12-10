-- Contabilidad y administración pueden registrar movimientos de caja de cualquier fecha desde el inicio de la caja
-- (orden del dueño, 10/12/2026). Siguen aplicando: día de caja abierto e inicio de la caja de la sede.
do $m$
declare f text:=pg_get_functiondef('private.registrar_movimiento_caja(jsonb)'::regprocedure);
 viejo constant text:='(f<private.caja_hoy()-31 and not (';
 nuevo constant text:='(f<private.caja_hoy()-31 and not private.es_finanzas() and not (';
begin
 if position(nuevo in f)=0 then
  if position(viejo in f)=0 then raise exception 'No se encontró la regla de 31 días'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;
