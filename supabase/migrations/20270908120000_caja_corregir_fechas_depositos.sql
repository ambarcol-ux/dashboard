-- Depósitos al día en la caja sin pedirlo por fuera (los abonos ya tienen «Cambiar fecha del abono», 20270708120000):
-- 1) Si cambia la fecha, el valor o el medio de un movimiento de depósito o devolución (Editar movimiento), su registro en la caja
--    se mueve igual; si el día está cerrado, pide reabrirlo.
-- 2) Depósitos y devoluciones que no entraron a la caja (el día estaba cerrado): aparecen en Cierres de caja para «Pasar a la caja»
--    o, para administración y contabilidad, «No va en la caja» con motivo. No toca Siigo.
-- Aditivo. Reversión: drop trigger caja_sync_deposito on public.movimientos_depositos;
--   drop function private.caja_sync_deposito(), private.caja_medio(text), public.caja_depositos_pendientes(), private.caja_depositos_pendientes(),
--   public.caja_pasar_deposito(uuid), public.caja_deposito_no_va(uuid,text);
--   alter table public.movimientos_depositos drop column caja_omitido_at, drop column caja_omitido_motivo, drop column caja_omitido_por;

alter table public.movimientos_depositos drop column caja_omitido_at, drop column caja_omitido_motivo, drop column caja_omitido_por;

alter table public.movimientos_depositos add column if not exists caja_omitido_at timestamptz,
 add column if not exists caja_omitido_motivo text, add column if not exists caja_omitido_por uuid;

create or replace function private.caja_medio(p text) returns text language sql immutable set search_path='' as $$
 select case when p ilike 'efectivo%' then 'Efectivo' when p ilike 'transfer%' then 'Transferencia' when p ilike 'tarjeta%' then 'Tarjeta' else 'Otro' end $$;

-- Movimiento de depósito o devolución: igual que el abono.
create or replace function private.caja_sync_deposito() returns trigger language plpgsql security definer set search_path='' as $$
declare x public.caja_movimientos; c public.contratos; ini date;
begin
 if new.tipo not in ('ingreso','devolucion') then return new; end if;
 if old.fecha is not distinct from new.fecha and old.monto is not distinct from new.monto and old.metodo is not distinct from new.metodo then return new; end if;
 select * into c from public.contratos where id=new.contrato_id; if c.id is null then return new; end if;
 ini:=private.caja_inicio(c.sede_id);
 select * into x from public.caja_movimientos where origen in ('deposito','devolucion') and origen_id=new.id and anulado_at is null limit 1;
 if x.id is null then
  if new.caja_omitido_at is null then
   perform private.caja_auto(c.sede_id,new.fecha,case when new.tipo='ingreso' then 'ingreso' else 'egreso' end,case when new.tipo='ingreso' then 'Depósito en garantía' else 'Devolución de depósito' end,
    new.metodo,new.monto,case when new.tipo='ingreso' then 'Depósito ' else 'Devolución de depósito ' end||c.numero_contrato,c.id,case when new.tipo='ingreso' then 'deposito' else 'devolucion' end,new.id,
    coalesce(new.cuenta_id,private.caja_cuenta_deposito(c.sede_id)));
  end if;
  return new;
 end if;
 if private.caja_dia_cerrado(x.sede_id,x.fecha) then raise exception 'La caja del % está cerrada: reábrela en Cierres de caja para cambiar este movimiento.',to_char(x.fecha,'DD/MM/YYYY'); end if;
 if new.fecha<>x.fecha and private.caja_dia_cerrado(x.sede_id,new.fecha) then raise exception 'La caja del % está cerrada: reábrela en Cierres de caja para mover este movimiento a ese día.',to_char(new.fecha,'DD/MM/YYYY'); end if;
 if (ini is not null and new.fecha<ini) or new.fecha>private.caja_hoy() or coalesce(new.monto,0)<=0 then
  update public.caja_movimientos set anulado_at=now(),anulado_por=auth.uid(),motivo_anulacion='El movimiento de depósito cambió a un día fuera de la caja' where id=x.id;
 else
  update public.caja_movimientos set fecha=new.fecha,valor=round(new.monto,2),medio=private.caja_medio(new.metodo),
   cuenta_id=case when private.caja_medio(new.metodo)='Efectivo' then null else coalesce(x.cuenta_id,new.cuenta_id,private.caja_cuenta_deposito(c.sede_id)) end where id=x.id;
 end if;
 return new;
