-- No payment on a closed cash-register day (owner's order, 03/12/2026): BOG-0119's initial payment ($440.000 cash) was saved at 6:51 p.m.
-- after the day was closed at 6:13 p.m. and stayed out of the cash register. Every new payment (initial or later) whose day is already
-- closed is refused with how to fix it (reopen that day). Adjustments («Ajuste:…») and server jobs are not affected.
-- public.caja_dia_esta_cerrado lets the new-contract form warn before saving. Reversible: drop trigger pagos_caja_cerrada,
-- private.pago_caja_cerrada() and public.caja_dia_esta_cerrado(uuid,date).

create or replace function private.pago_caja_cerrada() returns trigger language plpgsql security definer set search_path='' as $$
declare s uuid; d date;
begin
 if new.anulado_at is not null or coalesce(new.observaciones,'') like 'Ajuste:%' or auth.uid() is null then return new; end if;
 select sede_id into s from public.contratos where id=new.contrato_id;
 d:=coalesce(private.dia_pago(new.fecha_pago),private.caja_hoy());
 if s is not null and private.caja_dia_cerrado(s,d) and (private.caja_inicio(s) is null or d>=private.caja_inicio(s)) then
  raise exception 'La caja del % ya está cerrada: pide en Cierres de caja que la reabran para registrar este abono, así el dinero queda en la caja.',to_char(d,'DD/MM/YYYY');
 end if;
 return new;
end $$;
create trigger pagos_caja_cerrada before insert on public.pagos for each row execute function private.pago_caja_cerrada();

create or replace function public.caja_dia_esta_cerrado(p_sede uuid, p_fecha date) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(private.caja_dia_cerrado(p_sede,coalesce(p_fecha,private.caja_hoy())),false);
$$;
grant execute on function public.caja_dia_esta_cerrado(uuid,date) to authenticated;
