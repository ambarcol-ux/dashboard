-- Proveedores por sede (owner's order, option B): whoever has «panel.proveedores» in Accesos por perfil (asesora líder, franquiciado…)
-- creates and edits the suppliers of their own stores: data, stores, rates and documents, without approval. Payments, the supplier portal
-- user and the Ámbar packages stay with administración. History: the existing triggers on these tables.
-- Reversible: drop the *_sede_* policies and the functions private.proveedores_gestor, private.proveedor_en_mis_sedes,
-- public/private.proveedores_mis_sedes; restore private.guardar_sedes_proveedor and private.proveedores_resumen from 20261015180000.

create or replace function private.proveedores_gestor() returns boolean language sql stable security definer set search_path='' as $$
 select public.es_admin() or private.tiene_permiso('panel.proveedores'); $$;

-- Supplier that works in one of the user's stores (or that the user just created and has no store yet).
create or replace function private.proveedor_en_mis_sedes(p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.es_admin() or (private.tiene_permiso('panel.proveedores') and (private.sedes_limitadas() is null
  or exists(select 1 from public.proveedor_sedes ps where ps.proveedor_id=p and ps.activa and ps.sede_id=any(private.sedes_limitadas()))
  or exists(select 1 from public.proveedores v where v.id=p and v.created_by=auth.uid()
   and not exists(select 1 from public.proveedor_sedes ps where ps.proveedor_id=p and ps.activa)))); $$;

-- Stores the user can assign (null = all).
create or replace function private.proveedores_mis_sedes() returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.es_admin() or private.sedes_limitadas() is null then null else to_jsonb(private.sedes_limitadas()) end; $$;
create or replace function public.proveedores_mis_sedes() returns jsonb language sql stable set search_path='' as $$ select private.proveedores_mis_sedes(); $$;
grant execute on function public.proveedores_mis_sedes() to authenticated;

create policy proveedores_sede_leer on public.proveedores for select to authenticated using (private.proveedor_en_mis_sedes(id));
-- The supplier just created (still without stores) is visible to whoever created it, so the insert can return it.
create policy proveedores_sede_leer_propios on public.proveedores for select to authenticated using (created_by=auth.uid() and private.proveedores_gestor());
create policy proveedores_sede_crear on public.proveedores for insert to authenticated with check (private.proveedores_gestor());
create policy proveedores_sede_editar on public.proveedores for update to authenticated using (private.proveedor_en_mis_sedes(id)) with check (private.proveedor_en_mis_sedes(id));
create policy proveedor_sedes_sede_leer on public.proveedor_sedes for select to authenticated using (private.proveedor_en_mis_sedes(proveedor_id));
create policy proveedor_tarifas_sede_leer on public.proveedor_tarifas for select to authenticated using (private.proveedor_en_mis_sedes(proveedor_id));
create policy proveedor_tarifas_sede_crear on public.proveedor_tarifas for insert to authenticated
 with check (private.proveedor_en_mis_sedes(proveedor_id) and (public.es_admin() or private.sedes_limitadas() is null or sede_id=any(private.sedes_limitadas())));
create policy proveedor_tarifas_sede_editar on public.proveedor_tarifas for update to authenticated
 using (private.proveedor_en_mis_sedes(proveedor_id) and (public.es_admin() or private.sedes_limitadas() is null or sede_id=any(private.sedes_limitadas())))
 with check (private.proveedor_en_mis_sedes(proveedor_id) and (public.es_admin() or private.sedes_limitadas() is null or sede_id=any(private.sedes_limitadas())));
create policy documentos_proveedor_sede_leer on public.documentos_proveedor for select to authenticated using (private.proveedor_en_mis_sedes(proveedor_id));
create policy documentos_proveedor_sede_crear on public.documentos_proveedor for insert to authenticated with check (private.proveedor_en_mis_sedes(proveedor_id));
create policy documentos_proveedor_sede_editar on public.documentos_proveedor for update to authenticated using (private.proveedor_en_mis_sedes(proveedor_id)) with check (private.proveedor_en_mis_sedes(proveedor_id));
create policy contrato_servicios_sede_leer on public.contrato_servicios for select to authenticated
 using (private.proveedor_en_mis_sedes(proveedor_id) and exists(select 1 from public.contratos c where c.id=contrato_id));
-- Supplier documents: files go to «documentos_proveedores/<proveedor_id>/…».
create policy proveedores_archivos_sede_subir on storage.objects for insert to authenticated
 with check (bucket_id='documentos_proveedores' and private.proveedor_en_mis_sedes(case when split_part(name,'/',1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then split_part(name,'/',1)::uuid end));
create policy proveedores_archivos_sede_leer on storage.objects for select to authenticated
 using (bucket_id='documentos_proveedores' and private.proveedores_gestor() and private.proveedor_en_mis_sedes(case when split_part(name,'/',1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then split_part(name,'/',1)::uuid end));

create or replace function private.guardar_sedes_proveedor(p_proveedor uuid, p_sedes uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare mias uuid[]:=case when public.es_admin() then null else private.sedes_limitadas() end;
begin
 if not private.proveedores_gestor() then raise exception 'No tienes permiso para gestionar proveedores.' using errcode='42501'; end if;
 if not exists(select 1 from public.proveedores where id=p_proveedor) or not private.proveedor_en_mis_sedes(p_proveedor) then raise exception 'Proveedor no encontrado.'; end if;
 if coalesce(cardinality(p_sedes),0)=0 then raise exception 'Elige al menos una sede.'; end if;
 if mias is not null and not (p_sedes <@ mias) then raise exception 'Solo puedes asignar proveedores a tus sedes.' using errcode='42501'; end if;
 perform 1 from public.proveedores where id=p_proveedor for update;
 -- A store user only turns on/off their own stores; the supplier's other stores stay as they are.
 update public.proveedor_sedes set activa=(sede_id=any(p_sedes)) where proveedor_id=p_proveedor and (mias is null or sede_id=any(mias));
 insert into public.proveedor_sedes(proveedor_id,sede_id) select p_proveedor,s from unnest(p_sedes) s on conflict (proveedor_id,sede_id) do update set activa=true;
end $$;

create or replace function private.proveedores_resumen(p_mes date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare desde date:=date_trunc('month',coalesce(p_mes,(now() at time zone 'America/Bogota')::date))::date; hoy date:=(now() at time zone 'America/Bogota')::date;
 adm boolean:=public.es_admin();
begin
 if not private.proveedores_gestor() then raise exception 'No tienes permiso para ver los proveedores.' using errcode='42501'; end if;
 return jsonb_build_object(
  'proveedores',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'codigo',v.codigo,'nombre',v.nombre,'tipo_servicio',v.tipo_servicio,'celular',v.celular,'correo',v.correo,'estado',v.estado,'tiene_usuario',v.usuario_id is not null,
    'sedes',coalesce((select jsonb_agg(ps.sede_id) from public.proveedor_sedes ps where ps.proveedor_id=v.id and ps.activa),'[]'::jsonb),
    'servicios_mes',(select count(*) from public.contrato_servicios s where s.proveedor_id=v.id and s.estado<>'Cancelado' and (s.fecha_servicio at time zone 'America/Bogota')::date>=desde and (s.fecha_servicio at time zone 'America/Bogota')::date<(desde+interval '1 month')::date)
     +(select count(*) from public.mantenimiento_bitacora m where m.proveedor_id=v.id and lower(coalesce(m.estado,''))<>'cancelado' and (coalesce(m.fecha_envio,m.created_at) at time zone 'America/Bogota')::date>=desde and (coalesce(m.fecha_envio,m.created_at) at time zone 'America/Bogota')::date<(desde+interval '1 month')::date),
    'por_pagar',case when adm then coalesce((select sum(s.valor_empresa) from public.contrato_servicios s where s.proveedor_id=v.id and s.estado_pago='Pendiente'),0)
     +coalesce((select sum(m.costo) from public.mantenimiento_bitacora m where m.proveedor_id=v.id and m.estado_pago='Pendiente'),0) else 0 end) order by v.nombre)
    from public.proveedores v where adm or private.proveedor_en_mis_sedes(v.id)),'[]'::jsonb),
  'alertas',jsonb_build_object(
   'documentos_por_vencer',coalesce((select jsonb_agg(jsonb_build_object('proveedor_id',d.proveedor_id,'proveedor',v.nombre,'titulo',d.titulo,'vence_el',d.vence_el) order by d.vence_el) from public.documentos_proveedor d join public.proveedores v on v.id=d.proveedor_id where d.activo and d.vence_el between hoy and hoy+30 and (adm or private.proveedor_en_mis_sedes(v.id))),'[]'::jsonb),
   'servicios_sin_cerrar',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'proveedor_id',s.proveedor_id,'proveedor',v.nombre,'servicio',s.servicio,'fecha_servicio',s.fecha_servicio,'estado',s.estado,'numero_contrato',c.numero_contrato) order by s.fecha_servicio) from public.contrato_servicios s join public.proveedores v on v.id=s.proveedor_id join public.contratos c on c.id=s.contrato_id where s.estado in ('Asignado','Confirmado') and s.fecha_servicio<now()
    and (adm or (private.proveedor_en_mis_sedes(v.id) and (private.sedes_limitadas() is null or c.sede_id=any(private.sedes_limitadas()))))),'[]'::jsonb),
   'pagos_atrasados',case when adm then coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'proveedor_id',s.proveedor_id,'proveedor',v.nombre,'servicio',s.servicio,'valor_empresa',s.valor_empresa,'realizado_at',s.realizado_at) order by s.realizado_at) from public.contrato_servicios s join public.proveedores v on v.id=s.proveedor_id where s.estado_pago='Pendiente' and s.realizado_at<now()-interval '15 days'),'[]'::jsonb) else '[]'::jsonb end));
end $$;

-- «Gestión de proveedores» can now be given by role in Accesos por perfil; on by default for asesora líder and franquiciado.
update public.permisos set solo_admin=false,descripcion='Crear y editar los proveedores de su sede (datos, tarifas y documentos); los pagos siguen en administración' where codigo='panel.proveedores';
update public.roles_permisos set activo=true where permiso='panel.proveedores' and rol_id in ('asesora_lider','franquiciado');
