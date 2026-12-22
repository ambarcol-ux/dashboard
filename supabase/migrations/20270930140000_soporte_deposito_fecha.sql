-- Comprobante de ingreso anterior del depósito: la sede corrige también la FECHA en que entró el depósito,
-- y el ingreso del depósito en la caja se mueve a ese día (orden del dueño, 22/12/2026).
alter table public.soportes_depositos_anteriores add column if not exists fecha date;
do $m$
declare f text:=pg_get_functiondef('private.editar_movimiento_deposito(text,uuid,jsonb)'::regprocedure);
 a1 text:='  update public.soportes_depositos_anteriores set monto=n,metodo=coalesce(met,metodo) where contrato_id=s.contrato_id;';
 b1 text:='  if f is not null and f>(now() at time zone ''America/Bogota'')::date then raise exception ''Revisa la fecha (no puede ser futura).''; end if;
  update public.soportes_depositos_anteriores set monto=n,metodo=coalesce(met,metodo),fecha=coalesce(f,fecha) where contrato_id=s.contrato_id;';
 a2 text:='    if (cm.medio=''Efectivo'' or nm=''Efectivo'') and private.caja_dia_cerrado(cm.sede_id,cm.fecha) then
     raise exception ''La caja del % está cerrada: reábrela en Cierres de caja para mover efectivo y vuelve a guardar.'',to_char(cm.fecha,''DD/MM/YYYY'');
    end if;';
 b2 text:='    if (cm.medio=''Efectivo'' or nm=''Efectivo'') and (private.caja_dia_cerrado(cm.sede_id,cm.fecha) or (f is not null and f<>cm.fecha and private.caja_dia_cerrado(cm.sede_id,f))) then
     raise exception ''La caja del % está cerrada: reábrela en Cierres de caja para mover efectivo y vuelve a guardar.'',to_char(case when private.caja_dia_cerrado(cm.sede_id,cm.fecha) then cm.fecha else f end,''DD/MM/YYYY'');
    end if;';
 a3 text:='    update public.caja_movimientos set valor=n,medio=nm,cuenta_id=case when nm=''Efectivo'' then null else coalesce(cta,cm.cuenta_id) end where id=cm.id;';
 b3 text:='    update public.caja_movimientos set valor=n,medio=nm,fecha=coalesce(f,cm.fecha),cuenta_id=case when nm=''Efectivo'' then null else coalesce(cta,cm.cuenta_id) end where id=cm.id;';
begin
 if position(a1 in f)=0 or position(a2 in f)=0 or position(a3 in f)=0 then raise exception 'No se encontró el bloque del comprobante anterior'; end if;
 execute replace(replace(replace(f,a1,b1),a2,b2),a3,b3);
end $m$;
