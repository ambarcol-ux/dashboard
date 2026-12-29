-- Contrato congelado sin firma (orden del dueño, 29/12/2026): 24 horas después de guardado, un contrato en borrador sin firma
-- de la clienta no avanza: ni medidas, ni arreglos, ni depósito, ni lavandería, ni entrega. Abonos, correcciones, reenvío,
-- desistimiento y anulación siguen permitidos. Al firmar se descongela solo. Reutiliza private.bloqueo_sede_activo (desde 05/01/2027,
-- pausa por sede y administración exenta). 
-- Reversible: drop de los triggers y funciones.
create or replace function private.contrato_congelado(p_contrato uuid) returns text
language sql stable security definer set search_path='' as $$
 select 'Contrato '||c.numero_contrato||' congelado: la clienta no ha firmado. Reenvíale el enlace de firma desde el contrato o pide que firme en tu equipo; al firmar se descongela solo.'
 from public.contratos c
 where c.id=p_contrato and lower(coalesce(c.estado,''))='borrador' and c.fecha_firma_cliente is null
  and c.created_at<now()-interval '24 hours' and private.bloqueo_sede_activo(c.sede_id) $$;

create or replace function private.bloqueo_contrato_congelado() returns trigger
language plpgsql security definer set search_path='' as $$
declare m text;
begin
 if tg_table_name='movimientos_depositos' and (to_jsonb(new)->>'tipo') is distinct from 'ingreso' then return new; end if;
 if tg_table_name='contratos' then
  if not ((coalesce(new.entregado_prexv,false) and not coalesce(old.entregado_prexv,false)) or (coalesce(new.entregado_evento,false) and not coalesce(old.entregado_evento,false))) then return new; end if;
  m:=private.contrato_congelado(new.id);
 elsif to_jsonb(new)->>'contrato_id' is not null then m:=private.contrato_congelado((to_jsonb(new)->>'contrato_id')::uuid);
 end if;
 if m is not null then raise exception '%',m using errcode='P0001'; end if;
 return new;
end $$;

create trigger congelado_sin_firma before insert on public.contrato_medidas for each row execute function private.bloqueo_contrato_congelado();
create trigger congelado_sin_firma before insert on public.arreglos for each row execute function private.bloqueo_contrato_congelado();
create trigger congelado_sin_firma before insert on public.entregas_bitacora for each row execute function private.bloqueo_contrato_congelado();
create trigger congelado_sin_firma before insert on public.movimientos_depositos for each row execute function private.bloqueo_contrato_congelado();
create trigger congelado_sin_firma before insert on public.mantenimiento_vestidos for each row execute function private.bloqueo_contrato_congelado();
create trigger congelado_sin_firma before update of entregado_prexv,entregado_evento on public.contratos for each row execute function private.bloqueo_contrato_congelado();

