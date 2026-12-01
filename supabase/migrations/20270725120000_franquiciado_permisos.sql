-- Franquiciado with every permission for his store (owner's order, 01/12/2026): payments to the suppliers of his store, his store's sales
-- goals, and every permission that is not exclusive of administración (users, roles, Siigo setup, configuration and clauses stay admin).
-- Everything stays limited to his stores (private.sedes_limitadas). Reversible: drop private.proveedores_pagador,
-- private.pago_proveedor_en_mis_sedes and the *_sede_* policies below, restore the three functions from their previous migrations,
-- set panel.proveedores-pagos back to solo_admin and turn off the franquiciado rows added here (config_historial keeps them).

update public.permisos set solo_admin=false,descripcion='Pagar a los proveedores de su sede los servicios realizados; anular pagos sigue en administración' where codigo='panel.proveedores-pagos';
insert into public.permisos(codigo,modulo,accion,descripcion,solo_admin,orden)
select 'metas.editar','Ventas y CRM','Editar las metas de su sede','Meta mensual y días operativos de su sede',false,61
where not exists(select 1 from public.permisos where codigo='metas.editar');

update public.roles_permisos rp set activo=true from public.permisos x where x.codigo=rp.permiso and not x.solo_admin and rp.rol_id='franquiciado' and not rp.activo;
insert into public.roles_permisos(rol_id,permiso,activo,todas_sedes)
select 'franquiciado',x.codigo,true,false from public.permisos x where not x.solo_admin and not exists(select 1 from public.roles_permisos rp where rp.rol_id='franquiciado' and rp.permiso=x.codigo);

create or replace function private.proveedores_pagador() returns boolean language sql stable security definer set search_path='' as $$
 select public.es_admin() or private.tiene_permiso('panel.proveedores-pagos'); $$;
create or replace function private.pago_proveedor_en_mis_sedes(p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.es_admin() or private.sedes_limitadas() is null
  or exists(select 1 from public.pago_proveedor_detalle d join public.contrato_servicios s on s.id=d.contrato_servicio_id join public.contratos c on c.id=s.contrato_id
   where d.pago_id=p and c.sede_id=any(private.sedes_limitadas()))
  or exists(select 1 from public.pago_proveedor_arreglos a join public.mantenimiento_bitacora m on m.id=a.mantenimiento_id join public.vestidos v on v.id=m.vestido_id
   where a.pago_id=p and v.sede_actual_id=any(private.sedes_limitadas())); $$;

create policy pagos_proveedor_sede_leer on public.pagos_proveedor for select to authenticated using (private.proveedores_pagador() and private.pago_proveedor_en_mis_sedes(id));
create policy proveedores_comprobantes_sede_subir on storage.objects for insert to authenticated
 with check (bucket_id='comprobantes_proveedores' and private.proveedores_pagador() and private.proveedor_en_mis_sedes(case when split_part(name,'/',1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then split_part(name,'/',1)::uuid end));
create policy proveedores_comprobantes_sede_leer on storage.objects for select to authenticated
 using (bucket_id='comprobantes_proveedores' and private.proveedores_pagador() and exists(select 1 from public.pagos_proveedor p where p.comprobante_path=name and private.pago_proveedor_en_mis_sedes(p.id)));

do $m$
declare f text; n text;
begin
 -- Pending services and payments: a store user sees only its stores.
 f:=pg_get_functiondef('private.servicios_por_pagar(uuid,uuid)'::regprocedure);
 n:=replace(f,'if not public.es_admin() then raise exception ''Solo administración registra pagos a proveedores.''','if not private.proveedores_pagador() then raise exception ''No tienes permiso para pagar proveedores.''');
 n:=replace(n,'(p_sede is null or c.sede_id=p_sede)','(p_sede is null or c.sede_id=p_sede) and (public.es_admin() or private.sedes_limitadas() is null or c.sede_id=any(private.sedes_limitadas()))');
 n:=replace(n,'(p_sede is null or d.sede_actual_id=p_sede)','(p_sede is null or d.sede_actual_id=p_sede) and (public.es_admin() or private.sedes_limitadas() is null or d.sede_actual_id=any(private.sedes_limitadas()))');
 n:=replace(n,'from public.pagos_proveedor where (p_proveedor is null or proveedor_id=p_proveedor)','from public.pagos_proveedor where (p_proveedor is null or proveedor_id=p_proveedor) and private.pago_proveedor_en_mis_sedes(id)');
 if n=f or position('proveedores_pagador' in n)=0 or position('pago_proveedor_en_mis_sedes' in n)=0 or position('d.sede_actual_id=any' in n)=0 then raise exception 'servicios_por_pagar: no se pudo ajustar'; end if;
 execute n;
 -- Payment: a store user pays only services and repairs of its stores.
 f:=pg_get_functiondef('private.registrar_pago_proveedor(jsonb)'::regprocedure);
 n:=replace(f,'if not public.es_admin() then raise exception ''Solo administración registra pagos a proveedores.''','if not private.proveedores_pagador() then raise exception ''No tienes permiso para pagar proveedores.''');
 n:=replace(n,' if total+total2<=0 then',' if not public.es_admin() and private.sedes_limitadas() is not null and (
  exists(select 1 from public.contrato_servicios s join public.contratos c on c.id=s.contrato_id where s.id=any(coalesce(ids,''{}'')) and not c.sede_id=any(private.sedes_limitadas()))
  or exists(select 1 from public.mantenimiento_bitacora m join public.vestidos v on v.id=m.vestido_id where m.id=any(coalesce(arr,''{}'')) and not coalesce(v.sede_actual_id=any(private.sedes_limitadas()),false))) then
  raise exception ''Solo puedes pagar servicios y arreglos de tu sede.'' using errcode=''42501''; end if;
 if total+total2<=0 then');
 if n=f or position('proveedores_pagador' in n)=0 or position('Solo puedes pagar servicios' in n)=0 then raise exception 'registrar_pago_proveedor: no se pudo ajustar'; end if;
 execute n;
 -- Sales goals: a store user with «metas.editar» saves only its stores.
 f:=pg_get_functiondef('private.guardar_metas_sede(integer,integer,jsonb)'::regprocedure);
 n:=replace(f,'if not public.es_admin() then raise exception ''Solo el Administrador puede cambiar metas.''','if not (public.es_admin() or private.tiene_permiso(''metas.editar'')) then raise exception ''No tienes permiso para cambiar metas.''');
 n:=replace(n,'if s.id is null then raise exception ''Sede no encontrada.''; end if;','if s.id is null then raise exception ''Sede no encontrada.''; end if;
  if not public.es_admin() and private.sedes_limitadas() is not null and not s.id=any(private.sedes_limitadas()) then raise exception ''Solo puedes cambiar la meta de tu sede.'' using errcode=''42501''; end if;');
 if n=f or position('metas.editar' in n)=0 or position('Solo puedes cambiar la meta' in n)=0 then raise exception 'guardar_metas_sede: no se pudo ajustar'; end if;
 execute n;
end $m$;
