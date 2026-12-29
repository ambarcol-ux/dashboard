-- Bloqueos por novedades de la sede (orden del dueño, 29/12/2026), activos desde el 05/01/2027.
-- Nunca frenan la venta (contratos, abonos, citas, IA): solo la acción ligada a la novedad.
--  1. Caja sin cerrar (gracia 1 día): no deja cerrar un día ni registrar gastos o salidas manuales si hay un día anterior abierto.
--  2. Pagos sin soporte (gracia 2 días): no deja registrar gastos nuevos.
--  3. Préstamos de vestido vencidos: la sede no puede pedir préstamos nuevos.
--  (El 4.º, contrato con saldo pendiente, ya existía: finalizar_contrato_con_deposito no deja finalizar.)
-- Administración (es_admin) no se bloquea y puede pausar los bloqueos de una sede con motivo (queda en sedes_historial).
-- Reversible: drop de los triggers y funciones, y de las dos columnas de sedes.

insert into public.config_parametros(clave,modulo,etiqueta,tipo,valor,minimo,maximo,orden,ayuda)
values('bloqueos_sede_desde','contratos','Bloqueos por novedades de la sede: desde (AAAAMMDD)','entero','20270105',20260101,20991231,90,
 'Desde esta fecha la sede no puede cerrar caja ni registrar gastos con días anteriores abiertos, ni gastos con pagos sin soporte de más de 2 días, ni pedir préstamos con préstamos vencidos.')
on conflict (clave) do nothing;

alter table public.sedes add column if not exists bloqueos_pausa_hasta timestamptz;
alter table public.sedes add column if not exists bloqueos_pausa_motivo text;

create or replace function private.bloqueo_sede_activo(p_sede uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and p_sede is not null and not public.es_admin()
  and to_char(private.caja_hoy(),'YYYYMMDD')::int>=private.cfg_int('bloqueos_sede_desde',20270105)
  and not exists(select 1 from public.sedes s where s.id=p_sede and s.bloqueos_pausa_hasta>now()); $$;

-- Oldest day with movements and no closure, before p_antes.
create or replace function private.caja_dia_abierto(p_sede uuid,p_antes date) returns date language sql stable security definer set search_path='' as $$
 select min(m.fecha) from public.caja_movimientos m where m.sede_id=p_sede and m.anulado_at is null and m.fecha<p_antes
  and (private.caja_inicio(p_sede) is null or m.fecha>=private.caja_inicio(p_sede)) and not private.caja_dia_cerrado(p_sede,m.fecha); $$;

create or replace function private.bloqueo_pagos_sin_soporte(p_sede uuid) returns int language sql stable security definer set search_path='' as $$
 select count(*)::int from public.pagos p join public.contratos c on c.id=p.contrato_id
 where c.sede_id=p_sede and p.anulado_at is null and p.valor_pagado>0 and p.created_at>=private.soportes_desde()
  and p.created_at>=now()-interval '30 days' and p.created_at<now()-interval '2 days'
  and lower(coalesce(c.estado,'')) not in ('cancelado','anulado','borrador','rechazado')
  and not exists(select 1 from public.soportes_pago s where s.pago_id=p.id and s.activo) and not private.pago_en_siigo(p.id); $$;

create or replace function private.bloqueo_caja_cierre() returns trigger language plpgsql security definer set search_path='' as $$
declare d date;
begin
 if new.reabierto_at is not null or not private.bloqueo_sede_activo(new.sede_id) then return new; end if;
 d:=private.caja_dia_abierto(new.sede_id,least(new.fecha,private.caja_hoy()-1));
 if d is not null then
  raise exception 'Primero cierra la caja del % en Caja › Cierres de caja: los días se cierran en orden.',to_char(d,'DD/MM/YYYY') using errcode='P0001';
 end if;
 return new;
end $$;
drop trigger if exists bloqueo_caja_cierre on public.caja_cierres;
create trigger bloqueo_caja_cierre before insert on public.caja_cierres for each row execute function private.bloqueo_caja_cierre();

create or replace function private.bloqueo_gasto() returns trigger language plpgsql security definer set search_path='' as $$
declare d date; n int;
begin
 if TG_TABLE_NAME='caja_movimientos' and (new.tipo<>'egreso' or coalesce(new.origen,'') not in ('','gasto')) then return new; end if;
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
drop trigger if exists bloqueo_gasto on public.caja_movimientos;
create trigger bloqueo_gasto before insert on public.caja_movimientos for each row execute function private.bloqueo_gasto();
drop trigger if exists bloqueo_gasto on public.gastos;
create trigger bloqueo_gasto before insert on public.gastos for each row execute function private.bloqueo_gasto();

create or replace function private.bloqueo_prestamo() returns trigger language plpgsql security definer set search_path='' as $$
declare n int;
begin
 if new.tipo<>'prestamo' or new.solicitado_por is null or not private.bloqueo_sede_activo(new.sede_destino_id) then return new; end if;
 select count(*) into n from public.traslados_bitacora t where t.tipo='prestamo' and t.estado='recibido' and t.sede_destino_id=new.sede_destino_id
  and t.fecha_devolucion<private.caja_hoy() and not exists(select 1 from public.traslados_bitacora d where d.traslado_padre_id=t.id and d.estado<>'rechazado');
 if n>0 then
  raise exception 'La sede tiene % préstamo(s) de vestido vencido(s). Devuélvelos en Traslados antes de pedir otro préstamo.',n using errcode='P0001';
 end if;
 return new;
end $$;
drop trigger if exists bloqueo_prestamo on public.traslados_bitacora;
create trigger bloqueo_prestamo before insert on public.traslados_bitacora for each row execute function private.bloqueo_prestamo();

-- Administración pausa los bloqueos de una sede (máximo 72 horas) con motivo; queda en el historial de sedes.
create or replace function public.bloqueos_pausar(p_sede uuid,p_horas int,p_motivo text) returns timestamptz language plpgsql security definer set search_path='' as $$
declare h timestamptz;
begin
 if not public.es_admin() then raise exception 'Solo administración puede pausar los bloqueos.' using errcode='42501'; end if;
 if coalesce(p_horas,0)<0 or p_horas>72 then raise exception 'La pausa va de 0 a 72 horas.'; end if;
 if p_horas>0 and nullif(btrim(p_motivo),'') is null then raise exception 'Escribe el motivo de la pausa.'; end if;
 h:=case when p_horas>0 then now()+make_interval(hours=>p_horas) end;
 update public.sedes set bloqueos_pausa_hasta=h,bloqueos_pausa_motivo=case when p_horas>0 then btrim(p_motivo) end where id=p_sede;
 if not found then raise exception 'Sede no encontrada.'; end if;
 return h;
end $$;
revoke all on function public.bloqueos_pausar(uuid,int,text) from public,anon;
grant execute on function public.bloqueos_pausar(uuid,int,text) to authenticated;
revoke all on function private.bloqueo_sede_activo(uuid),private.caja_dia_abierto(uuid,date),private.bloqueo_pagos_sin_soporte(uuid) from public,anon;
