-- Abono with its destination account (owner's order, 01/12/2026): «Registrar abono» asks «¿A qué cuenta llegó?» for transfers and card
-- payments, so the cash movement is born with its bank and the Siigo receipt goes out at closing without «Sin cuenta». The new overload
-- (with p_cuenta) validates the account and hands it to private.caja_auto_pago through a transaction setting.
-- Reversible: drop function public.registrar_abono_contrato(uuid,numeric,text,text,text,jsonb,date,uuid) and
-- private.registrar_abono_contrato_cuenta(...); restore private.caja_auto_pago without the 11th argument.

create or replace function private.registrar_abono_contrato_cuenta(p_contrato uuid, p_valor numeric, p_medio text, p_recibo text, p_observaciones text, p_soportes jsonb, p_fecha date, p_cuenta uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare sede uuid; banco boolean:=btrim(coalesce(p_medio,'')) in ('Transferencia','Tarjeta');
begin
 select sede_id into sede from public.contratos where id=p_contrato;
 if banco and p_cuenta is null and exists(select 1 from public.cuentas_dinero x where x.activo and not coalesce(x.solo_depositos,false) and x.tipo<>'efectivo' and (x.sede_id is null or x.sede_id=sede)) then
  raise exception 'Elige a qué cuenta llegó el dinero.'; end if;
 if banco and p_cuenta is not null and not exists(select 1 from public.cuentas_dinero x where x.id=p_cuenta and x.activo and not coalesce(x.solo_depositos,false) and x.tipo<>'efectivo' and (x.sede_id is null or x.sede_id=sede)) then
  raise exception 'Esa cuenta no es de esta sede o no está activa.'; end if;
 perform set_config('app.cuenta_abono',case when banco then coalesce(p_cuenta::text,'') else '' end,true);
 return private.registrar_abono_contrato_fecha(p_contrato,p_valor,p_medio,p_recibo,p_observaciones,p_soportes,p_fecha);
end $$;

create or replace function public.registrar_abono_contrato(p_contrato uuid, p_valor numeric, p_medio text, p_recibo text, p_observaciones text, p_soportes jsonb, p_fecha date, p_cuenta uuid)
returns uuid language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.contratos where id=p_contrato) then raise exception 'No tienes acceso a este contrato.' using errcode='42501'; end if;
 return private.registrar_abono_contrato_cuenta(p_contrato,p_valor,p_medio,p_recibo,p_observaciones,p_soportes,p_fecha,p_cuenta);
end $$;
grant execute on function public.registrar_abono_contrato(uuid,numeric,text,text,text,jsonb,date,uuid) to authenticated;

do $m$
declare f text:=pg_get_functiondef('private.caja_auto_pago()'::regprocedure); n text;
begin
 n:=replace(f,'c.id,''pago'',new.id);','c.id,''pago'',new.id,nullif(current_setting(''app.cuenta_abono'',true),'''')::uuid);');
 if n=f then raise exception 'caja_auto_pago: no se pudo ajustar'; end if;
 execute n;
end $m$;
