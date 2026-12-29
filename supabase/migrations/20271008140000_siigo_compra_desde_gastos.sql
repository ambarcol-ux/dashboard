-- Gastos › Enviar a Siigo (contadora 29/12/2026): el egreso de caja que crea un gasto (origen 'gasto') ahora sí se registra como compra o
-- documento soporte con siigo_registrar_compra. Antes se rechazaba («se envía desde Gastos») y Gastos mandaba a Caja: no había ruta.
-- Sigue el control de duplicado con el envío viejo de Gastos (siigo_documentos origen 'gasto'). Reversible: volver a «if m.origen is not null».
do $m$ declare d text;
begin
 d:=pg_get_functiondef('public.siigo_registrar_compra(uuid,jsonb)'::regprocedure);
 if position('if m.origen is not null then' in d)=0 then raise exception 'siigo_registrar_compra cambió: revisar antes de aplicar'; end if;
 d:=replace(d,'if m.origen is not null then','if m.origen is not null and m.origen<>''gasto'' then');
 execute d;
end $m$;

-- El egreso de caja de cada gasto, para abrir «Registrar en Siigo» desde Gastos (la contadora no lee caja_movimientos directo por RLS).
create or replace function public.gastos_movimientos_caja(p_ids uuid[]) returns table(id uuid, origen_id uuid, sede_id uuid, valor numeric, descripcion text, categoria text)
language sql stable security definer set search_path='' as $$
 select distinct on (m.origen_id) m.id, m.origen_id, m.sede_id, m.valor, m.descripcion, m.categoria
 from public.caja_movimientos m
 where m.origen='gasto' and m.tipo='egreso' and m.anulado_at is null and m.origen_id=any(p_ids)
  and (private.es_finanzas() or private.caja_ver(m.sede_id))
 order by m.origen_id, m.created_at;
$$;
revoke all on function public.gastos_movimientos_caja(uuid[]) from public, anon;
grant execute on function public.gastos_movimientos_caja(uuid[]) to authenticated;
