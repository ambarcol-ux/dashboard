-- Mi bandeja: cada pendiente con dueño con nombre, plazo y escalera de consecuencias (orden del dueño, 29/12/2026).
-- Fuentes: novedades_contables, devoluciones de depósito por pagar y vestidos fuera de tienda en alerta.
-- Fases (Configuración › Parámetros): avisos 05/01/2027 · aviso al jefe 12/01 · bandeja obligatoria 19/01.
-- Amnistía: lo anterior al 05/01 vence el 16/01. Nunca se bloquea la venta ni los módulos para resolver.
-- Reversible: drop de las tres tablas, las funciones y el cron 'mi-bandeja-resumen'.

insert into public.config_parametros(clave,modulo,etiqueta,tipo,valor,minimo,maximo,orden,ayuda) values
 ('pendientes_desde','contratos','Mi bandeja: avisos desde (AAAAMMDD)','entero','20270105',20260101,20991231,91,'Desde esta fecha cada pendiente tiene plazo y llega el resumen diario de las 8:00 a. m.'),
 ('pendientes_amnistia','contratos','Mi bandeja: plazo para lo anterior (AAAAMMDD)','entero','20270116',20260101,20991231,92,'Los pendientes que ya existían antes del inicio vencen este día.'),
 ('pendientes_jefe_desde','contratos','Mi bandeja: aviso al jefe desde (AAAAMMDD)','entero','20270112',20260101,20991231,93,'Desde esta fecha, lo vencido hace más de 48 horas se avisa a quien recibe las escalas.'),
 ('pendientes_bloqueo_desde','contratos','Mi bandeja obligatoria desde (AAAAMMDD)','entero','20270119',20260101,20991231,94,'Desde esta fecha, quien tenga algo vencido hace más de 48 horas entra primero a Mi bandeja.')
on conflict (clave) do nothing;
insert into public.config_parametros(clave,modulo,etiqueta,tipo,valor,orden,ayuda)
select 'pendientes_escalar_a','contratos','Mi bandeja: correo que recibe las escalas','correo',to_jsonb(p.email),95,'Recibe cada mañana lo vencido hace más de 48 horas, con el nombre de quien lo tiene.'
from public.profiles p where p.id='9978c8f3-9961-45a9-91d4-410cd30511ed' and p.email is not null
on conflict (clave) do nothing;

create table if not exists public.pendientes_funciones(
 funcion text primary key, nombre text not null, tipos text[] not null default '{}', plazo_horas int not null check (plazo_horas between 1 and 720),
 orden int not null default 0, activo boolean not null default true);
create table if not exists public.pendientes_responsables(
 id uuid primary key default gen_random_uuid(), funcion text not null references public.pendientes_funciones(funcion),
 sede_id uuid references public.sedes(id), usuario_id uuid not null references public.profiles(id), created_at timestamptz not null default now());
create unique index if not exists pendientes_responsables_unico on public.pendientes_responsables(funcion,coalesce(sede_id,'00000000-0000-0000-0000-000000000000'::uuid));
create table if not exists public.pendientes_reasignados(
 clave text primary key, a_usuario uuid not null references public.profiles(id), motivo text not null, por uuid references public.profiles(id), created_at timestamptz not null default now());

alter table public.pendientes_funciones enable row level security;
alter table public.pendientes_responsables enable row level security;
alter table public.pendientes_reasignados enable row level security;
revoke all on public.pendientes_funciones,public.pendientes_responsables,public.pendientes_reasignados from anon;
drop policy if exists pendientes_funciones_admin on public.pendientes_funciones;
create policy pendientes_funciones_admin on public.pendientes_funciones for all to authenticated using (public.es_admin()) with check (public.es_admin());
drop policy if exists pendientes_responsables_admin on public.pendientes_responsables;
create policy pendientes_responsables_admin on public.pendientes_responsables for all to authenticated using (public.es_admin()) with check (public.es_admin());
drop policy if exists pendientes_reasignados_admin on public.pendientes_reasignados;
create policy pendientes_reasignados_admin on public.pendientes_reasignados for select to authenticated using (public.es_admin());
drop trigger if exists pendientes_funciones_historial on public.pendientes_funciones;
create trigger pendientes_funciones_historial after insert or update or delete on public.pendientes_funciones for each row execute function private.config_historial();
drop trigger if exists pendientes_responsables_historial on public.pendientes_responsables;
create trigger pendientes_responsables_historial after insert or update or delete on public.pendientes_responsables for each row execute function private.config_historial();
drop trigger if exists pendientes_reasignados_historial on public.pendientes_reasignados;
create trigger pendientes_reasignados_historial after insert or update or delete on public.pendientes_reasignados for each row execute function private.config_historial();

