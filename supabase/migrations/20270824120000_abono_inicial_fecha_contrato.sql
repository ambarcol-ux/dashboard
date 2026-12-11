-- Abono inicial con la fecha del contrato (orden del dueño 11/12/2026).
-- Aditivo: nuevas versiones con p_fecha; las de 6 y 3 argumentos siguen igual.
-- La fecha se usa si no es futura, está dentro de los 31 días (sin límite para finanzas) y su caja no está cerrada; si no, hoy.
create or replace function private.fecha_abono_inicial(p_sede uuid, p_fecha date)
 returns date language plpgsql stable security definer set search_path to ''
as $function$
declare hoy date:=private.caja_hoy();
begin
 if p_fecha is null or p_fecha>hoy then return hoy; end if;
 if p_fecha<hoy-31 and not private.es_finanzas() then return hoy; end if;
 if p_fecha<coalesce(private.caja_inicio(p_sede),p_fecha) then return hoy; end if;
 if private.caja_dia_cerrado(p_sede,p_fecha) then return hoy; end if;
 return p_fecha;
end $function$;

create or replace function private.fechar_abono_inicial(p_pago uuid, p_fecha date)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
 update public.pagos set fecha_pago=(p_fecha::text||' 00:00:00+00')::timestamptz where id=p_pago;
 update public.caja_movimientos set fecha=p_fecha where origen='pago' and origen_id=p_pago and anulado_at is null;
 update public.siigo_documentos set datos=jsonb_set(datos,'{fecha}',to_jsonb(p_fecha::text)),updated_at=now()
  where origen_id=p_pago and tipo='recibo_caja' and estado in ('pendiente','error');
end $function$;

create or replace function public.registrar_pago_con_soporte(p_contrato uuid, p_valor numeric, p_medio text, p_recibo text, p_observaciones text, p_soportes jsonb, p_fecha date)
 returns uuid language plpgsql security definer set search_path to ''
as $function$
declare nuevo uuid; c public.contratos; f date;
begin
 if not exists(select 1 from public.contratos where id=p_contrato and (public.es_admin() or sede_id=any(coalesce(private.sedes_usuario(auth.uid()),'{}')))) then raise exception 'No tienes acceso a este contrato.' using errcode='42501'; end if;
 nuevo:=private.registrar_pago_con_soporte(p_contrato,p_valor,p_medio,p_recibo,p_observaciones,p_soportes);
 select * into c from public.contratos where id=p_contrato;
 f:=private.fecha_abono_inicial(c.sede_id,p_fecha);
 if f<>private.caja_hoy() then perform private.fechar_abono_inicial(nuevo,f); end if;
 return nuevo;
end $function$;

create or replace function public.registrar_abono_inicial_sin_soporte(p_contrato uuid, p_valor numeric, p_medio text, p_fecha date)
 returns uuid language plpgsql security definer set search_path to ''
as $function$
declare nuevo uuid; c public.contratos; f date;
begin
 nuevo:=public.registrar_abono_inicial_sin_soporte(p_contrato,p_valor,p_medio);
 select * into c from public.contratos where id=p_contrato;
 f:=private.fecha_abono_inicial(c.sede_id,p_fecha);
 if f<>private.caja_hoy() then perform private.fechar_abono_inicial(nuevo,f); end if;
 return nuevo;
end $function$;

revoke all on function public.registrar_pago_con_soporte(uuid,numeric,text,text,text,jsonb,date) from public, anon;
revoke all on function public.registrar_abono_inicial_sin_soporte(uuid,numeric,text,date) from public, anon;
grant execute on function public.registrar_pago_con_soporte(uuid,numeric,text,text,text,jsonb,date) to authenticated;
grant execute on function public.registrar_abono_inicial_sin_soporte(uuid,numeric,text,date) to authenticated;
revoke all on function private.fecha_abono_inicial(uuid,date) from public, anon;
revoke all on function private.fechar_abono_inicial(uuid,date) from public, anon;
