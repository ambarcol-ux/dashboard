-- Cuentas de cobro automáticas y bolsillo de proveedores (orden del dueño, 29/12/2026).
-- 1. Al facturar un concepto que necesita proveedor (conceptos_contrato.servicios_proveedor), el contrato queda con el servicio
--    «Por asignar» y aparta en el bolsillo la tarifa más alta de ese servicio en la sede. Al asignar el proveedor (cuando ya
--    confirmó disponibilidad) el mismo servicio toma su tarifa real. La diferencia con lo facturado es la comisión de Ámbar.
-- 2. Corte el viernes a las 12:00 m: cada proveedor con corte semanal recibe una cuenta de cobro por sede con lo realizado antes
--    del corte. La contadora (sedes propias) o el franquiciado (sede franquicia) la revisa y la envía; el proveedor la firma y se
--    paga el sábado con el pago a proveedores de siempre (private.registrar_pago_proveedor).
-- Reversible: drop de cuentas_cobro, de las funciones y triggers nuevos y de las columnas agregadas; contrato_servicios vuelve a
-- su check y not null cuando no queden servicios «Por asignar». Nada existente se borra.

-- ── Columnas nuevas ─────────────────────────────────────────────────────────────────────────────
alter table public.proveedores
 add column if not exists corte text not null default 'semanal' check (corte in ('semanal','mismo_dia')),
 add column if not exists factura_electronica boolean not null default false,
 add column if not exists declarante boolean;
