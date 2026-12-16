-- Pagos fijos: relacionar una cuota pendiente con un gasto o egreso de caja ya registrado (sin crear otro egreso).
-- Reversión: drop function public.pagos_fijos_sugerir(uuid,uuid); drop function public.pagos_fijos_vincular(uuid,uuid,uuid);
--            alter table public.pagos_fijos_cuotas drop column gasto_id;
alter table public.pagos_fijos_cuotas add column if not exists gasto_id uuid references public.gastos(id);

-- Datos del gasto o del egreso de caja que el usuario puede relacionar (lo registró él, o tiene Pagos fijos de esa sede).
create or replace function private.pagos_fijos_origen(p_gasto uuid,p_mov uuid)
returns table(sede_id uuid,fecha date,valor numeric,categoria text,mov uuid,gasto uuid)
language sql stable security definer set search_path to '' as $f$
 select g.sede_id,g.fecha,g.valor,g.categoria,g.caja_movimiento_id,g.id from public.gastos g
  where p_gasto is not null and g.id=p_gasto and g.anulado_at is null and g.sede_id is not null
   and (g.registrado_por=auth.uid() or private.pagos_fijos_ver(g.sede_id))
 union all
 select m.sede_id,m.fecha,m.valor,m.categoria,m.id,(select g.id from public.gastos g where g.caja_movimiento_id=m.id limit 1) from public.caja_movimientos m
  where p_gasto is null and p_mov is not null and m.id=p_mov and m.anulado_at is null and m.tipo='egreso'
   and (m.usuario_id=auth.uid() or private.pagos_fijos_ver(m.sede_id));
$f$;

create or replace function public.pagos_fijos_sugerir(p_gasto uuid default null,p_mov uuid default null)
returns table(id uuid,concepto text,vence date,valor numeric)
language sql stable security definer set search_path to '' as $f$
 select q.id,c.nombre||coalesce(' · '||c.proveedor,''),q.vence,q.valor
 from private.pagos_fijos_origen(p_gasto,p_mov) o
 join public.pagos_fijos_cuotas q on q.sede_id=o.sede_id and q.estado='pendiente' and q.vence between o.fecha-25 and o.fecha+25
 join public.pagos_fijos_conceptos c on c.id=q.concepto_id
 where abs(q.valor-o.valor)<=greatest(q.valor*0.2,1000) and (lower(c.categoria)=lower(coalesce(o.categoria,'')) or abs(q.valor-o.valor)<=q.valor*0.02)
  and not exists(select 1 from public.pagos_fijos_cuotas x where x.estado='pagada' and (x.caja_movimiento_id=o.mov or x.gasto_id=o.gasto))
 order by abs(q.vence-o.fecha),abs(q.valor-o.valor) limit 3;
$f$;

create or replace function public.pagos_fijos_vincular(p_cuota uuid,p_gasto uuid default null,p_mov uuid default null)
returns void language plpgsql security definer set search_path to '' as $f$
declare o record; q public.pagos_fijos_cuotas;
begin
 select * into o from private.pagos_fijos_origen(p_gasto,p_mov) limit 1;
 if o.sede_id is null then raise exception 'No se encontró el gasto o no tienes acceso.' using errcode='42501'; end if;
 select * into q from public.pagos_fijos_cuotas where id=p_cuota for update;
 if q.id is null or q.sede_id<>o.sede_id then raise exception 'El pago fijo no es de la misma sede.'; end if;
 if q.estado<>'pendiente' then raise exception 'Esta cuota ya está pagada o anulada.'; end if;
 if exists(select 1 from public.pagos_fijos_cuotas x where x.estado='pagada' and (x.caja_movimiento_id=o.mov or x.gasto_id=o.gasto)) then raise exception 'Ese gasto ya está relacionado con otro pago fijo.'; end if;
 update public.pagos_fijos_cuotas set estado='pagada',pagada_fecha=o.fecha,valor_pagado=o.valor,caja_movimiento_id=o.mov,gasto_id=o.gasto,pagado_por=auth.uid(),
  nota=left(concat_ws(' · ',nullif(nota,''),'Relacionado con un gasto ya registrado'),300),updated_at=now() where id=p_cuota;
end $f$;

revoke all on function private.pagos_fijos_origen(uuid,uuid) from public;
revoke all on function public.pagos_fijos_sugerir(uuid,uuid),public.pagos_fijos_vincular(uuid,uuid,uuid) from public,anon;
grant execute on function public.pagos_fijos_sugerir(uuid,uuid),public.pagos_fijos_vincular(uuid,uuid,uuid) to authenticated;