insert into public.pendientes_funciones(funcion,nombre,tipos,plazo_horas,orden) values
 ('depositos','Devolver depósitos aprobados',array['Depósito por devolver'],120,1),
 ('siigo','Siigo y facturación',array['Acción pendiente en Siigo','Documento con error en Siigo','Factura de Siigo por corregir','Diferencias de saldo con Siigo','Factura con valor distinto al contrato','Nota crédito de desistimiento pendiente','Borrador para revisar'],48,2),
 ('caja','Caja del día',array['Caja sin cerrar','Abono sin medio o cuenta real'],24,3),
 ('contratos','Contratos, firmas y desistimientos',array['Contrato sin firmar (borrador)','Desistimiento sin liquidar','Depósito sin devolver (contrato finalizado)','Arreglo pagado sin pasar por Adaptaciones'],48,4),
 ('vestidos','Vestidos fuera de tienda',array['Vestido fuera de tienda'],24,5)
on conflict (funcion) do nothing;

-- Responsables iniciales (se cambian en Configuración › Mi bandeja). Sede vacía = todas las sedes sin un responsable propio.
insert into public.pendientes_responsables(funcion,sede_id,usuario_id) values
 ('depositos',null,'4a4fd0c9-62c3-40c7-a156-1dca0e0d0c78'),
 ('depositos','c5162e37-6ffa-4cf5-8f25-6104e7f10725','2af2dd92-f559-4858-ac5a-5354e6f93b5e'),
 ('siigo',null,'de4cfef2-7cb1-4daf-b01c-2ce3166a95c3'),
 ('siigo','c5162e37-6ffa-4cf5-8f25-6104e7f10725','2af2dd92-f559-4858-ac5a-5354e6f93b5e'),
 ('caja','c5a8e454-b89f-417d-9f01-b74253b5a237','0447a430-9127-4302-b673-3305bec82d40'),
 ('caja','d0bf17fb-f046-4dba-a11c-7e3a1ebb588a','f5e07ef5-2daf-467e-a56a-2caeaf093c4f'),
 ('caja','c5162e37-6ffa-4cf5-8f25-6104e7f10725','6fa678ad-dbe1-486a-a3e8-5f818fb06f34'),
 ('caja','011a56fd-a1bc-43a7-8bcc-4a7bb5a60457','e6507392-c94a-4b9b-85df-b0050b184b09'),
 ('contratos','c5a8e454-b89f-417d-9f01-b74253b5a237','0447a430-9127-4302-b673-3305bec82d40'),
 ('contratos','d0bf17fb-f046-4dba-a11c-7e3a1ebb588a','f5e07ef5-2daf-467e-a56a-2caeaf093c4f'),
 ('contratos','c5162e37-6ffa-4cf5-8f25-6104e7f10725','6fa678ad-dbe1-486a-a3e8-5f818fb06f34'),
 ('contratos','011a56fd-a1bc-43a7-8bcc-4a7bb5a60457','e6507392-c94a-4b9b-85df-b0050b184b09'),
 ('vestidos','c5a8e454-b89f-417d-9f01-b74253b5a237','0447a430-9127-4302-b673-3305bec82d40'),
 ('vestidos','d0bf17fb-f046-4dba-a11c-7e3a1ebb588a','f5e07ef5-2daf-467e-a56a-2caeaf093c4f'),
 ('vestidos','c5162e37-6ffa-4cf5-8f25-6104e7f10725','6fa678ad-dbe1-486a-a3e8-5f818fb06f34'),
 ('vestidos','011a56fd-a1bc-43a7-8bcc-4a7bb5a60457','e6507392-c94a-4b9b-85df-b0050b184b09')
on conflict do nothing;

create or replace function private.cfg_fecha(p_clave text,p_defecto int) returns timestamptz language sql stable security definer set search_path='' as $$
 select (to_date(private.cfg_int(p_clave,p_defecto)::text,'YYYYMMDD')::timestamp at time zone 'America/Bogota'); $$;

-- Every open item with its owner and due time (full visibility: reads the sources as administration).
create or replace function private.pendientes_todos() returns table(clave text,funcion text,funcion_nombre text,tipo text,sede_id uuid,sede text,titulo text,detalle text,href text,
 fecha date,usuario_id uuid,vence_at timestamptz,reasignado_motivo text)
language plpgsql volatile security definer set search_path='' as $$
declare previo text:=current_setting('request.jwt.claims',true); desde timestamptz:=private.cfg_fecha('pendientes_desde',20270105);
 amnistia timestamptz:=private.cfg_fecha('pendientes_amnistia',20270116)+interval '1 day'-interval '1 second';
