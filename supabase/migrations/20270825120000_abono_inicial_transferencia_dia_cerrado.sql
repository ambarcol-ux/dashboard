-- Abono inicial sin efectivo (transferencia, Nequi, datáfono…): toma la fecha del contrato aunque esa caja esté cerrada (orden del dueño 11/12/2026).
-- El efectivo sigue exigiendo que el día esté abierto. Aditivo: nueva versión con el medio.
create or replace function private.fecha_abono_inicial(p_sede uuid, p_fecha date, p_medio text)
 returns date language plpgsql stable security definer set search_path to ''
as $function$
declare hoy date:=private.caja_hoy();
begin
 if p_fecha is null or p_fecha>hoy then return hoy; end if;
 if p_fecha<hoy-31 and not private.es_finanzas() then return hoy; end if;
 if p_fecha<coalesce(private.caja_inicio(p_sede),p_fecha) then return hoy; end if;
 if coalesce(p_medio,'') ilike '%efectivo%' and private.caja_dia_cerrado(p_sede,p_fecha) then return hoy; end if;
 return p_fecha;
end $function$;
revoke all on function private.fecha_abono_inicial(uuid,date,text) from public, anon;

do $m$
declare fn text; f text;
begin
 foreach fn in array array['public.registrar_pago_con_soporte(uuid,numeric,text,text,text,jsonb,date)','public.registrar_abono_inicial_sin_soporte(uuid,numeric,text,date)'] loop
  f:=pg_get_functiondef(fn::regprocedure);
  if position('private.fecha_abono_inicial(c.sede_id,p_fecha)' in f)=0 then raise exception 'No se encontró la fecha en %',fn; end if;
  execute replace(f,'private.fecha_abono_inicial(c.sede_id,p_fecha)','private.fecha_abono_inicial(c.sede_id,p_fecha,p_medio)');
 end loop;
end $m$;
