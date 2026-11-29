-- Cash register: a manual movement must go through the right route (owner's order, 29/11/2026).
-- «Otro egreso» was being used to send cash to bank accounts, return deposits and pay bonuses without control.
-- The rule lives in the database, so it applies to every screen (register and edit). Administration is exempt.
-- Only manual movements (origen is null); the ones the ERP creates (abonos, depósitos, devoluciones) are not touched.
-- Reversible: drop trigger caja_ruta_correcta on public.caja_movimientos; drop function private.caja_ruta_correcta().

create or replace function private.caja_ruta_correcta() returns trigger
language plpgsql security definer set search_path='' as $$
declare d text:=lower(coalesce(new.descripcion,''));
begin
 if new.origen is not null or new.anulado_at is not null or auth.uid() is null or public.es_admin() then return new; end if;
 if tg_op='UPDATE' and new.categoria is not distinct from old.categoria and new.descripcion is not distinct from old.descripcion then return new; end if;
 if new.tipo='egreso' then
  if d ~ '(devoluci[oó]n|devol\.?|\mdv\M).{0,25}(dep[oó]sito|\mdp\M|garant)' or d ~ '\mdv[ -]?dp\M' then
   raise exception 'Las devoluciones de depósito no se registran aquí: hazla en Depósitos y devoluciones › Aprobar devolución. Así sale de la caja, va a Siigo y la clienta recibe su recibo.' using errcode='P0001'; end if;
  if new.categoria<>'Consignación a banco' and d ~ '(consign|cuenta de|davivienda|bancolombia|nequi|daviplata)' then
   raise exception 'Esto es una consignación: usa la categoría «Consignación a banco» y elige la cuenta donde se consignó. Si la cuenta no está en la lista, pídele a administración que la autorice.' using errcode='P0001'; end if;
  if new.categoria<>'Nómina / anticipos' and d ~ '(\mbono|bonificaci|dominical|n[oó]mina|sueldo|salario|quincena|anticipo)' then
   raise exception 'Bonos, dominicales, sueldos y anticipos van en la categoría «Nómina / anticipos».' using errcode='P0001'; end if;
  if new.categoria='Otro egreso' and (length(btrim(d))<15 or coalesce(new.comprobante_path,'')='') then
   raise exception '«Otro egreso» necesita comprobante y una descripción clara de en qué se gastó (mínimo 15 letras). Si es transporte, compra, nómina o consignación, usa esa categoría.' using errcode='P0001'; end if;
 elsif new.tipo='ingreso' then
  if new.categoria='Pago de contrato' or d ~ '(\mabono|saldo del contrato|dep[oó]sito)' then
   raise exception 'Los abonos se registran desde el contrato (Registrar Abono) y los depósitos en Depósitos › Pago de depósito: así quedan en el contrato, en Siigo y la clienta recibe su recibo.' using errcode='P0001'; end if;
 end if;
 return new;
end $$;

create or replace trigger caja_ruta_correcta before insert or update of categoria, descripcion on public.caja_movimientos
 for each row execute function private.caja_ruta_correcta();
