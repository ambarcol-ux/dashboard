-- Old rules in «Novedades contables» that no longer apply (owner's order, 01/12/2026):
-- 1) «Contrato sin factura en Siigo»: contracts from before Siigo was connected (20/11/2026) that already have their invoice number
--    written were invoiced in the old system; only a missing or incomplete number (e.g. «FV-1-») is still a novelty.
-- 2) «Arreglo pagado sin pasar por Adaptaciones»: a payment made in «Pagos a proveedores» (origen pago_proveedor) already carries the
--    supplier and the paid services; it is not a loose expense.
-- Reversible: remove the added conditions.
do $m$
declare f text:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure); n text;
begin
 n:=replace(f,'and not exists(select 1 from public.siigo_historico h where h.contrato_id=k.id and h.tipo=''factura'')',
  'and not exists(select 1 from public.siigo_historico h where h.contrato_id=k.id and h.tipo=''factura'')
  and not (k.created_at<timestamptz ''2026-11-20 00:00-05'' and coalesce(k.numero_factura,'''') ~ ''[0-9]{2,}$'')');
 n:=replace(n,'and coalesce(m.origen,'''') not in (''devolucion'',''gasto'')','and coalesce(m.origen,'''') not in (''devolucion'',''gasto'',''pago_proveedor'')');
 if n=f or position('2026-11-20 00:00-05' in n)=0 or position('''pago_proveedor'')' in n)=0 then raise exception 'novedades_contables: no se pudo ajustar'; end if;
 execute n;
end $m$;
