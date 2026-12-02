-- Compras de vestidos (owner's order, 02/12/2026): each purchase that adds dresses to the inventory — supplier (from Gestión de proveedores
-- or written), date, document (factura, contrato de compraventa, cuenta de cobro) with its support file, payment method, store and the dresses
-- with the cost of each. Saving it fills vestidos.costo_compra (Tablero CEO inventory value). Only administración and contabilidad see it.
-- History: private.config_historial(). Reversible: drop the functions below, the two tables and permiso panel.compras-vestidos.

create table if not exists public.compras_vestidos(
 id uuid primary key default gen_random_uuid(),
 sede_id uuid not null references public.sedes(id),
 proveedor_id uuid references public.proveedores(id),
 proveedor_nombre text not null check (length(btrim(proveedor_nombre))>=2),
 fecha date not null,
 documento_tipo text not null check (documento_tipo in ('Factura','Contrato de compraventa','Cuenta de cobro','Otro')),
 documento_numero text,
 soporte_path text,
 medio_pago text not null,
 total numeric(14,2) not null check (total>0),
 notas text,
 creado_por uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 anulada_at timestamptz, anulada_por uuid, motivo_anulacion text);
create table if not exists public.compras_vestidos_items(
 id uuid primary key default gen_random_uuid(),
 compra_id uuid not null references public.compras_vestidos(id),
 vestido_id uuid not null references public.vestidos(id),
 costo numeric(14,2) not null check (costo>=0),
 unique(compra_id,vestido_id));
alter table public.compras_vestidos enable row level security;
alter table public.compras_vestidos_items enable row level security;
create policy compras_vestidos_finanzas on public.compras_vestidos for select to authenticated using (public.es_admin() or private.es_finanzas());
create policy compras_vestidos_items_finanzas on public.compras_vestidos_items for select to authenticated using (public.es_admin() or private.es_finanzas());
create trigger compras_vestidos_historial after insert or update or delete on public.compras_vestidos for each row execute function private.config_historial();
create trigger compras_vestidos_items_historial after insert or update or delete on public.compras_vestidos_items for each row execute function private.config_historial();

insert into public.permisos(codigo,modulo,accion,descripcion,solo_admin,orden)
select 'panel.compras-vestidos','Finanzas','Ver Compras de vestidos','Compras de vestidos que entran al inventario, con su costo y soporte',false,48
where not exists(select 1 from public.permisos where codigo='panel.compras-vestidos');
insert into public.roles_permisos(rol_id,permiso,activo,todas_sedes)
select 'contabilidad','panel.compras-vestidos',true,true where not exists(select 1 from public.roles_permisos where rol_id='contabilidad' and permiso='panel.compras-vestidos');

create or replace function public.compra_vestidos_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare nuevo uuid; s uuid:=nullif(p->>'sede_id','')::uuid; prov uuid:=nullif(p->>'proveedor_id','')::uuid; nom text; f date:=(p->>'fecha')::date;
 it jsonb; total numeric:=0; n int:=0;
