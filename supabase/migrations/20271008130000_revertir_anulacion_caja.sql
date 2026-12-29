-- Revertir la anulación de un movimiento de caja (orden del dueño 29/12/2026: la sede lo resuelve sola).
-- Mismos permisos que «Editar movimiento» (finanzas, o permiso caja.editar en su sede), día sin cerrar y motivo obligatorio.
-- Deshace exactamente lo que hizo private.anular_movimiento_caja: vuelve a sumar el abono al contrato y reactiva el pago del plan ahorro.
-- Reversible: drop function public.revertir_anulacion_caja(uuid,text); drop function private.revertir_anulacion_caja(uuid,text);
create or replace function private.revertir_anulacion_caja(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare u public.profiles; m public.caja_movimientos; reason text:=btrim(coalesce(p_motivo,''));
begin
 u:=private.caja_perfil();
 select * into m from public.caja_movimientos where id=p_id for update;
 if not found or u.id is null or not (private.es_finanzas() or (private.tiene_permiso('caja.editar') and private.caja_operar(m.sede_id))) or not private.caja_ver(m.sede_id) then
  raise exception 'No tienes permiso para revertir anulaciones de caja de esta sede.' using errcode='42501';
 end if;
 if m.anulado_at is null then raise exception 'El movimiento no está anulado.'; end if;
 if private.caja_dia_cerrado(m.sede_id,m.fecha) then raise exception 'La caja de ese día ya está cerrada; primero reábrela.'; end if;
 if length(reason) not between 5 and 500 then raise exception 'Escribe por qué se revierte la anulación (mínimo 5 caracteres).'; end if;
 if m.origen='pago' and exists(select 1 from public.pagos p where p.id=m.origen_id and p.anulado_at is not null) then
  raise exception 'El pago del contrato también está anulado: no se puede devolver solo a la caja. Regístralo de nuevo como abono en el contrato.';
 end if;
 update public.caja_movimientos set anulado_at=null, anulado_por=null, motivo_anulacion=null,
  descripcion=btrim(coalesce(descripcion,'')||' · Anulación revertida '||to_char(private.caja_hoy(),'DD/MM/YYYY')||' por '||coalesce(u.nombre,'')||': '||reason)
 where id=p_id;
 if m.origen='pago' then
  update public.contratos k set anticipo=coalesce(k.anticipo,0)+m.valor from public.pagos p where p.id=m.origen_id and k.id=p.contrato_id;
 end if;
 if m.origen='plan_ahorro' then
  update public.planes_ahorro_pagos set anulado_at=null, anulado_por=null, motivo_anulacion=null where id=m.origen_id;
 end if;
end $$;
create or replace function public.revertir_anulacion_caja(p_id uuid, p_motivo text) returns void
language sql set search_path='' as $$ select private.revertir_anulacion_caja(p_id,p_motivo); $$;
revoke all on function private.revertir_anulacion_caja(uuid,text) from public, anon;
revoke all on function public.revertir_anulacion_caja(uuid,text) from public, anon;
grant execute on function private.revertir_anulacion_caja(uuid,text) to authenticated;
grant execute on function public.revertir_anulacion_caja(uuid,text) to authenticated;