begin
 perform set_config('request.jwt.claims','{"sub":"9978c8f3-9961-45a9-91d4-410cd30511ed","role":"authenticated"}',true);
 create temp table if not exists _pend(clave text,tipo text,sede_id uuid,sede text,titulo text,detalle text,href text,responsable text,fecha date) on commit drop;
 truncate _pend;
 insert into _pend select n.clave,n.tipo,n.sede_id,n.sede,n.titulo,n.detalle,n.href,n.responsable,n.fecha from public.novedades_contables(null) n;
 insert into _pend select 'devolucion:'||d.id,'Depósito por devolver',k.sede_id,s.nombre,'Devolver depósito '||coalesce(k.numero_contrato,''),
  coalesce(k.cliente_nombre,'')||' · $'||to_char(coalesce(d.monto,0),'FM999G999G999'),'/dashboard/devoluciones-depositos#pendientes','Contabilidad',(d.created_at at time zone 'America/Bogota')::date
  from public.solicitudes_depositos d join public.contratos k on k.id=d.contrato_id left join public.sedes s on s.id=k.sede_id where d.estado in ('pendiente','en_proceso');
 insert into _pend select 'fuera:'||v.id,'Vestido fuera de tienda',s.id,v.sede,'Vestido '||coalesce(v.vestido_codigo,'')||' fuera de tienda hace '||v.dias_fuera||' días',
  coalesce(v.cliente_nombre,'')||' · '||coalesce(v.numero_contrato,''),'/dashboard#vestidos-fuera','Sede',((v.salida_at at time zone 'America/Bogota')+interval '5 days')::date
  from public.vestidos_fuera_activos() v left join public.sedes s on s.nombre=v.sede where v.semaforo='ALERTA';
 perform set_config('request.jwt.claims',coalesce(previo,''),true);
 return query
 with f as (select p.*,coalesce((select x.funcion from public.pendientes_funciones x where x.activo and p.tipo=any(x.tipos) order by x.orden limit 1),
   case when p.responsable='Contabilidad' then 'siigo' else 'contratos' end) fn from _pend p)
 select f.clave,f.fn,pf.nombre,f.tipo,f.sede_id,f.sede,f.titulo,f.detalle,f.href,f.fecha,
  coalesce(r.a_usuario,(select pr.usuario_id from public.pendientes_responsables pr where pr.funcion=f.fn and (pr.sede_id=f.sede_id or pr.sede_id is null) order by pr.sede_id is null limit 1)),
  case when r.clave is not null then r.created_at+make_interval(hours=>pf.plazo_horas)
   when (f.fecha::timestamp at time zone 'America/Bogota')<desde then amnistia
   else (f.fecha::timestamp at time zone 'America/Bogota')+make_interval(hours=>pf.plazo_horas) end,
  r.motivo
 from f join public.pendientes_funciones pf on pf.funcion=f.fn left join public.pendientes_reasignados r on r.clave=f.clave;
end $$;

create or replace function private.pendiente_estado(p_vence timestamptz) returns text language sql stable set search_path='' as $$
 select case when now()>p_vence then 'rojo' when p_vence-now()<interval '24 hours' then 'amarillo' else 'verde' end; $$;

-- The signed-in person's tray: her items, their state and whether the tray is mandatory now.
create or replace function public.mis_pendientes() returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare items jsonb; bloquea boolean;
begin
 if auth.uid() is null then return null; end if;
 -- Whoever has no function and nothing handed to her skips the full search (every page asks for the tray).
 if not exists(select 1 from public.pendientes_responsables where usuario_id=auth.uid()) and not exists(select 1 from public.pendientes_reasignados where a_usuario=auth.uid()) then
  return jsonb_build_object('items','[]'::jsonb,'bloquea',false,'personas','[]'::jsonb);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('clave',t.clave,'funcion',t.funcion_nombre,'tipo',t.tipo,'sede',t.sede,'titulo',t.titulo,'detalle',t.detalle,'href',t.href,
   'vence_at',t.vence_at,'estado',private.pendiente_estado(t.vence_at),'reasignado',t.reasignado_motivo) order by t.vence_at),'[]'::jsonb)
  into items from private.pendientes_todos() t where t.usuario_id=auth.uid();
 bloquea:=now()>=private.cfg_fecha('pendientes_bloqueo_desde',20270119)
  and exists(select 1 from jsonb_array_elements(items) e where (e->>'vence_at')::timestamptz<now()-interval '48 hours');
 return jsonb_build_object('items',items,'bloquea',bloquea,'avisos_desde',private.cfg_fecha('pendientes_desde',20270105),
  'bloqueo_desde',private.cfg_fecha('pendientes_bloqueo_desde',20270119),
  'personas',(select coalesce(jsonb_agg(distinct jsonb_build_object('id',p.id,'nombre',p.nombre)),'[]'::jsonb) from public.pendientes_responsables r join public.profiles p on p.id=r.usuario_id where coalesce(p.activo,true) and p.id<>auth.uid()));
