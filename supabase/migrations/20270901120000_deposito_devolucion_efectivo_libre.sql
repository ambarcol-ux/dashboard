-- Orden del dueño (17/12/2026): un depósito recibido por transferencia se puede devolver en efectivo, en todas las sedes.
-- Se quita solo la exigencia de entrada en efectivo; siguen el comprobante obligatorio, el saldo y la salida de caja.
-- Reversible: volver a crear las funciones desde la migración anterior.
do $m$
declare fn text; f text;
 viejo text:='if efectivo<n+d then raise exception ''La devolución en efectivo requiere entrada en efectivo suficiente.''; end if;';
begin
 foreach fn in array array['private.gestionar_deposito(text,jsonb)','private.gestionar_deposito_original(text,jsonb)'] loop
  f:=pg_get_functiondef(fn::regprocedure);
  if position(viejo in f)=0 then raise exception 'No se encontró la regla en %', fn; end if;
  execute replace(f,viejo,'-- Devolución en efectivo permitida aunque el depósito haya entrado por transferencia.');
 end loop;
end $m$;