end $$;
drop trigger if exists caja_sync_deposito on public.movimientos_depositos;
create trigger caja_sync_deposito after update of fecha,monto,metodo on public.movimientos_depositos for each row execute function private.caja_sync_deposito();

-- Depósitos y devoluciones que no entraron a la caja de su día.
create or replace function private.caja_depositos_pendientes() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sede_id',s.id,'sede',s.nombre,'fecha',m.fecha,'tipo',m.tipo,'valor',m.monto,'medio',m.metodo,
  'numero_contrato',c.numero_contrato,'cliente',c.cliente_nombre,'cerrado',private.caja_dia_cerrado(s.id,m.fecha)) order by s.nombre,m.fecha),'[]'::jsonb)
 from public.movimientos_depositos m join public.contratos c on c.id=m.contrato_id join public.sedes s on s.id=c.sede_id
 where s.activo is true and private.caja_ver(s.id) and coalesce(m.monto,0)>0 and m.caja_omitido_at is null
  and (m.tipo='devolucion' or (m.tipo='ingreso' and m.es_pago is true))
  and m.fecha<=private.caja_hoy() and (private.caja_inicio(s.id) is null or m.fecha>=private.caja_inicio(s.id))
  and not exists(select 1 from public.caja_movimientos x where x.origen in ('deposito','devolucion') and x.origen_id=m.id and x.anulado_at is null);
$$;
create or replace function public.caja_depositos_pendientes() returns jsonb language sql stable set search_path='' as $$ select private.caja_depositos_pendientes(); $$;

create or replace function public.caja_pasar_deposito(p_mov uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.movimientos_depositos; c public.contratos; ini date; nid uuid;
begin
 select * into m from public.movimientos_depositos where id=p_mov;
 select * into c from public.contratos where id=m.contrato_id;
 if m.id is null or c.id is null then raise exception 'Movimiento no encontrado.'; end if;
 if not private.caja_operar(c.sede_id) then raise exception 'No puedes registrar en la caja de esta sede.' using errcode='42501'; end if;
 ini:=private.caja_inicio(c.sede_id);
 if ini is not null and m.fecha<ini then raise exception 'Ese día es antes del inicio de la caja de la sede.'; end if;
 if private.caja_dia_cerrado(c.sede_id,m.fecha) then raise exception 'La caja del % está cerrada: reábrela primero.',to_char(m.fecha,'DD/MM/YYYY'); end if;
 nid:=private.caja_auto(c.sede_id,m.fecha,case when m.tipo='ingreso' then 'ingreso' else 'egreso' end,case when m.tipo='ingreso' then 'Depósito en garantía' else 'Devolución de depósito' end,
  m.metodo,m.monto,case when m.tipo='ingreso' then 'Depósito ' else 'Devolución de depósito ' end||c.numero_contrato,c.id,case when m.tipo='ingreso' then 'deposito' else 'devolucion' end,m.id,
  coalesce(m.cuenta_id,private.caja_cuenta_deposito(c.sede_id)));
 if nid is null then raise exception 'Ya está en la caja o no se pudo pasar.'; end if;
 return nid;
end $$;

create or replace function public.caja_deposito_no_va(p_mov uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.es_finanzas() then raise exception 'Solo administración o contabilidad.' using errcode='42501'; end if;
 if length(btrim(coalesce(p_motivo,'')))<5 then raise exception 'Escribe el motivo (mínimo 5 caracteres).'; end if;
 update public.movimientos_depositos set caja_omitido_at=now(),caja_omitido_motivo=btrim(p_motivo),caja_omitido_por=auth.uid() where id=p_mov;
end $$;