alter table public.sedes
 add column if not exists razon_social text check (length(razon_social)<=150),
 add column if not exists nit text check (length(nit)<=30),
 add column if not exists agente_retenedor boolean not null default false,
 add column if not exists correo_cuentas_cobro text check (correo_cuentas_cobro ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
update public.sedes set correo_cuentas_cobro=case when contabilidad_franquiciado then 'ambarcouturepereira@gmail.com' else 'contabilidadambarc@gmail.com' end
 where correo_cuentas_cobro is null;
alter table public.conceptos_contrato add column if not exists servicios_proveedor text[] not null default '{}';
update public.conceptos_contrato set servicios_proveedor=array['Maquillaje y peinado'] where nombre in ('Maquillaje y peinado quinceañera','Maquillaje y peinado social') and servicios_proveedor='{}';
update public.conceptos_contrato set servicios_proveedor=array['Fotografía'] where nombre='Sesión de fotos' and servicios_proveedor='{}';
update public.conceptos_contrato set servicios_proveedor=array['Locación'] where nombre='Caballo para sesión de fotos' and servicios_proveedor='{}';

alter table public.contrato_servicios alter column tarifa_id drop not null, alter column proveedor_id drop not null,
 alter column fecha_servicio drop not null, alter column asignado_por drop not null;
alter table public.contrato_servicios drop constraint if exists contrato_servicios_estado_check;
alter table public.contrato_servicios add constraint contrato_servicios_estado_check check (estado in ('Por asignar','Asignado','Confirmado','Realizado','Cancelado'));
alter table public.contrato_servicios add constraint contrato_servicios_asignado_completo check
 (estado in ('Por asignar','Cancelado') or (proveedor_id is not null and tarifa_id is not null and fecha_servicio is not null));
alter table public.contrato_servicios add column if not exists sin_tarifa boolean not null default false;

insert into public.config_parametros(clave,modulo,etiqueta,tipo,valor,minimo,maximo,orden,ayuda) values
 ('proveedores_uvt','proveedores','Cuentas de cobro · valor de la UVT del año (COP)','entero','52374'::jsonb,1,10000000,1,'Se actualiza cada enero. Solo se usa en las sedes marcadas como agente retenedor.'),
 ('proveedores_retencion_base_uvt','proveedores','Cuentas de cobro · base mínima de retención por servicios (UVT)','entero','4'::jsonb,0,1000,2,'Por debajo de esta base no se practica retención en la fuente.'),
 ('proveedores_retencion_declarante','proveedores','Cuentas de cobro · retención a declarantes de renta (%)','entero','4'::jsonb,0,30,3,'Servicios en general a personas que declaran renta.'),
 ('proveedores_retencion_no_declarante','proveedores','Cuentas de cobro · retención a no declarantes (%)','entero','6'::jsonb,0,30,4,'Servicios en general a personas que no declaran renta.')
on conflict (clave) do nothing;

create table if not exists public.cuentas_cobro (
 id uuid primary key default gen_random_uuid(),
 proveedor_id uuid not null references public.proveedores(id),
 sede_id uuid not null references public.sedes(id),
 consecutivo integer not null,
 corte date not null,
 bruto numeric(14,2) not null check (bruto>0),
 retencion numeric(14,2) not null default 0 check (retencion>=0),
 neto numeric(14,2) not null check (neto>=0),
 estado text not null default 'Por validar' check (estado in ('Por validar','Enviada','Firmada','Objetada','Pagada','Anulada')),
 token uuid not null default gen_random_uuid() unique,
 detalle jsonb not null default '[]',
 validada_por uuid references public.profiles(id),
 validada_at timestamptz,
 enviada_at timestamptz,
 envio_error text,
 recordatorio_at timestamptz,
 firmada_at timestamptz,
 firma_nombre text check (length(firma_nombre)<=150),
 firma_documento text check (length(firma_documento)<=30),
 firma_base64 text,
 firma_ip text,
 declarante boolean,
 no_obligado boolean,
 pila_path text,
 pdf_path text,
 objecion text check (length(objecion)<=1000),
 objetada_at timestamptz,
 pago_id uuid references public.pagos_proveedor(id),
 pagada_at timestamptz,
 anulada_at timestamptz,
 anulada_por uuid references public.profiles(id),
 motivo_anulacion text,
 created_at timestamptz not null default now(),
 unique (proveedor_id,consecutivo)
);
create index if not exists cuentas_cobro_estado on public.cuentas_cobro(estado,sede_id);
alter table public.cuentas_cobro enable row level security;
revoke all on public.cuentas_cobro from public,anon,authenticated;
create trigger cuentas_cobro_historial after insert or update or delete on public.cuentas_cobro for each row execute function private.config_historial();

alter table public.contrato_servicios add column if not exists cuenta_cobro_id uuid references public.cuentas_cobro(id);
alter table public.mantenimiento_bitacora add column if not exists cuenta_cobro_id uuid references public.cuentas_cobro(id);

-- ── Quién revisa, envía y paga: la contadora las sedes propias; el franquiciado la suya ─────────────────
create or replace function private.cc_puede(p_sede uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.proveedores_pagador() and case when coalesce((select contabilidad_franquiciado from public.sedes where id=p_sede),false)
  then not public.es_admin() and private.sedes_limitadas() is not null and p_sede=any(private.sedes_limitadas())
  else public.es_admin() or private.sedes_limitadas() is null or p_sede=any(private.sedes_limitadas()) end; $$;
create or replace function private.cc_ve(p_sede uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.es_admin() or private.cc_puede(p_sede); $$;

-- La reserva de un servicio sin proveedor: la tarifa vigente más alta de ese servicio en la sede (nunca se queda corta).
create or replace function private.cc_reserva(p_sede uuid,p_servicio text) returns numeric language sql stable security definer set search_path='' as $$
 select max(t.valor_empresa+t.adicional_valor) from public.proveedor_tarifas t join public.proveedores v on v.id=t.proveedor_id
 where t.sede_id=p_sede and t.servicio=p_servicio and t.activa and v.estado='Activo'
  and t.vigente_desde<=(now() at time zone 'America/Bogota')::date and (t.vigente_hasta is null or t.vigente_hasta>=(now() at time zone 'America/Bogota')::date); $$;

-- ── Al facturar: cada concepto con servicios de proveedor deja su servicio «Por asignar» ─────────────────
-- Los conceptos se guardan borrando e insertando de nuevo, así que se concilia: se crean los que faltan y se cancelan
-- solo los «Por asignar» que sobran; lo ya asignado nunca se toca.
create or replace function private.cc_sincronizar_contrato(p_contrato uuid) returns void language plpgsql security definer set search_path='' as $$
declare c record; r record; falta int; reserva numeric;
begin
 select id,sede_id,estado into c from public.contratos where id=p_contrato;
 if c.id is null or c.sede_id is null or lower(coalesce(c.estado,'')) in ('anulado','cancelado') then return; end if;
 for r in
  with d as (select x.servicio,sum(cc.cantidad)::int n,max(cc.valor_unitario/greatest(cardinality(k.servicios_proveedor),1)) precio,max(k.nombre) concepto
   from public.contrato_conceptos cc join public.conceptos_contrato k on k.id=cc.concepto_id, unnest(k.servicios_proveedor) x(servicio)
   where cc.contrato_id=p_contrato group by x.servicio),
  e as (select servicio,count(*)::int n from public.contrato_servicios where contrato_id=p_contrato and estado<>'Cancelado' group by servicio)
  select coalesce(d.servicio,e.servicio) servicio,coalesce(d.n,0) quiere,coalesce(e.n,0) hay,d.precio,d.concepto from d full join e on e.servicio=d.servicio
 loop
  falta:=r.quiere-r.hay;
  if falta>0 then
   reserva:=private.cc_reserva(c.sede_id,r.servicio);
   insert into public.contrato_servicios(contrato_id,servicio,descripcion,valor_empresa,valor_cliente,estado,estado_pago,asignado_por,sin_tarifa)
   select p_contrato,r.servicio,'Facturado en el contrato: '||coalesce(r.concepto,r.servicio),coalesce(reserva,0),coalesce(r.precio,0),'Por asignar','No aplica',auth.uid(),reserva is null
   from generate_series(1,falta);
  elsif falta<0 then
   update public.contrato_servicios set estado='Cancelado',cancelado_at=now(),cancelado_por=auth.uid(),motivo_cancelacion='Se quitó del contrato antes de asignar proveedor.'
   where id in (select id from public.contrato_servicios where contrato_id=p_contrato and servicio=r.servicio and estado='Por asignar' order by created_at desc limit -falta);
  end if;
 end loop;
end $$;
create or replace function private.cc_conceptos_trigger() returns trigger language plpgsql security definer set search_path='' as $$
declare k uuid;
begin
 for k in select distinct contrato_id from nuevos loop perform private.cc_sincronizar_contrato(k); end loop;
 return null;
end $$;
drop trigger if exists contrato_conceptos_servicios on public.contrato_conceptos;
create trigger contrato_conceptos_servicios after insert on public.contrato_conceptos referencing new table as nuevos
 for each statement execute function private.cc_conceptos_trigger();

-- ── Asignar: si el contrato tiene ese servicio «Por asignar», se completa ese mismo (no se duplica) ─────────────
create or replace function private.asignar_servicio_contrato(p_contrato uuid,p_tarifa uuid,p_fecha timestamptz,p_notas text,p_forzar boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare c record; t public.proveedor_tarifas; v public.proveedores; choque text; new_id uuid; hoy date:=(now() at time zone 'America/Bogota')::date;
begin
 if not private.prov_es_personal() then raise exception 'No puedes asignar proveedores.' using errcode='42501'; end if;
 select id,sede_id,estado into c from public.contratos where id=p_contrato;
 if c.id is null then raise exception 'Contrato no encontrado.'; end if;
 if lower(coalesce(c.estado,'')) in ('anulado','cancelado') then raise exception 'El contrato está anulado.'; end if;
 select * into t from public.proveedor_tarifas where id=p_tarifa;
 if t.id is null or not t.activa or t.vigente_desde>hoy or (t.vigente_hasta is not null and t.vigente_hasta<hoy) then raise exception 'La tarifa ya no está vigente.'; end if;
 if t.sede_id is distinct from c.sede_id then raise exception 'La tarifa no corresponde a la sede del contrato.'; end if;
 select * into v from public.proveedores where id=t.proveedor_id;
 if v.estado<>'Activo' then raise exception 'El proveedor % está inactivo.',v.nombre; end if;
 if p_fecha is null then raise exception 'Indica la fecha y hora del servicio.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('proveedor:'||v.id::text,0));
 select string_agg(x.servicio||' del contrato '||coalesce(k.numero_contrato,'?')||' a las '||to_char(x.fecha_servicio at time zone 'America/Bogota','HH12:MI AM'),'; ') into choque
  from public.contrato_servicios x join public.contratos k on k.id=x.contrato_id
  where x.proveedor_id=v.id and x.estado<>'Cancelado' and abs(extract(epoch from x.fecha_servicio-p_fecha))<3600;
 if choque is not null and not coalesce(p_forzar,false) then
  raise exception 'CHOQUE_HORARIO: % ya tiene asignado: %.',v.nombre,choque using errcode='P0001'; end if;
 select id into new_id from public.contrato_servicios where contrato_id=p_contrato and servicio=t.servicio and estado='Por asignar' order by created_at limit 1 for update;
 if new_id is not null then
  update public.contrato_servicios set tarifa_id=t.id,proveedor_id=v.id,descripcion=t.descripcion,recurso=t.recurso,fecha_servicio=p_fecha,valor_empresa=t.valor_empresa,
   valor_cliente=case when valor_cliente>0 then valor_cliente else t.valor_cliente end,adicional_valor=t.adicional_valor,estado='Asignado',sin_tarifa=false,
   asignado_por=auth.uid(),notas=nullif(btrim(coalesce(p_notas,'')),'') where id=new_id;
  return new_id;
 end if;
 insert into public.contrato_servicios(contrato_id,tarifa_id,proveedor_id,servicio,descripcion,recurso,fecha_servicio,valor_empresa,valor_cliente,adicional_valor,asignado_por,notas)
 values(p_contrato,t.id,v.id,t.servicio,t.descripcion,t.recurso,p_fecha,t.valor_empresa,t.valor_cliente,t.adicional_valor,auth.uid(),nullif(btrim(coalesce(p_notas,'')),''))
 returning id into new_id;
 return new_id;
end $$;

-- «Por asignar» solo se puede cancelar; lo demás sigue igual.
create or replace function private.cambiar_estado_servicio(p_id uuid,p_estado text,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare s public.contrato_servicios; reason text:=btrim(coalesce(p_motivo,''));
begin
 if not private.prov_es_personal() then raise exception 'No puedes cambiar servicios de proveedores.' using errcode='42501'; end if;
 select * into s from public.contrato_servicios where id=p_id for update;
 if s.id is null then raise exception 'Servicio no encontrado.'; end if;
 if s.estado='Cancelado' then raise exception 'El servicio ya está cancelado.'; end if;
 if s.cuenta_cobro_id is not null and exists(select 1 from public.cuentas_cobro where id=s.cuenta_cobro_id and estado not in ('Anulada'))
  then raise exception 'El servicio ya está en una cuenta de cobro: pide a quien la revisa que la devuelva a la sede.'; end if;
 if p_estado='Confirmado' and s.estado='Asignado' then
  update public.contrato_servicios set estado='Confirmado',confirmado_at=now() where id=p_id;
 elsif p_estado='Realizado' and s.estado in ('Asignado','Confirmado') then
  update public.contrato_servicios set estado='Realizado',realizado_at=now(),estado_pago=case when valor_empresa>0 then 'Pendiente' else 'No aplica' end where id=p_id;
 elsif p_estado='Cancelado' then
  if s.estado_pago='Pagado' then raise exception 'El servicio ya se pagó: primero hay que anular el pago.'; end if;
  if length(reason)<5 then raise exception 'Escribe el motivo de la cancelación.'; end if;
  update public.contrato_servicios set estado='Cancelado',estado_pago='No aplica',cancelado_at=now(),cancelado_por=auth.uid(),motivo_cancelacion=reason where id=p_id;
 else raise exception 'No se puede pasar de % a %.',s.estado,p_estado; end if;
end $$;

-- El contrato muestra también los servicios «Por asignar» (sin proveedor todavía).
create or replace function private.servicios_contrato(p_contrato uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=public.es_admin();
begin
 if not private.prov_es_personal() then raise exception 'No tienes acceso a los proveedores del contrato.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'servicio',s.servicio,'descripcion',s.descripcion,'recurso',s.recurso,'fecha_servicio',s.fecha_servicio,'valor_cliente',s.valor_cliente,
   'estado',s.estado,'estado_pago',s.estado_pago,'notas',s.notas,'proveedor_id',v.id,'proveedor',coalesce(v.nombre,'Proveedor por asignar'),'celular',v.celular,'asignado_por',coalesce(u.nombre,u.email),
   'motivo_cancelacion',s.motivo_cancelacion,'sin_tarifa',s.sin_tarifa)
   ||case when admin then jsonb_build_object('valor_empresa',s.valor_empresa,'adicional_valor',s.adicional_valor) else '{}'::jsonb end order by s.fecha_servicio nulls first,s.created_at)
  from public.contrato_servicios s left join public.proveedores v on v.id=s.proveedor_id left join public.profiles u on u.id=s.asignado_por where s.contrato_id=p_contrato),'[]'::jsonb);
end $$;

-- ── Bolsillo de proveedores: lo que ya no es de Ámbar aunque esté en caja o en el banco ──────────────────
create or replace function private.bolsillo_proveedores(p_sede uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_sede is not null and not (private.cc_ve(p_sede) or (private.sedes_limitadas() is not null and p_sede=any(private.sedes_limitadas()))) then
  raise exception 'No tienes acceso al bolsillo de esa sede.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('sede_id',x.sede_id,'sede',x.sede,'por_asignar',x.por_asignar,'asignado',x.asignado,'por_pagar',x.por_pagar,
   'total',x.por_asignar+x.asignado+x.por_pagar,'sin_tarifa',x.sin_tarifa) order by x.sede) from (
  select c.sede_id,sd.nombre sede,
   coalesce(sum(s.valor_empresa+s.adicional_valor) filter (where s.estado='Por asignar'),0) por_asignar,
   coalesce(sum(s.valor_empresa+s.adicional_valor) filter (where s.estado in ('Asignado','Confirmado')),0) asignado,
   coalesce(sum(s.valor_empresa+s.adicional_valor) filter (where s.estado='Realizado' and s.estado_pago='Pendiente'),0) por_pagar,
   count(*) filter (where s.estado='Por asignar' and s.sin_tarifa) sin_tarifa
  from public.contrato_servicios s join public.contratos c on c.id=s.contrato_id join public.sedes sd on sd.id=c.sede_id
  where s.estado<>'Cancelado' and s.estado_pago<>'Pagado' and lower(coalesce(c.estado,'')) not in ('anulado','cancelado')
   and (p_sede is null or c.sede_id=p_sede) and (p_sede is not null or private.cc_ve(c.sede_id) or (private.sedes_limitadas() is not null and c.sede_id=any(private.sedes_limitadas())))
  group by c.sede_id,sd.nombre) x),'[]'::jsonb);
