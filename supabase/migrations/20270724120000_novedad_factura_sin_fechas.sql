-- «Factura de Siigo por corregir»: the ERP invoices carry no dates (only the dress, the contract number and the value), so a change of
-- event/fitting/delivery date does not need any correction in Siigo. Only dress reference and payment method changes stay, besides
-- value differences and dresses missing from the invoice. Reversible: put the date keys back in the array.
do $m$
declare f text:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure); n text;
begin
 n:=replace(f,'unnest(array[''fecha_evento'',''fecha_cita_medidas'',''fecha_prueba_final'',''fecha_entrega_envio'',''fecha_pre_xv'',''referencia_vestido'',''metodo_pago''])',
  'unnest(array[''referencia_vestido'',''metodo_pago''])');
 if n=f then raise exception 'novedades_contables: no se pudo ajustar'; end if;
 execute n;
end $m$;
