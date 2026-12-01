-- Cash payments to suppliers leave the cash register by themselves (owner's order, 01/12/2026): «Pagos a proveedores» with medio Efectivo
-- creates the egress «Pago a proveedores» in the caja of the store of the paid services, on the payment date (origen 'pago_proveedor', so
-- it is not asked again as a purchase for Siigo). Annulling the payment annuls that egress. A closed day is not touched.
-- Reversible: restore both functions from 20270725120000 / 20261015180000, drop column pagos_proveedor.caja_movimiento_id and the previous
-- caja_movimientos_origen_check (without 'pago_proveedor').

alter table public.pagos_proveedor add column if not exists caja_movimiento_id uuid references public.caja_movimientos(id);
alter table public.caja_movimientos drop constraint caja_movimientos_origen_check, add constraint caja_movimientos_origen_check check (origen = any (array['pago','deposito','devolucion',
 'pago_fijo','plan_ahorro','gasto','entre_sedes_salida','entre_sedes_entrada','prestamo_socio_entrada','prestamo_socio_salida','venta_abono','pago_proveedor']));

do $m$
declare f text; n text;
begin
 f:=pg_get_functiondef('private.registrar_pago_proveedor(jsonb)'::regprocedure);
 n:=replace(f,'n int; n2 int; total numeric:=0; total2 numeric:=0; new_id uuid;','n int; n2 int; total numeric:=0; total2 numeric:=0; new_id uuid; sedes_pago uuid[]; mov uuid;');
 n:=replace(n,' return new_id;
end',' if med=''Efectivo'' then
  select array_agg(distinct x) into sedes_pago from (
   select c.sede_id x from public.contrato_servicios s join public.contratos c on c.id=s.contrato_id where s.id=any(coalesce(ids,''{}''))
   union select v.sede_actual_id from public.mantenimiento_bitacora m join public.vestidos v on v.id=m.vestido_id where m.id=any(coalesce(arr,''{}''))) q where x is not null;
  if coalesce(cardinality(sedes_pago),0)<>1 then raise exception ''Un pago en efectivo sale de la caja de una sola sede: paga por separado los servicios de cada sede.''; end if;
  if private.caja_dia_cerrado(sedes_pago[1],f) then raise exception ''La caja del % ya está cerrada: pide reabrirla o paga con otra fecha.'',to_char(f,''DD/MM/YYYY''); end if;
  insert into public.caja_movimientos(sede_id,fecha,tipo,categoria,medio,valor,descripcion,origen,origen_id,usuario_id)
  values(sedes_pago[1],f,''egreso'',''Pago a proveedores'',''Efectivo'',total+total2,
   left(''Pago a proveedor ''||coalesce((select nombre from public.proveedores where id=prov),'''')||coalesce('' · ''||ref,'''')||'' (comprobante en Pagos a proveedores)'',500),''pago_proveedor'',new_id,auth.uid())
  returning id into mov;
  update public.pagos_proveedor set caja_movimiento_id=mov where id=new_id;
 end if;
 return new_id;
end');
 if n=f or position('sedes_pago uuid[]' in n)=0 or position('''pago_proveedor'',new_id' in n)=0 then raise exception 'registrar_pago_proveedor: no se pudo ajustar'; end if;
 execute n;
 f:=pg_get_functiondef('private.anular_pago_proveedor(uuid,text)'::regprocedure);
 n:=replace(f,'''Pagado'';
end','''Pagado'';
 if p.caja_movimiento_id is not null then
  if exists(select 1 from public.caja_movimientos m where m.id=p.caja_movimiento_id and m.anulado_at is null and private.caja_dia_cerrado(m.sede_id,m.fecha)) then
   raise exception ''La salida de caja de este pago es de un día ya cerrado: reabre esa caja para anularlo.''; end if;
  update public.caja_movimientos set anulado_at=now(),anulado_por=auth.uid(),motivo_anulacion=left(''Pago a proveedor anulado: ''||reason,500) where id=p.caja_movimiento_id and anulado_at is null;
 end if;
end');
 if n=f then raise exception 'anular_pago_proveedor: no se pudo ajustar'; end if;
 execute n;
end $m$;