end $$;
create or replace function public.bolsillo_proveedores(p_sede uuid) returns jsonb language sql set search_path='' as $$ select private.bolsillo_proveedores(p_sede); $$;

-- ── Corte del viernes 12:00 m ──────────────────────────────────────────────────────────────────
create or replace function private.cc_corte_actual() returns timestamptz language sql stable set search_path='' as $$
 select ((date_trunc('week',(now() at time zone 'America/Bogota')::date+3)::date-3)+time '12:00') at time zone 'America/Bogota'; $$;
-- (lunes de la semana de (hoy+3) − 3 días = el viernes más reciente o el de hoy)

create or replace function private.cc_retencion(p_sede uuid,p_bruto numeric,p_declarante boolean) returns numeric language sql stable security definer set search_path='' as $$
 select case when coalesce((select agente_retenedor from public.sedes where id=p_sede),false)
  and p_bruto>=private.cfg_int('proveedores_retencion_base_uvt',4)*private.cfg_int('proveedores_uvt',52374)
  then round(p_bruto*case when coalesce(p_declarante,false) then private.cfg_int('proveedores_retencion_declarante',4) else private.cfg_int('proveedores_retencion_no_declarante',6) end/100.0)
  else 0 end; $$;

-- Lo realizado que nadie marcó: el día siguiente a la fecha del servicio queda realizado solo.
create or replace function private.cc_marcar_realizados() returns int language plpgsql security definer set search_path='' as $$
declare n int;
begin
 update public.contrato_servicios s set estado='Realizado',realizado_at=s.fecha_servicio,estado_pago=case when s.valor_empresa>0 then 'Pendiente' else 'No aplica' end
 from public.contratos c where c.id=s.contrato_id and s.estado in ('Asignado','Confirmado') and s.fecha_servicio is not null
  and (s.fecha_servicio at time zone 'America/Bogota')::date<(now() at time zone 'America/Bogota')::date and lower(coalesce(c.estado,'')) not in ('anulado','cancelado');
 get diagnostics n=row_count; return n;
