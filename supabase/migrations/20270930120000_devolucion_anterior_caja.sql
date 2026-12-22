-- Devoluciones anteriores (cargadas desde la hoja de depósitos): la sede corrige el medio y la cuenta,
-- y el ERP las pasa solas a la caja del día de la devolución, sin mandar nada a Siigo (orden del dueño, 22/12/2026).
-- Efectivo en un día cerrado exige reabrir ese día; una transferencia puede ir a un día cerrado.
do $m$
declare f text:=pg_get_functiondef('private.editar_movimiento_deposito(text,uuid,jsonb)'::regprocedure);
 viejo text:='  update public.devoluciones_depositos set monto_devuelto=n,monto_descuento=desc_,fecha_devolucion=f,motivo_descuento=mot,observaciones=obs where id=d.id;
 elsif p_origen=''soporte'' then';
 nuevo text:='  update public.devoluciones_depositos set monto_devuelto=n,monto_descuento=desc_,fecha_devolucion=f,motivo_descuento=mot,observaciones=obs where id=d.id;
  -- With a method chosen, the earlier return goes to (or is corrected in) the cash register of its day.
  if met is not null and n>0 and f>=coalesce(private.caja_inicio(c.sede_id),f) then
   declare cm public.caja_movimientos; cta uuid:=nullif(p_datos->>''cuenta_id'','''')::uuid;
   begin
    if met<>''Efectivo'' and cta is null then raise exception ''Elige la cuenta de la que salió la devolución.''; end if;
    select * into cm from public.caja_movimientos where origen=''devolucion'' and origen_id=d.id and anulado_at is null limit 1;
    if (cm.id is not null and cm.medio=''Efectivo'' and private.caja_dia_cerrado(c.sede_id,cm.fecha))
     or (met=''Efectivo'' and private.caja_dia_cerrado(c.sede_id,f)) then
     raise exception ''La caja del % está cerrada: reábrela en Cierres de caja para mover efectivo y vuelve a guardar.'',to_char(case when cm.id is not null and cm.medio=''Efectivo'' and private.caja_dia_cerrado(c.sede_id,cm.fecha) then cm.fecha else f end,''DD/MM/YYYY'');
    end if;
    if cm.id is null then
     insert into public.caja_movimientos(sede_id,fecha,tipo,categoria,descripcion,medio,cuenta_id,valor,origen,origen_id,contrato_id,usuario_id)
     values(c.sede_id,f,''egreso'',''Devolución de depósito'',left(format(''Devolución de depósito %s · %s (devolución anterior)'',c.numero_contrato,c.cliente_nombre),500),met,case when met=''Efectivo'' then null else cta end,n,''devolucion'',d.id,cid,auth.uid());
    else
     update public.caja_movimientos set fecha=f,medio=met,cuenta_id=case when met=''Efectivo'' then null else cta end,valor=n where id=cm.id;
    end if;
   end;
  end if;
 elsif p_origen=''soporte'' then';
begin
 if position(viejo in f)=0 then raise exception 'No se encontró el bloque de devolución anterior'; end if;
 execute replace(f,viejo,nuevo);
end $m$;

-- Las dos devoluciones corregidas a mano el 22/12/2026 quedan ligadas a su devolución anterior (no se duplican).
update public.caja_movimientos set origen='devolucion', origen_id='e0364c09-7897-42f6-8a2f-d31335d1baf1' where id='afcc12e8-e985-4956-ace9-ffcbc0e756ef' and origen is null;
update public.caja_movimientos set origen='devolucion', origen_id='d110bdb9-89cb-46ed-bc3a-ea1a4ae61f69' where id='1516a1cc-24da-4158-b60a-80bb910725ef' and origen is null;
