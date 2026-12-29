-- Siigo desde Gastos (contadora 29/12/2026): la ficha del proveedor llena sola el NIT y el tipo de documento, y el NIT escrito en Siigo
-- se guarda en la ficha si estaba vacía. Mismos permisos que gastos_proveedores. Reversible: drop function.
create or replace function public.gastos_proveedor_datos(p_nombre text) returns table(documento text, factura_electronica boolean)
language sql stable security definer set search_path='' as $$
 select p.documento::text, coalesce(p.factura_electronica,false) from public.proveedores p
 where (private.es_finanzas() or private.tiene_permiso('panel.gastos') or private.caja_operar((select pr.sede_id from public.profiles pr where pr.id=auth.uid())))
  and lower(btrim(p.nombre))=lower(btrim(p_nombre)) and lower(coalesce(p.estado,'activo'))='activo'
 order by (nullif(btrim(coalesce(p.documento,'')),'') is null), p.created_at limit 1;
$$;
create or replace function public.proveedor_completar_documento(p_nombre text, p_documento text) returns boolean
language plpgsql security definer set search_path='' as $$
declare n int;
begin
 if not (private.es_finanzas() or private.tiene_permiso('panel.gastos') or private.caja_operar((select pr.sede_id from public.profiles pr where pr.id=auth.uid()))) then return false; end if;
 if length(regexp_replace(coalesce(p_documento,''),'\D','','g'))<5 then return false; end if;
 -- Solo si hay un único proveedor activo con ese nombre y no tiene documento: nunca se sobrescribe uno existente.
 select count(*) into n from public.proveedores where lower(btrim(nombre))=lower(btrim(p_nombre)) and lower(coalesce(estado,'activo'))='activo';
 if n<>1 then return false; end if;
 update public.proveedores set documento=btrim(p_documento), updated_at=now()
 where lower(btrim(nombre))=lower(btrim(p_nombre)) and lower(coalesce(estado,'activo'))='activo' and nullif(btrim(coalesce(documento,'')),'') is null;
 return found;
end $$;
revoke all on function public.gastos_proveedor_datos(text) from public, anon;
revoke all on function public.proveedor_completar_documento(text,text) from public, anon;
grant execute on function public.gastos_proveedor_datos(text) to authenticated;
grant execute on function public.proveedor_completar_documento(text,text) to authenticated;