end $$;

-- Arma las cuentas del corte: por proveedor y sede, servicios y arreglos realizados antes del viernes 12:00 m.
create or replace function private.cc_generar() returns int language plpgsql security definer set search_path='' as $$
declare v_corte timestamptz:=private.cc_corte_actual(); g record; nueva uuid; n int:=0; inicio date:='2026-12-26';
begin
 if now()<v_corte then return 0; end if;
 for g in
  with l as (
   select v.id proveedor_id,c.sede_id,'servicio' clase,s.id,s.fecha_servicio fecha,s.servicio concepto,c.numero_contrato contrato,c.cliente_nombre clienta,(s.valor_empresa+s.adicional_valor) valor
   from public.contrato_servicios s join public.proveedores v on v.id=s.proveedor_id join public.contratos c on c.id=s.contrato_id
   where s.estado='Realizado' and s.estado_pago='Pendiente' and s.cuenta_cobro_id is null and s.valor_empresa+s.adicional_valor>0 and v.corte='semanal'
    and s.fecha_servicio<v_corte and s.realizado_at<v_corte
   union all
   select v.id,coalesce(d.sede_actual_id,m.sede_id),'arreglo',m.id,coalesce(m.fecha_regreso,m.created_at),
    case when m.tipo='JORNADA' then 'Jornada por día · '||to_char(m.dia_trabajo,'DD/MM/YYYY') when m.tipo='LAVANDERÍA' then 'Lavandería · vestido '||coalesce(d.codigo,'') else 'Arreglo · vestido '||coalesce(d.codigo,'') end,
    k.numero_contrato,k.cliente_nombre,m.costo
   from public.mantenimiento_bitacora m join public.proveedores v on v.id=m.proveedor_id left join public.vestidos d on d.id=m.vestido_id left join public.contratos k on k.id=m.contrato_id
   where m.estado_pago='Pendiente' and coalesce(m.costo,0)>0 and m.cuenta_cobro_id is null and v.corte='semanal'
    and coalesce(m.fecha_regreso,m.created_at)<v_corte and coalesce(m.fecha_regreso,m.created_at)>=(inicio::timestamp at time zone 'America/Bogota'))
  select proveedor_id,sede_id,jsonb_agg(jsonb_build_object('clase',clase,'id',id,'fecha',fecha,'concepto',concepto,'contrato',contrato,'clienta',clienta,'valor',valor) order by fecha) detalle,sum(valor) bruto
  from l where sede_id is not null group by proveedor_id,sede_id
 loop
  perform pg_advisory_xact_lock(hashtextextended('cuenta_cobro:'||g.proveedor_id::text,0));
  insert into public.cuentas_cobro(proveedor_id,sede_id,consecutivo,corte,bruto,retencion,neto,detalle)
  select g.proveedor_id,g.sede_id,coalesce((select max(consecutivo) from public.cuentas_cobro where proveedor_id=g.proveedor_id),0)+1,(v_corte at time zone 'America/Bogota')::date,
   g.bruto,r,g.bruto-r,g.detalle
  from (select private.cc_retencion(g.sede_id,g.bruto,(select declarante from public.proveedores where id=g.proveedor_id)) r) z
  returning id into nueva;
  update public.contrato_servicios set cuenta_cobro_id=nueva where id in (select (x->>'id')::uuid from jsonb_array_elements(g.detalle) x where x->>'clase'='servicio');
  update public.mantenimiento_bitacora set cuenta_cobro_id=nueva where id in (select (x->>'id')::uuid from jsonb_array_elements(g.detalle) x where x->>'clase'='arreglo');
  n:=n+1;
 end loop;
 return n;
