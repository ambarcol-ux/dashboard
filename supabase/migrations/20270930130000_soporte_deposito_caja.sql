-- Editar el «comprobante de ingreso anterior» del depósito: también corrige lo pagado del contrato y el ingreso del
-- depósito en la caja (valor, medio y cuenta), para que la sede lo arregle sola (orden del dueño, 22/12/2026).
-- Efectivo en un día cerrado exige reabrir ese día; una transferencia puede ir a un día cerrado.
do $m$
declare f text:=pg_get_functiondef('private.editar_movimiento_deposito(text,uuid,jsonb)'::regprocedure);
 viejo text:='  update public.soportes_depositos_anteriores set monto=n,metodo=coalesce(met,metodo) where contrato_id=s.contrato_id;';
 nuevo text:='  update public.soportes_depositos_anteriores set monto=n,metodo=coalesce(met,metodo) where contrato_id=s.contrato_id;
  -- What the contract shows as paid follows the corrected receipt.
  if coalesce(c.deposito_pagado_previo,0)=coalesce(s.monto,0) then update public.contratos set deposito_pagado_previo=n where id=cid; end if;
  -- The deposit income of this receipt in the cash register (registered at delivery) follows it too.
  declare cm public.caja_movimientos; cta uuid:=nullif(p_datos->>''cuenta_id'','''')::uuid; nm text:=coalesce(met,s.metodo);
  begin
   select x.* into cm from public.caja_movimientos x where x.contrato_id=cid and x.origen=''deposito'' and x.tipo=''ingreso'' and x.anulado_at is null and x.valor=s.monto
    and (exists(select 1 from public.entregas_bitacora b where b.id=x.origen_id and b.contrato_id=cid) or x.origen_id=cid) order by x.created_at limit 1;
   if cm.id is not null then
    if (cm.medio=''Efectivo'' or nm=''Efectivo'') and private.caja_dia_cerrado(cm.sede_id,cm.fecha) then
     raise exception ''La caja del % está cerrada: reábrela en Cierres de caja para mover efectivo y vuelve a guardar.'',to_char(cm.fecha,''DD/MM/YYYY'');
    end if;
    if nm<>''Efectivo'' and cta is null and (cm.medio=''Efectivo'' or cm.cuenta_id is null) then raise exception ''Elige la cuenta donde llegó el depósito.''; end if;
    update public.caja_movimientos set valor=n,medio=nm,cuenta_id=case when nm=''Efectivo'' then null else coalesce(cta,cm.cuenta_id) end where id=cm.id;
   end if;
  end;';
begin
 if position(viejo in f)=0 then raise exception 'No se encontró el bloque del comprobante anterior'; end if;
 execute replace(f,viejo,nuevo);
end $m$;
