-- Asistente de cuadre (orden del dueño 23/12/2026): cuando un día no cuadra, el ERP dice de dónde puede venir la diferencia
-- y qué hacer, para que la sede lo resuelva sola. Solo lee; no cambia nada.
create or replace function public.caja_diagnostico(p_sede uuid, p_fecha date, p_diferencia numeric default 0)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare out jsonb:='[]'::jsonb; r record; d numeric:=coalesce(p_diferencia,0); dd text:=to_char(p_fecha,'DD/MM');
begin
 if p_sede is null or not (public.es_finanzas() or private.caja_operar(p_sede)) then raise exception 'No puedes revisar la caja de esta sede.' using errcode='42501'; end if;
 -- 1. Cash payments of contracts of that day that are not in the cash register.
 for r in select k.numero_contrato kn, p.valor_pagado v from public.pagos p join public.contratos k on k.id=p.contrato_id
  where k.sede_id=p_sede and p.anulado_at is null and p.medio_pago='Efectivo' and private.dia_pago(p.fecha_pago)=p_fecha
   and not exists(select 1 from public.caja_movimientos m where m.origen='pago' and m.origen_id=p.id and m.anulado_at is null) loop
  out:=out||jsonb_build_object('texto','El abono en efectivo de '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||' de '||r.kn||' está en el contrato, pero no en la caja del '||dd||'.',
   'paso','Toca el aviso «Abonos sin pasar a caja» y agrégalo a este día.');
 end loop;
 -- 2. A contract payment in this day's register whose contract says another date.
 for r in select k.numero_contrato kn, m.valor v, private.dia_pago(p.fecha_pago) fp from public.caja_movimientos m join public.pagos p on p.id=m.origen_id join public.contratos k on k.id=p.contrato_id
  where m.sede_id=p_sede and m.fecha=p_fecha and m.origen='pago' and m.anulado_at is null and private.dia_pago(p.fecha_pago)<>p_fecha loop
  out:=out||jsonb_build_object('texto','El abono de '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||' de '||r.kn||' está en la caja del '||dd||', pero el contrato dice que se pagó el '||to_char(r.fp,'DD/MM')||'.',
   'paso','Las dos fechas deben ser el día real del pago: si fue el '||dd||', corrige la fecha del abono en el contrato a ese día.');
 end loop;
 -- 3. Deposits or returns in cash registered for one date and sitting in the register of another.
 for r in select k.numero_contrato kn, x.tipo, x.monto v, x.fecha xf, m.fecha mf from public.movimientos_depositos x join public.contratos k on k.id=x.contrato_id
   join public.caja_movimientos m on m.origen_id=x.id and m.origen in ('deposito','devolucion') and m.anulado_at is null
  where m.sede_id=p_sede and x.metodo='Efectivo' and x.fecha is not null and m.fecha<>x.fecha and p_fecha in (m.fecha,x.fecha) loop
  out:=out||jsonb_build_object('texto',case when r.tipo='devolucion' then 'La devolución' else 'El depósito' end||' de '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||' de '||r.kn||' dice '||to_char(r.xf,'DD/MM')||', pero está en la caja del '||to_char(r.mf,'DD/MM')||'.',
   'paso','En Devoluciones de depósitos, toca Editar y deja la fecha real. Si mueve efectivo de un día cerrado, reabre ese día primero.');
 end loop;
 -- 4. Same value, type and day twice: possible duplicate.
 for r in select m.tipo, m.valor v, count(*) n from public.caja_movimientos m where m.sede_id=p_sede and m.fecha=p_fecha and m.anulado_at is null and m.medio='Efectivo'
  group by m.tipo, m.valor, lower(btrim(coalesce(m.categoria,''))) having count(*)>1 loop
  out:=out||jsonb_build_object('texto','Hay '||r.n||' '||case when r.tipo='ingreso' then 'ingresos' else 'egresos' end||' en efectivo de '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||' iguales en este día.',
   'paso','Revisa que no sea el mismo registrado dos veces. Si sobra uno, anúlalo con el motivo «duplicado».');
 end loop;
 if d<>0 then
  -- 5. A movement of exactly the difference.
  for r in select m.tipo, m.medio, m.valor v, coalesce(nullif(btrim(m.descripcion),''),m.categoria) ds, m.anulado_at is not null anul from public.caja_movimientos m
   where m.sede_id=p_sede and m.fecha=p_fecha and m.valor=abs(d) loop
   if r.anul then
    out:=out||jsonb_build_object('texto','Se anuló «'||r.ds||'» por '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||', el mismo valor de la diferencia.','paso','Si ese movimiento sí ocurrió, vuelve a registrarlo.');
   elsif r.medio<>'Efectivo' then
    out:=out||jsonb_build_object('texto','«'||r.ds||'» por '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||' está como '||lower(r.medio)||', y es el mismo valor de la diferencia.','paso','Si fue en efectivo, toca Editar y cambia el medio a Efectivo.');
   elsif (d<0 and r.tipo='ingreso') or (d>0 and r.tipo='egreso') then
    out:=out||jsonb_build_object('texto','«'||r.ds||'» por '||'$'||replace(to_char(r.v,'FM999,999,999,990'),',','.')||' es el mismo valor de la diferencia.',
     'paso',case when r.tipo='ingreso' then 'Si ese dinero no entró al cajón (fue por transferencia o no se recibió), corrígelo.' else 'Si ese dinero no salió del cajón, corrígelo o anúlalo.' end);
   end if;
  end loop;
  -- 6. «Base de caja» adds to the expected cash.
  if d<0 and exists(select 1 from public.caja_movimientos m where m.sede_id=p_sede and m.fecha=p_fecha and m.anulado_at is null and m.categoria='Base de caja') then
   out:=out||jsonb_build_object('texto','Este día tiene ingresos como «Base de caja», que suman a lo esperado.','paso','Regístralos solo si ese dinero entró de verdad al cajón ese día; si no, anúlalos.');
  end if;
  if jsonb_array_length(out)=0 then
   out:=out||jsonb_build_object('texto','No encontré un movimiento que explique '||case when d<0 then 'el faltante' else 'el sobrante' end||' de '||'$'||replace(to_char(abs(d),'FM999,999,999,990'),',','.')||'.',
    'paso',case when d<0 then 'Revisa salidas de efectivo sin registrar: consignaciones, entregas a la contadora, pagos o devoluciones. Regístralas con su soporte.'
     else 'Revisa ingresos en efectivo sin registrar: abonos, depósitos, ventas o base que mandó la contadora. Regístralos con su soporte.' end
     ||' Si no aparece, cierra con el conteo real y explícalo en Observaciones.');
  end if;
 end if;
 return out;
end $f$;
revoke all on function public.caja_diagnostico(uuid,date,numeric) from public, anon;
grant execute on function public.caja_diagnostico(uuid,date,numeric) to authenticated;