end $$;

-- Cada 10 minutos (worker): marca lo realizado, arma las cuentas nuevas y dice qué correos enviar.
create or replace function public.cc_tick() returns jsonb language plpgsql security definer set search_path='' as $$
declare realizados int; nuevas int; sabado boolean:=extract(isodow from now() at time zone 'America/Bogota')=6 and (now() at time zone 'America/Bogota')::time>=time '09:00';
begin
 realizados:=private.cc_marcar_realizados();
 nuevas:=private.cc_generar();
 return jsonb_build_object('realizados',realizados,'nuevas',nuevas,
  'avisar_validacion',coalesce((select jsonb_agg(jsonb_build_object('sede',s.nombre,'correo',s.correo_cuentas_cobro,'n',x.n,'total',x.total)) from
    (select sede_id,count(*) n,sum(neto) total from public.cuentas_cobro where estado='Por validar' and created_at>now()-interval '15 minutes' group by sede_id) x
    join public.sedes s on s.id=x.sede_id where nuevas>0 and s.correo_cuentas_cobro is not null),'[]'::jsonb),
  'por_enviar',coalesce((select jsonb_agg(id) from public.cuentas_cobro where estado='Enviada' and enviada_at is null and validada_at>now()-interval '3 days'),'[]'::jsonb),
  'recordar',case when sabado then coalesce((select jsonb_agg(id) from public.cuentas_cobro where estado='Enviada' and enviada_at is not null and recordatorio_at is null
    and enviada_at<now()-interval '6 hours'),'[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function public.cc_tick() from public,anon,authenticated;
grant execute on function public.cc_tick() to service_role;

-- ── Pantalla de revisión y pago ────────────────────────────────────────────────────────────────
create or replace function public.cuentas_cobro_lista(p_estado text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (public.es_admin() or private.proveedores_pagador()) then raise exception 'No tienes acceso a las cuentas de cobro.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'consecutivo',k.consecutivo,'corte',k.corte,'estado',k.estado,'sede_id',k.sede_id,'sede',s.nombre,'franquicia',s.contabilidad_franquiciado,
   'puede',private.cc_puede(k.sede_id),'proveedor_id',v.id,'proveedor',v.nombre,'documento',v.documento,'correo',v.correo,'banco',v.banco,'tipo_cuenta',v.tipo_cuenta,'numero_cuenta',v.numero_cuenta,
   'factura_electronica',v.factura_electronica,'bruto',k.bruto,'retencion',k.retencion,'neto',k.neto,'detalle',k.detalle,'validada_at',k.validada_at,'enviada_at',k.enviada_at,'envio_error',k.envio_error,
   'firmada_at',k.firmada_at,'firma_nombre',k.firma_nombre,'declarante',k.declarante,'pila_path',k.pila_path,'pdf_path',k.pdf_path,'objecion',k.objecion,'pago_id',k.pago_id,'pagada_at',k.pagada_at,
   'motivo_anulacion',k.motivo_anulacion,'created_at',k.created_at) order by s.nombre,v.nombre,k.consecutivo desc)
  from public.cuentas_cobro k join public.proveedores v on v.id=k.proveedor_id join public.sedes s on s.id=k.sede_id
  where private.cc_ve(k.sede_id) and (coalesce(p_estado,'')='' or k.estado=p_estado or (p_estado='Abiertas' and k.estado in ('Por validar','Enviada','Firmada','Objetada')))
   and (k.estado in ('Por validar','Enviada','Firmada','Objetada') or k.created_at>now()-interval '60 days')),'[]'::jsonb);