end $$;

-- «No depende de mí»: hands the item to whoever must act, with the reason; her clock stops and the other person's starts.
create or replace function public.pendiente_reasignar(p_clave text,p_a_usuario uuid,p_motivo text) returns void language plpgsql volatile security definer set search_path='' as $$
declare dueno uuid;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
 if nullif(btrim(p_motivo),'') is null then raise exception 'Escribe por qué no depende de ti y qué necesitas de la otra persona.'; end if;
 if p_a_usuario=auth.uid() then raise exception 'Elige a otra persona.'; end if;
 if not exists(select 1 from public.profiles where id=p_a_usuario and coalesce(activo,true)) then raise exception 'La persona no está activa.'; end if;
 select t.usuario_id into dueno from private.pendientes_todos() t where t.clave=p_clave;
 if not found then raise exception 'Este pendiente ya se resolvió.'; end if;
 if dueno is distinct from auth.uid() and not public.es_admin() then raise exception 'Solo quien tiene el pendiente puede pasarlo.' using errcode='42501'; end if;
 insert into public.pendientes_reasignados(clave,a_usuario,motivo,por) values(p_clave,p_a_usuario,btrim(p_motivo),auth.uid())
 on conflict (clave) do update set a_usuario=excluded.a_usuario,motivo=excluded.motivo,por=excluded.por,created_at=now();
end $$;

-- Administration: open items per person (Configuración › Mi bandeja).
create or replace function public.pendientes_tablero() returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if not public.es_admin() then raise exception 'Solo administración.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(x order by x->>'nombre'),'[]'::jsonb) from (
  select jsonb_build_object('usuario_id',t.usuario_id,'nombre',coalesce(p.nombre,'Sin responsable'),'total',count(*),
   'rojos',count(*) filter (where now()>t.vence_at),'vencidos_48',count(*) filter (where now()>t.vence_at+interval '48 hours')) x
  from private.pendientes_todos() t left join public.profiles p on p.id=t.usuario_id group by t.usuario_id,p.nombre) z);
end $$;

-- Worker (service role only): the 8:00 a. m. summary per person and the escalation list.
create or replace function public.pendientes_resumen_diario() returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare activo boolean:=now()>=private.cfg_fecha('pendientes_desde',20270105); jefe boolean:=now()>=private.cfg_fecha('pendientes_jefe_desde',20270112);
begin
 drop table if exists _t;
 create temp table _t on commit drop as select * from private.pendientes_todos();
 return jsonb_build_object('activo',activo,
  'personas',case when activo then (select coalesce(jsonb_agg(jsonb_build_object('email',p.email,'nombre',p.nombre,
    'items',(select jsonb_agg(jsonb_build_object('titulo',t.titulo,'sede',t.sede,'vence_at',t.vence_at,'estado',private.pendiente_estado(t.vence_at)) order by t.vence_at) from _t t where t.usuario_id=p.id))),'[]'::jsonb)
   from public.profiles p where p.email is not null and coalesce(p.activo,true) and exists(select 1 from _t t where t.usuario_id=p.id)) else '[]'::jsonb end,
  'escalar_a',case when jefe then (select valor#>>'{}' from public.config_parametros where clave='pendientes_escalar_a') end,
  'escalas',case when jefe then (select coalesce(jsonb_agg(jsonb_build_object('persona',coalesce(p.nombre,'Sin responsable'),'titulo',t.titulo,'sede',t.sede,
    'horas',floor(extract(epoch from now()-t.vence_at)/3600)) order by t.vence_at),'[]'::jsonb)
   from _t t left join public.profiles p on p.id=t.usuario_id where now()>t.vence_at+interval '48 hours') else '[]'::jsonb end);
end $$;

revoke all on function public.mis_pendientes(),public.pendiente_reasignar(text,uuid,text),public.pendientes_tablero(),public.pendientes_resumen_diario() from public,anon;
grant execute on function public.mis_pendientes(),public.pendiente_reasignar(text,uuid,text),public.pendientes_tablero() to authenticated;
grant execute on function public.pendientes_resumen_diario() to service_role;
revoke all on function private.pendientes_todos() from public,anon,authenticated;

select cron.unschedule('mi-bandeja-resumen') where exists(select 1 from cron.job where jobname='mi-bandeja-resumen');
select cron.schedule('mi-bandeja-resumen','3 13 * * *',$c$select net.http_post(url:='https://erp.ambarcouture.com/api/pendientes/procesar',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='erp_worker_secret')),body:='{}'::jsonb)$c$);
