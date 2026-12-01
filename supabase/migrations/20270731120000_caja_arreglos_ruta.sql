-- Error prevention (owner's order, 01/12/2026): a tailoring, repair or laundry payment is no longer typed as a loose cash egress. It goes in
-- «Adaptaciones y confección» (dress, contract and supplier) and is paid in «Pagos a proveedores» (cash: the egress enters the register by
-- itself). The asesora líder can now pay the suppliers of her store. Administración is not blocked (same as the other route rules).
-- Reversible: restore private.caja_ruta_correcta from 20270717120000 and set roles_permisos(asesora_lider, panel.proveedores-pagos).activo=false.

update public.roles_permisos set activo=true where rol_id='asesora_lider' and permiso='panel.proveedores-pagos';
insert into public.roles_permisos(rol_id,permiso,activo,todas_sedes)
select 'asesora_lider','panel.proveedores-pagos',true,false where not exists(select 1 from public.roles_permisos where rol_id='asesora_lider' and permiso='panel.proveedores-pagos');

do $m$
declare f text:=pg_get_functiondef('private.caja_ruta_correcta()'::regprocedure); n text;
begin
 n:=replace(f,' if new.tipo=''egreso'' then
',' if new.tipo=''egreso'' then
  if d ~ ''(sastr|arregl|costur|modist|lavand|tintor)'' then
   raise exception ''Los pagos de sastrería, arreglos y lavandería no se escriben en la caja: regístralo en Adaptaciones y confección (vestido, contrato y proveedor) y págalo en Pagos a proveedores. Si es en efectivo, la salida entra sola a la caja.'' using errcode=''P0001''; end if;
');
 if n=f then raise exception 'caja_ruta_correcta: no se pudo ajustar'; end if;
 execute n;
end $m$;
