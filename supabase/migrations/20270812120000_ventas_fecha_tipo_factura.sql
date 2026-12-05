-- Ventas de vestidos: fecha elegible (hasta 31 días atrás), tipo de factura y pagado en el comprobante. Aditiva.
alter table public.ventas_vestidos add column if not exists tipo_factura text check (tipo_factura in ('electronica','ingreso'));

do $mig$
declare d text; o text;
begin
 d:=pg_get_functiondef('public.registrar_venta_vestido(jsonb)'::regprocedure); o:=d;
 d:=replace(d,'nuevo uuid; mov uuid; total numeric; pago numeric;',
  'nuevo uuid; mov uuid; total numeric; pago numeric; f date:=coalesce(nullif(p_datos->>''fecha'','''')::date,private.caja_hoy()); tf text:=nullif(p_datos->>''tipo_factura'','''');');
 d:=replace(d,' insert into public.ventas_vestidos(',
  ' if f>private.caja_hoy() or f<private.caja_hoy()-31 then raise exception ''La fecha de la venta debe ser de hoy o de los últimos 31 días.''; end if;
 if tf is not null and tf not in (''electronica'',''ingreso'') then raise exception ''Elige el tipo de factura: electrónica o de ingreso.''; end if;
 if private.caja_dia_cerrado(v.sede_actual_id,f) and (private.caja_inicio(v.sede_actual_id) is null or f>=private.caja_inicio(v.sede_actual_id)) then
  raise exception ''La caja del % ya está cerrada: pide en Cierres de caja que la reabran y vuelve a registrar la venta.'',to_char(f,''DD/MM/YYYY''); end if;
 insert into public.ventas_vestidos(');
 d:=replace(d,'creado_por,pagado)','creado_por,pagado,tipo_factura)');
 d:=replace(d,'auth.uid(),auth.uid(),pago)','auth.uid(),auth.uid(),pago,tf)');
 d:=replace(d,'values(v.id,v.sede_actual_id,private.caja_hoy(),','values(v.id,v.sede_actual_id,f,');
 d:=replace(d,'''fecha'',private.caja_hoy(),''tipo'',''ingreso''','''fecha'',f,''tipo'',''ingreso''');
 d:=replace(d,'Las ventas con saldo pendiente están en prueba solo en la sede piloto: cobra el total.','Las ventas con saldo pendiente no están activas en esta sede: cobra el total.');
 if d=o or position('pago,tf)' in d)=0 or position('''fecha'',f,' in d)=0 or position('private.caja_hoy(),v.precio_venta' in d)>0 then raise exception 'registrar_venta_vestido: parche incompleto'; end if;
 execute d;

 d:=pg_get_functiondef('private.siigo_venta_documento()'::regprocedure); o:=d;
 d:=replace(d,'''tipo_factura'',coalesce(private.siigo_param(new.sede_id)','''tipo_factura'',coalesce(new.tipo_factura,private.siigo_param(new.sede_id)');
 if d=o then raise exception 'siigo_venta_documento: parche incompleto'; end if;
 execute d;

 d:=pg_get_functiondef('private.venta_comprobante(uuid)'::regprocedure); o:=d;
 d:=replace(d,'''total'',s.total,','''total'',s.total,''pagado'',coalesce(s.pagado,s.total),''tipo_factura'',s.tipo_factura,');
 if d=o then raise exception 'venta_comprobante: parche incompleto'; end if;
 execute d;
end $mig$;
