-- Excepción temporal (orden del dueño, 19/12/2026): Bogotá puede registrar movimientos de caja de días
-- anteriores a los últimos 31 (desde el inicio de su caja) hasta el 31/12/2026, para poner al día sus cajas
-- con sus comprobantes. Se vence sola; las demás sedes siguen con la regla de 31 días.
do $m$
declare f text:=pg_get_functiondef('private.registrar_movimiento_caja(jsonb)'::regprocedure);
 viejo constant text:='private.caja_hoy()<=date ''2026-12-15''))';
 nuevo constant text:='private.caja_hoy()<=date ''2026-12-15'') and not (s=''c5a8e454-b89f-417d-9f01-b74253b5a237''::uuid and private.caja_hoy()<=date ''2026-12-31''))';
begin
 if position(nuevo in f)=0 then
  if position(viejo in f)=0 then raise exception 'No se encontró la excepción de 31 días'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;
