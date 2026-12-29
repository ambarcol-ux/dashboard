-- Fix: «record "new" has no field "tipo"» al registrar un gasto. La función también se usa en public.gastos, que no tiene tipo ni origen:
-- se leen por to_jsonb(new) (null en gastos). Misma lógica; reversible volviendo a la definición de 20271004120000.
create or replace function private.bloqueo_gasto() returns trigger language plpgsql security definer set search_path='' as $$
declare d date; n int; j jsonb:=to_jsonb(new);
begin
 if TG_TABLE_NAME='caja_movimientos' and (coalesce(j->>'tipo','')<>'egreso' or coalesce(j->>'origen','') not in ('','gasto')) then return new; end if;
 if not private.bloqueo_sede_activo(new.sede_id) then return new; end if;
 d:=private.caja_dia_abierto(new.sede_id,private.caja_hoy()-1);
 if d is not null then
  raise exception 'No se pueden registrar gastos ni salidas: la caja del % está sin cerrar. Ciérrala en Caja › Cierres de caja.',to_char(d,'DD/MM/YYYY') using errcode='P0001';
 end if;
 n:=private.bloqueo_pagos_sin_soporte(new.sede_id);
 if n>0 then
  raise exception 'No se pueden registrar gastos: hay % pago(s) de contratos sin soporte de hace más de 2 días. Adjunta el comprobante en cada contrato (sale en el Dashboard como «Pagos sin soporte»).',n using errcode='P0001';
 end if;
 return new;
end $$;