begin
 if not (public.es_admin() or private.es_finanzas()) then raise exception 'Solo administración o contabilidad registra compras de vestidos.' using errcode='42501'; end if;
 if s is null or not exists(select 1 from public.sedes where id=s) then raise exception 'Elige la sede a la que llegan los vestidos.'; end if;
 nom:=coalesce((select nombre from public.proveedores where id=prov),nullif(btrim(p->>'proveedor_nombre'),''));
 if nom is null then raise exception 'Escribe o elige a quién se le compró.'; end if;
 if f is null or f>(now() at time zone 'America/Bogota')::date then raise exception 'Revisa la fecha de la compra.'; end if;
 if jsonb_array_length(coalesce(p->'items','[]'::jsonb))=0 then raise exception 'Agrega al menos un vestido.'; end if;
 for it in select * from jsonb_array_elements(p->'items') loop
  if not exists(select 1 from public.vestidos v where v.id=(it->>'vestido_id')::uuid) then raise exception 'Hay un vestido que no existe en el inventario.'; end if;
  if (it->>'costo')::numeric is null or (it->>'costo')::numeric<0 then raise exception 'Revisa el costo de cada vestido.'; end if;
  if exists(select 1 from public.compras_vestidos_items i join public.compras_vestidos c on c.id=i.compra_id where i.vestido_id=(it->>'vestido_id')::uuid and c.anulada_at is null) then
   raise exception 'El vestido % ya está en otra compra registrada.',(select codigo from public.vestidos where id=(it->>'vestido_id')::uuid); end if;
  total:=total+(it->>'costo')::numeric; n:=n+1;
 end loop;
 if total<=0 then raise exception 'El total de la compra debe ser mayor que cero.'; end if;
 insert into public.compras_vestidos(sede_id,proveedor_id,proveedor_nombre,fecha,documento_tipo,documento_numero,soporte_path,medio_pago,total,notas)
 values(s,prov,nom,f,coalesce(nullif(p->>'documento_tipo',''),'Otro'),nullif(btrim(p->>'documento_numero'),''),nullif(p->>'soporte_path',''),coalesce(nullif(p->>'medio_pago',''),'Transferencia'),total,nullif(btrim(p->>'notas'),''))
 returning id into nuevo;
 insert into public.compras_vestidos_items(compra_id,vestido_id,costo) select nuevo,(x->>'vestido_id')::uuid,(x->>'costo')::numeric from jsonb_array_elements(p->'items') x;
 update public.vestidos v set costo_compra=(x->>'costo')::numeric from jsonb_array_elements(p->'items') x where v.id=(x->>'vestido_id')::uuid;
 return nuevo;
end $$;

create or replace function public.compra_vestidos_anular(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.es_admin() then raise exception 'Solo administración anula una compra.' using errcode='42501'; end if;
 if length(btrim(coalesce(p_motivo,'')))<5 then raise exception 'Escribe el motivo (mínimo 5 letras).'; end if;
 update public.compras_vestidos set anulada_at=now(),anulada_por=auth.uid(),motivo_anulacion=btrim(p_motivo) where id=p_id and anulada_at is null;
 if not found then raise exception 'La compra no existe o ya está anulada.'; end if;
 update public.vestidos v set costo_compra=null from public.compras_vestidos_items i where i.compra_id=p_id and v.id=i.vestido_id and v.costo_compra=i.costo;
end $$;

create or replace function public.compras_vestidos_listar(p_desde date, p_hasta date) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when public.es_admin() or private.es_finanzas() then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'sede',s.nombre,'sede_id',c.sede_id,'proveedor',c.proveedor_nombre,
  'fecha',c.fecha,'documento_tipo',c.documento_tipo,'documento_numero',c.documento_numero,'soporte_path',c.soporte_path,'medio_pago',c.medio_pago,'total',c.total,'notas',c.notas,
  'anulada',c.anulada_at is not null,'motivo_anulacion',c.motivo_anulacion,'registrado_por',(select coalesce(nombre,email) from public.profiles where id=c.creado_por),
  'vestidos',(select jsonb_agg(jsonb_build_object('codigo',v.codigo,'nombre',v.nombre,'costo',i.costo) order by v.codigo) from public.compras_vestidos_items i join public.vestidos v on v.id=i.vestido_id where i.compra_id=c.id))
  order by c.fecha desc,c.created_at desc) from public.compras_vestidos c join public.sedes s on s.id=c.sede_id where c.fecha between p_desde and p_hasta),'[]'::jsonb) end;
$$;

-- Dress card «Compra» tab: the purchase of one dress.
create or replace function public.compra_de_vestido(p_vestido uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when public.es_admin() or private.es_finanzas() then (select jsonb_build_object('id',c.id,'proveedor',c.proveedor_nombre,'fecha',c.fecha,'documento_tipo',c.documento_tipo,
  'documento_numero',c.documento_numero,'soporte_path',c.soporte_path,'medio_pago',c.medio_pago,'costo',i.costo,'sede',(select nombre from public.sedes where id=c.sede_id))
  from public.compras_vestidos_items i join public.compras_vestidos c on c.id=i.compra_id where i.vestido_id=p_vestido and c.anulada_at is null order by c.fecha desc limit 1) end;
$$;
grant execute on function public.compra_vestidos_registrar(jsonb), public.compra_vestidos_anular(uuid,text), public.compras_vestidos_listar(date,date), public.compra_de_vestido(uuid) to authenticated;
