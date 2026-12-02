-- Adaptaciones y confección: who did the work (owner's order, 02/12/2026). Laundry and tailoring are done in three ways: by the store's
-- advisor (no cost, part of her salary), by a person paid per day in the store, or by an outside supplier paid per job.
-- · public.arreglo_hecho_en_tienda: closes a card as done by the advisor or by the per-day person (cost $0 per dress, day recorded).
-- · public.registrar_jornada: the per-day person's day becomes a «Jornada» pending payment (no dress), paid in Pagos a proveedores like
--   any job (cash creates its own cash-register exit). Pilot: stores with siigo_param «arreglos_por_dia» (Pereira first).
-- · No duplicate automatic laundry card for the same dress and contract; cards say where they come from; cards closed automatically
--   with no one and no cost leave «Listos». Pilot stores: a contract adjustment for a one-dress contract creates its card by itself.
-- Reversible: drop the two functions, the two triggers and their functions; restore servicios_por_pagar, registrar_pago_proveedor,
-- pago_proveedor_en_mis_sedes and arreglos_tablero from their previous definitions; drop the added columns; remove «arreglos_por_dia».

alter table public.mantenimiento_bitacora add column if not exists hecho_por text check (hecho_por in ('asesora','dia','externo')),
 add column if not exists hecho_por_usuario uuid references public.profiles(id), add column if not exists dia_trabajo date,
 add column if not exists sede_id uuid references public.sedes(id), add column if not exists origen text;

create or replace function private.mantenimiento_origen() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.origen is null then new.origen:=case when new.arreglo_id is not null then 'contrato' when new.contrato_id is not null and new.proveedor_id is null and new.trabajo is null then 'devolucion' else 'manual' end; end if;
 -- Receiving the same returned dress twice does not create a second open laundry card.
 if new.origen='devolucion' and new.vestido_id is not null and exists(select 1 from public.mantenimiento_bitacora m where m.vestido_id=new.vestido_id
   and m.contrato_id=new.contrato_id and m.arreglo_id is null and lower(coalesce(m.estado,'')) not in ('finalizado','completado','cancelado')) then return null; end if;
 return new;
end $$;
create trigger mantenimiento_origen before insert on public.mantenimiento_bitacora for each row execute function private.mantenimiento_origen();

create or replace function public.arreglo_hecho_en_tienda(p_id uuid, p_modo text, p_proveedor uuid, p_fecha date, p_nota text) returns void
language plpgsql security definer set search_path='' as $$
declare m public.mantenimiento_bitacora; f date:=coalesce(p_fecha,(now() at time zone 'America/Bogota')::date);
begin
 select * into m from public.mantenimiento_bitacora where id=p_id for update;
 if m.id is null or m.vestido_id is null or not private.arreglo_ver(m.vestido_id) then raise exception 'Arreglo no encontrado.' using errcode='42501'; end if;
 if lower(coalesce(m.estado,'')) in ('finalizado','completado','cancelado') then raise exception 'Este arreglo ya está cerrado.'; end if;
 if p_modo not in ('asesora','dia') then raise exception 'Elige quién lo hizo.'; end if;
 if p_modo='dia' and not exists(select 1 from public.proveedores v where v.id=p_proveedor and lower(coalesce(v.estado,'activo'))='activo') then raise exception 'Elige la persona que trabajó por día.'; end if;
 if f>(now() at time zone 'America/Bogota')::date then raise exception 'La fecha no puede ser futura.'; end if;
 update public.mantenimiento_bitacora set hecho_por=p_modo,hecho_por_usuario=case when p_modo='asesora' then auth.uid() end,
  proveedor_id=case when p_modo='dia' then p_proveedor end,dia_trabajo=f,costo=0,estado_pago=null,estado='finalizado',completado=true,
  fecha_envio=coalesce(fecha_envio,now()),fecha_regreso=now(),trabajo=coalesce(trabajo,left(nullif(btrim(coalesce(p_nota,'')),''),300))
 where id=p_id;
 perform private.refrescar_prenda_operaciones(m.vestido_id);
end $$;
grant execute on function public.arreglo_hecho_en_tienda(uuid,text,uuid,date,text) to authenticated;

create or replace function public.registrar_jornada(p_proveedor uuid, p_sede uuid, p_fecha date, p_valor numeric, p_nota text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v public.proveedores; nuevo uuid; codigos text;
begin
 if not (public.es_admin() or (private.prov_es_personal() and p_sede=any(coalesce(private.sedes_usuario(auth.uid()),'{}')))) then raise exception 'Solo registras jornadas de tu sede.' using errcode='42501'; end if;
 if not public.es_admin() and coalesce(private.siigo_param(p_sede)->>'arreglos_por_dia','')<>'true' then raise exception 'El pago por día está en prueba solo en la sede piloto.'; end if;
 select * into v from public.proveedores where id=p_proveedor and lower(coalesce(estado,'activo'))='activo';
 if v.id is null then raise exception 'Elige la persona que trabajó.'; end if;
 if p_fecha is null or p_fecha>(now() at time zone 'America/Bogota')::date then raise exception 'Revisa la fecha de la jornada.'; end if;
 if p_valor is null or p_valor<=0 or p_valor<>round(p_valor) then raise exception 'Escribe el valor del día.'; end if;
 if exists(select 1 from public.mantenimiento_bitacora m where m.tipo='JORNADA' and m.proveedor_id=p_proveedor and m.sede_id=p_sede and m.dia_trabajo=p_fecha) then
  raise exception 'Ya está registrada la jornada de % del %.',v.nombre,to_char(p_fecha,'DD/MM/YYYY'); end if;
 select string_agg(d.codigo,', ' order by d.codigo) into codigos from public.mantenimiento_bitacora m join public.vestidos d on d.id=m.vestido_id
  where m.proveedor_id=p_proveedor and m.hecho_por='dia' and m.dia_trabajo=p_fecha and d.sede_actual_id=p_sede;
 insert into public.mantenimiento_bitacora(vestido_id,sede_id,tipo,estado,completado,proveedor_id,costo,estado_pago,hecho_por,dia_trabajo,origen,trabajo,
  registrado_por,usuario_id,fecha_entrada,fecha_envio,fecha_regreso)
 values(null,p_sede,'JORNADA','finalizado',true,p_proveedor,p_valor,'Pendiente','dia',p_fecha,'jornada',
  left('Jornada del '||to_char(p_fecha,'DD/MM/YYYY')||coalesce(' · vestidos '||codigos,'')||coalesce(' · '||nullif(btrim(coalesce(p_nota,'')),''),''),300),
  auth.uid(),auth.uid(),p_fecha,p_fecha,p_fecha)
 returning id into nuevo;
 return nuevo;
end $$;
grant execute on function public.registrar_jornada(uuid,uuid,date,numeric,text) to authenticated;

-- Pilot stores: an adjustment written in a one-dress contract creates its card in «Por enviar» right away.
create or replace function private.arreglo_contrato_tarjeta() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.contratos; vid uuid; n int;
begin
 select * into c from public.contratos where id=new.contrato_id;
 if c.id is null or coalesce(private.siigo_param(c.sede_id)->>'arreglos_por_dia','')<>'true' then return new; end if;
 select count(*),min(i.vestido_id::text)::uuid into n,vid from public.contrato_items_vestidos i where i.contrato_id=c.id;
 if n<>1 then return new; end if;
 insert into public.mantenimiento_bitacora(vestido_id,contrato_id,tipo,estado,completado,trabajo,arreglo_id,origen,fecha_entrada)
 values(vid,c.id,'SASTRERÍA','en proceso',false,left(trim(coalesce(new.tipo_arreglo,'Ajuste')||coalesce(' '||nullif(new.centimetros,'')||' cm','')),300),new.id,'contrato',now());
 return new;
end $$;
create trigger arreglo_contrato_tarjeta after insert on public.arreglos for each row execute function private.arreglo_contrato_tarjeta();

do $m$
declare f text; n text;
begin
 -- Payments: a «Jornada» has no dress; its store is its own sede_id.
 f:=pg_get_functiondef('private.servicios_por_pagar(uuid,uuid)'::regprocedure);
 n:=replace(f,'join public.vestidos d on d.id=m.vestido_id','left join public.vestidos d on d.id=m.vestido_id');
 n:=replace(n,'case when m.tipo=''LAVANDERÍA'' then ''Lavandería'' else ''Arreglo'' end||'' · vestido ''||d.codigo','case when m.tipo=''JORNADA'' then ''Jornada por día · ''||to_char(m.dia_trabajo,''DD/MM/YYYY'') else case when m.tipo=''LAVANDERÍA'' then ''Lavandería'' else ''Arreglo'' end||'' · vestido ''||d.codigo end');
 n:=replace(n,'coalesce(c.numero_contrato,''Vestido ''||d.codigo)','coalesce(c.numero_contrato,''Vestido ''||d.codigo,''Jornada'')');
 n:=replace(n,'d.sede_actual_id','coalesce(d.sede_actual_id,m.sede_id)');
 if n=f or position('Jornada por día' in n)=0 then raise exception 'servicios_por_pagar: no se pudo ajustar'; end if;
 execute n;
 f:=pg_get_functiondef('private.registrar_pago_proveedor(jsonb)'::regprocedure);
 n:=replace(f,'or exists(select 1 from public.mantenimiento_bitacora m join public.vestidos v on v.id=m.vestido_id where m.id=any(coalesce(arr,''{}'')) and not coalesce(v.sede_actual_id=any(private.sedes_limitadas()),false))',
  'or exists(select 1 from public.mantenimiento_bitacora m left join public.vestidos v on v.id=m.vestido_id where m.id=any(coalesce(arr,''{}'')) and not coalesce(coalesce(v.sede_actual_id,m.sede_id)=any(private.sedes_limitadas()),false))');
 n:=replace(n,'union select v.sede_actual_id from public.mantenimiento_bitacora m join public.vestidos v on v.id=m.vestido_id','union select coalesce(v.sede_actual_id,m.sede_id) from public.mantenimiento_bitacora m left join public.vestidos v on v.id=m.vestido_id');
 if n=f or position('coalesce(v.sede_actual_id,m.sede_id)=any' in n)=0 or position('union select coalesce(v.sede_actual_id,m.sede_id)' in n)=0 then raise exception 'registrar_pago_proveedor: no se pudo ajustar'; end if;
 execute n;
 f:=pg_get_functiondef('private.pago_proveedor_en_mis_sedes(uuid)'::regprocedure);
 n:=replace(f,'join public.mantenimiento_bitacora m on m.id=a.mantenimiento_id join public.vestidos v on v.id=m.vestido_id
   where a.pago_id=p and v.sede_actual_id=any','join public.mantenimiento_bitacora m on m.id=a.mantenimiento_id left join public.vestidos v on v.id=m.vestido_id
   where a.pago_id=p and coalesce(v.sede_actual_id,m.sede_id)=any');
 if n=f then raise exception 'pago_proveedor_en_mis_sedes: no se pudo ajustar'; end if;
 execute n;
 -- Board: who did it and where the card comes from; automatic cards closed with no one, no cost and no photo leave «Listos».
 f:=pg_get_functiondef('public.arreglos_tablero(uuid)'::regprocedure);
 n:=replace(f,'''contrato'',c.numero_contrato,''cobro_arreglo'',m.cobro_arreglo,','''contrato'',c.numero_contrato,''cobro_arreglo'',m.cobro_arreglo,''hecho_por'',m.hecho_por,''origen'',m.origen,''dia_trabajo'',m.dia_trabajo,');
 n:=replace(n,'or (lower(coalesce(m.estado,''''))<>''cancelado'' and coalesce(m.fecha_regreso,m.created_at)>now()-interval ''30 days''))),''[]''::jsonb),',
  'or (lower(coalesce(m.estado,''''))<>''cancelado'' and coalesce(m.fecha_regreso,m.created_at)>now()-interval ''30 days''
      and (m.proveedor_id is not null or m.hecho_por is not null or coalesce(m.costo,0)>0 or cardinality(m.fotos_despues)>0)))),''[]''::jsonb),
  ''jornada_sedes'',coalesce((select jsonb_agg(k.sede_id) from private.credenciales_siigo k where k.parametros->>''arreglos_por_dia''=''true''),''[]''::jsonb),');
 if n=f or position('''hecho_por'',m.hecho_por' in n)=0 or position('jornada_sedes' in n)=0 then raise exception 'arreglos_tablero: no se pudo ajustar'; end if;
 execute n;
end $m$;

-- Pilot: Pereira.
update private.credenciales_siigo set parametros=parametros||'{"arreglos_por_dia":true}'::jsonb where sede_id='c5162e37-6ffa-4cf5-8f25-6104e7f10725';
