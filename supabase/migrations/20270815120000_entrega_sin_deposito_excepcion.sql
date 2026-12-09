-- Excepción por contrato (orden del dueño 09/12/2026): entregar sin depósito solo en el contrato que administración autorice.
-- Regla general intacta. Reversible: update public.contratos set entrega_sin_deposito=false; y restaurar las dos funciones anteriores.
alter table public.contratos add column if not exists entrega_sin_deposito boolean not null default false;

create or replace function public.contrato_tiene_deposito_valido(p_contrato uuid)
 returns boolean language sql stable set search_path to ''
as $function$
 select exists(select 1 from public.contratos c where c.id=p_contrato and (coalesce(c.valor_deposito,0)>0 or c.entrega_sin_deposito) and private.acceso_deposito(c.id));
$function$;

do $m$
declare f text:=pg_get_functiondef('private.bloquear_entrega_sin_deposito()'::regprocedure);
begin
 if position('c.entrega_sin_deposito' in f)=0 then
  f:=replace(f,$a$ if coalesce(c.valor_deposito,0)<=0 then raise exception 'Primero registra el depósito recibido.'; end if;$a$,
   $b$ if c.entrega_sin_deposito and coalesce(c.valor_deposito,0)=0 then
  if lower(c.estado) in ('cancelado','anulado','rechazado','finalizado') then raise exception 'El contrato no permite nuevas entregas.'; end if;
  if coalesce(c.saldo,0)>0 then raise exception 'El contrato tiene saldo pendiente.'; end if;
  insert into public.bitacora_contratos(contrato_id,accion,detalle,usuario) values(c.id,'Entrega sin depósito (autorizada por administración)',jsonb_build_object('entrega_id',new.id,'soporte',new.comprobante_deposito_path)::text,(select coalesce(p.nombre,p.email) from public.profiles p where p.id=auth.uid()));
  return new;
 end if;
 if coalesce(c.valor_deposito,0)<=0 then raise exception 'Primero registra el depósito recibido.'; end if;$b$);
  if position('c.entrega_sin_deposito' in f)=0 then raise exception 'No se encontró el punto de cambio'; end if;
  execute f;
 end if;
end $m$;

update public.contratos set entrega_sin_deposito=true where numero_contrato='BOG-2026-0117' and coalesce(valor_deposito,0)=0;