end $$;

-- Revisar y enviar al proveedor (el correo lo manda el servidor apenas se guarda).
create or replace function public.cuenta_cobro_enviar(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare k public.cuentas_cobro; v public.proveedores;
begin
 select * into k from public.cuentas_cobro where id=p_id for update;
 if k.id is null then raise exception 'Cuenta de cobro no encontrada.'; end if;
 if not private.cc_puede(k.sede_id) then raise exception 'Esta cuenta la revisa y envía %.',case when (select contabilidad_franquiciado from public.sedes where id=k.sede_id) then 'el franquiciado de la sede' else 'la contadora' end using errcode='42501'; end if;
 if k.estado not in ('Por validar','Enviada') then raise exception 'La cuenta está %: no se puede enviar.',lower(k.estado); end if;
 select * into v from public.proveedores where id=k.proveedor_id;
 if coalesce(v.correo,'')='' then raise exception 'Falta el correo de % en su ficha de proveedor: complétalo y vuelve a enviar.',v.nombre; end if;
 if coalesce(v.documento,'')='' then raise exception 'Falta la cédula o NIT de % en su ficha de proveedor.',v.nombre; end if;
 if coalesce(v.numero_cuenta,'')='' then raise exception 'Faltan los datos bancarios de % en su ficha de proveedor.',v.nombre; end if;
 update public.cuentas_cobro set estado='Enviada',validada_por=coalesce(validada_por,auth.uid()),validada_at=coalesce(validada_at,now()),enviada_at=null,envio_error=null where id=p_id;
 return jsonb_build_object('id',p_id,'token',k.token);
end $$;

-- Devolver a la sede: la cuenta se anula y sus servicios quedan libres; en el siguiente minuto se arma otra con lo corregido.
create or replace function public.cuenta_cobro_devolver(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare k public.cuentas_cobro; m text:=btrim(coalesce(p_motivo,''));
begin
 select * into k from public.cuentas_cobro where id=p_id for update;
 if k.id is null then raise exception 'Cuenta de cobro no encontrada.'; end if;
 if not private.cc_puede(k.sede_id) then raise exception 'No puedes devolver esta cuenta.' using errcode='42501'; end if;
 if k.estado in ('Pagada','Anulada') then raise exception 'La cuenta ya está %.',lower(k.estado); end if;
 if length(m)<5 then raise exception 'Escribe qué debe corregir la sede.'; end if;
 update public.cuentas_cobro set estado='Anulada',anulada_at=now(),anulada_por=auth.uid(),motivo_anulacion=m where id=p_id;
 update public.contrato_servicios set cuenta_cobro_id=null where cuenta_cobro_id=p_id;
 update public.mantenimiento_bitacora set cuenta_cobro_id=null where cuenta_cobro_id=p_id;
end $$;

-- Pagar una cuenta firmada: el mismo pago a proveedores de siempre; la caja solo descuenta el neto si hubo retención.
create or replace function public.cuenta_cobro_pagar(p_id uuid,p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare k public.cuentas_cobro; pago uuid; mov uuid;
begin
 select * into k from public.cuentas_cobro where id=p_id for update;
 if k.id is null then raise exception 'Cuenta de cobro no encontrada.'; end if;
 if not private.cc_puede(k.sede_id) then raise exception 'Esta cuenta la paga %.',case when (select contabilidad_franquiciado from public.sedes where id=k.sede_id) then 'el franquiciado de la sede' else 'la contadora' end using errcode='42501'; end if;
 if k.estado<>'Firmada' then raise exception 'Solo se pagan cuentas firmadas por el proveedor.'; end if;
 perform set_config('app.cc_pago',k.id::text,true);
 pago:=private.registrar_pago_proveedor(coalesce(p_datos,'{}'::jsonb)||jsonb_build_object('proveedor_id',k.proveedor_id,
  'servicios',coalesce((select jsonb_agg(x->>'id') from jsonb_array_elements(k.detalle) x where x->>'clase'='servicio'),'[]'::jsonb),
  'arreglos',coalesce((select jsonb_agg(x->>'id') from jsonb_array_elements(k.detalle) x where x->>'clase'='arreglo'),'[]'::jsonb),
  'referencia',coalesce(nullif(btrim(p_datos->>'referencia'),''),'Cuenta de cobro '||k.consecutivo)));
 if k.retencion>0 then
  select caja_movimiento_id into mov from public.pagos_proveedor where id=pago;
  if mov is not null then update public.caja_movimientos set valor=k.neto,descripcion=left(descripcion||' · neto tras retención de '||k.retencion::bigint,500) where id=mov; end if;
 end if;
 update public.cuentas_cobro set estado='Pagada',pago_id=pago,pagada_at=now() where id=p_id;
 return pago;
end $$;

-- Si se anula el pago, la cuenta vuelve a firmada para pagarla de nuevo.
create or replace function private.cc_pago_anulado() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.anulado_at is not null and old.anulado_at is null then
  update public.cuentas_cobro set estado='Firmada',pago_id=null,pagada_at=null where pago_id=new.id and estado='Pagada'; end if;
 return new;
end $$;
drop trigger if exists pagos_proveedor_cuenta_cobro on public.pagos_proveedor;
create trigger pagos_proveedor_cuenta_cobro after update of anulado_at on public.pagos_proveedor for each row execute function private.cc_pago_anulado();

-- Datos de la empresa que paga, por sede (aparecen en la cuenta de cobro).
create or replace function public.cuentas_cobro_empresa(p_sede uuid,p_datos jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.cc_puede(p_sede) then raise exception 'No puedes cambiar los datos de esta sede.' using errcode='42501'; end if;
 update public.sedes set razon_social=nullif(btrim(coalesce(p_datos->>'razon_social','')),''),nit=nullif(btrim(coalesce(p_datos->>'nit','')),''),
  agente_retenedor=coalesce((p_datos->>'agente_retenedor')::boolean,false),correo_cuentas_cobro=nullif(btrim(coalesce(p_datos->>'correo_cuentas_cobro','')),'') where id=p_sede;
end $$;
create or replace function public.cuentas_cobro_empresas() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'razon_social',razon_social,'nit',nit,'agente_retenedor',agente_retenedor,'correo_cuentas_cobro',correo_cuentas_cobro,
  'franquicia',contabilidad_franquiciado,'puede',private.cc_puede(id)) order by nombre),'[]'::jsonb) from public.sedes where activo and private.cc_ve(id); $$;

-- ── Lado del proveedor (solo el servidor, con la cuenta de servicio) ───────────────────────────────
create or replace function public.cuenta_cobro_publica(p_token uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',k.id,'consecutivo',k.consecutivo,'corte',k.corte,'estado',k.estado,'bruto',k.bruto,'retencion',k.retencion,'neto',k.neto,'detalle',k.detalle,
  'firmada_at',k.firmada_at,'firma_nombre',k.firma_nombre,'firma_documento',k.firma_documento,'firma_base64',k.firma_base64,'declarante',k.declarante,'no_obligado',k.no_obligado,
  'pdf_path',k.pdf_path,'pila_path',k.pila_path,'objecion',k.objecion,'pagada_at',k.pagada_at,
  'proveedor',jsonb_build_object('id',v.id,'nombre',v.nombre,'documento',v.documento,'correo',v.correo,'banco',v.banco,'tipo_cuenta',v.tipo_cuenta,'numero_cuenta',v.numero_cuenta,'declarante',v.declarante,'factura_electronica',v.factura_electronica),
  'empresa',jsonb_build_object('sede',s.nombre,'razon_social',coalesce(s.razon_social,'Ámbar Couture'),'nit',s.nit,'agente_retenedor',s.agente_retenedor))
 from public.cuentas_cobro k join public.proveedores v on v.id=k.proveedor_id join public.sedes s on s.id=k.sede_id
 where k.token=p_token and k.estado in ('Enviada','Firmada','Objetada','Pagada'); $$;

create or replace function public.cuenta_cobro_firmar(p_token uuid,p_datos jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare k public.cuentas_cobro; ret numeric; decl boolean:=(p_datos->>'declarante')::boolean;
begin
 select * into k from public.cuentas_cobro where token=p_token for update;
 if k.id is null then raise exception 'Enlace no válido.'; end if;
 if k.estado<>'Enviada' then raise exception 'Esta cuenta de cobro ya está %.',lower(k.estado); end if;
 if length(btrim(coalesce(p_datos->>'nombre','')))<3 or length(btrim(coalesce(p_datos->>'documento','')))<5 then raise exception 'Escribe tu nombre completo y tu documento.'; end if;
 if decl is null then raise exception 'Indica si declaras renta.'; end if;
 ret:=private.cc_retencion(k.sede_id,k.bruto,decl);
 update public.cuentas_cobro set estado='Firmada',firmada_at=now(),firma_nombre=btrim(p_datos->>'nombre'),firma_documento=btrim(p_datos->>'documento'),firma_base64=p_datos->>'firma',
  firma_ip=left(p_datos->>'ip',60),declarante=decl,no_obligado=coalesce((p_datos->>'no_obligado')::boolean,false),pila_path=nullif(p_datos->>'pila_path',''),retencion=ret,neto=k.bruto-ret
 where id=k.id;
 update public.proveedores set declarante=decl where id=k.proveedor_id;
 return jsonb_build_object('id',k.id,'retencion',ret,'neto',k.bruto-ret);
end $$;

create or replace function public.cuenta_cobro_objetar(p_token uuid,p_motivo text) returns jsonb language plpgsql security definer set search_path='' as $$
declare k public.cuentas_cobro; m text:=btrim(coalesce(p_motivo,''));
begin
 select * into k from public.cuentas_cobro where token=p_token for update;
 if k.id is null then raise exception 'Enlace no válido.'; end if;
 if k.estado<>'Enviada' then raise exception 'Esta cuenta de cobro ya está %.',lower(k.estado); end if;
 if length(m)<5 then raise exception 'Escribe qué no está bien.'; end if;
 update public.cuentas_cobro set estado='Objetada',objecion=left(m,1000),objetada_at=now() where id=k.id;
 return jsonb_build_object('id',k.id,'sede_id',k.sede_id);
end $$;
do $$ declare f text; begin
 foreach f in array array['public.cuenta_cobro_publica(uuid)','public.cuenta_cobro_firmar(uuid,jsonb)','public.cuenta_cobro_objetar(uuid,text)'] loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;

-- Un servicio o arreglo que ya está en una cuenta de cobro abierta solo se paga desde esa cuenta (no por el pago manual).
create or replace function private.cc_guardia_pago() returns trigger language plpgsql security definer set search_path='' as $$
declare cuenta uuid; num int;
begin
 if tg_table_name='pago_proveedor_detalle' then select s.cuenta_cobro_id into cuenta from public.contrato_servicios s where s.id=new.contrato_servicio_id;
 else select m.cuenta_cobro_id into cuenta from public.mantenimiento_bitacora m where m.id=new.mantenimiento_id; end if;
 select consecutivo into num from public.cuentas_cobro where id=cuenta and estado<>'Anulada';
 if num is not null and coalesce(current_setting('app.cc_pago',true),'')<>cuenta::text then
  raise exception 'Este servicio está en la cuenta de cobro %: págalo desde Cuentas de cobro, cuando el proveedor la firme.',num; end if;
 return new;
end $$;
drop trigger if exists pago_detalle_cuenta_cobro on public.pago_proveedor_detalle;
create trigger pago_detalle_cuenta_cobro before insert on public.pago_proveedor_detalle for each row execute function private.cc_guardia_pago();
drop trigger if exists pago_arreglos_cuenta_cobro on public.pago_proveedor_arreglos;
create trigger pago_arreglos_cuenta_cobro before insert on public.pago_proveedor_arreglos for each row execute function private.cc_guardia_pago();

do $$ declare f text; begin
 foreach f in array array['public.bolsillo_proveedores(uuid)','public.cuentas_cobro_lista(text)','public.cuenta_cobro_enviar(uuid)','public.cuenta_cobro_devolver(uuid,text)',
  'public.cuenta_cobro_pagar(uuid,jsonb)','public.cuentas_cobro_empresa(uuid,jsonb)','public.cuentas_cobro_empresas()'] loop
  execute format('revoke all on function %s from public,anon',f);
  execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;

-- Worker cada 10 minutos (mismo patrón que los demás envíos del ERP).
select cron.schedule('cuentas-cobro-proveedores','*/10 * * * *',$c$
 select net.http_post(
  url:='https://erp.ambarcouture.com/api/proveedores/cuentas-cobro/procesar',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='erp_worker_secret')),
  body:='{}'::jsonb,
  timeout_milliseconds:=55000);
$c$);
