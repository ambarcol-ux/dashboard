-- Recursos humanos › Contratos laborales y Vacaciones e incapacidades, on top of the Nómina employees (public.nomina_empleados).
-- Contract type, dates, trial period, signed contract file, extensions, amendments and termination; absences (vacations,
-- sick leave, licences) with their support file, which Nómina uses to discount unpaid days. Alerts for contracts ending within
-- 45 days and trial periods ending within 15 days. Only administration and accounting (private.es_finanzas). Files live in the
-- private bucket documentos_rrhh with no storage policies: they are uploaded and opened only through /api/rrhh/documento.
-- Reversión:
--   delete from public.roles_permisos where permiso in ('panel.contratos_laborales','panel.ausencias');
--   delete from public.permisos where codigo in ('panel.contratos_laborales','panel.ausencias');
--   drop function public.rrhh_puede(), public.rrhh_contrato_guardar(uuid,jsonb), public.rrhh_contrato_evento(uuid,jsonb),
--    public.rrhh_ausencia_guardar(jsonb), public.rrhh_ausencia_anular(uuid,text), public.rrhh_alertas(), private.rrhh_ruta_ok(uuid,text);
--   drop table public.rrhh_ausencias, public.rrhh_contrato_eventos;
--   alter table public.nomina_empleados drop column tipo_contrato, drop column contrato_inicio, drop column contrato_fin,
--    drop column periodo_prueba_fin, drop column contrato_path, drop column terminado_fecha, drop column terminado_motivo;
--   delete from storage.buckets where id='documentos_rrhh' (only once it is empty).

alter table public.nomina_empleados
 add column if not exists tipo_contrato text check (tipo_contrato in ('termino_fijo','indefinido','obra_labor','aprendizaje','prestacion_servicios')),
 add column if not exists contrato_inicio date,
 add column if not exists contrato_fin date,
 add column if not exists periodo_prueba_fin date,
 add column if not exists contrato_path text,
 add column if not exists terminado_fecha date,
 add column if not exists terminado_motivo text check (terminado_motivo is null or length(terminado_motivo)<=300);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('documentos_rrhh','documentos_rrhh',false,15728640,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create table if not exists public.rrhh_contrato_eventos(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 tipo text not null check (tipo in ('inicio','prorroga','otrosi','terminacion')),
 fecha date not null,
 fin_nuevo date,
 descripcion text check (descripcion is null or length(descripcion)<=500),
 archivo_path text,
 creado_por uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists rrhh_contrato_eventos_empleado on public.rrhh_contrato_eventos(empleado_id,fecha);

create table if not exists public.rrhh_ausencias(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 tipo text not null check (tipo in ('vacaciones','incapacidad_eps','incapacidad_arl','licencia_maternidad','licencia_paternidad','luto','calamidad','permiso_remunerado','licencia_no_remunerada')),
 desde date not null,
 hasta date not null,
 dias_habiles int check (dias_habiles is null or dias_habiles between 0 and 366),
 remunerada boolean not null,
 entidad text check (entidad is null or length(entidad)<=120),
 soporte_path text,
 nota text check (nota is null or length(nota)<=300),
 anulado_at timestamptz,
 anulado_por uuid references public.profiles(id) on delete set null,
 anulado_motivo text,
 creado_por uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (hasta>=desde and hasta<=desde+400)
);
create index if not exists rrhh_ausencias_empleado on public.rrhh_ausencias(empleado_id,desde) where anulado_at is null;

create trigger rrhh_contrato_eventos_historial after insert or update or delete on public.rrhh_contrato_eventos for each row execute function private.config_historial();
create trigger rrhh_ausencias_historial after insert or update or delete on public.rrhh_ausencias for each row execute function private.config_historial();

alter table public.rrhh_contrato_eventos enable row level security;
alter table public.rrhh_ausencias enable row level security;
create policy rrhh_contrato_eventos_ver on public.rrhh_contrato_eventos for select to authenticated using (private.es_finanzas());
create policy rrhh_ausencias_ver on public.rrhh_ausencias for select to authenticated using (private.es_finanzas());
revoke insert,update,delete on public.rrhh_contrato_eventos, public.rrhh_ausencias from anon, authenticated;

insert into public.permisos(codigo,modulo,accion,descripcion,solo_admin,orden) values
 ('panel.contratos_laborales','Recursos humanos','Ver y gestionar contratos laborales','Tipo, fechas, periodo de prueba, prórrogas, otrosíes y terminación de los contratos',false,91),
 ('panel.ausencias','Recursos humanos','Ver y registrar vacaciones e incapacidades','Vacaciones, incapacidades y licencias de las empleadas, con su soporte',false,92)
on conflict (codigo) do nothing;
insert into public.roles_permisos(rol_id,permiso) values ('contabilidad','panel.contratos_laborales'),('contabilidad','panel.ausencias') on conflict do nothing;

create or replace function public.rrhh_puede() returns boolean
language sql stable security definer set search_path='' as $$ select private.es_finanzas(); $$;

-- A file path is valid when it belongs to that employee's folder and was really uploaded.
create or replace function private.rrhh_ruta_ok(p_emp uuid,p_path text) returns boolean
language sql stable security definer set search_path='' as $$
 select p_path is null or (split_part(p_path,'/',1)=p_emp::text and exists(select 1 from storage.objects where bucket_id='documentos_rrhh' and name=p_path));
$$;

create or replace function public.rrhh_contrato_guardar(p_empleado uuid,p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare e public.nomina_empleados; t text:=nullif(p->>'tipo_contrato',''); ini date:=nullif(p->>'contrato_inicio','')::date;
 fin date:=nullif(p->>'contrato_fin','')::date; prueba date:=nullif(p->>'periodo_prueba_fin','')::date; ruta text:=nullif(btrim(coalesce(p->>'contrato_path','')),'');
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan los contratos laborales.' using errcode='42501'; end if;
 select * into e from public.nomina_empleados where id=p_empleado for update;
 if e.id is null then raise exception 'Empleada no encontrada.'; end if;
 if e.terminado_fecha is not null then raise exception 'Este contrato ya está terminado.'; end if;
 if t is null or ini is null then raise exception 'Elige el tipo de contrato y la fecha de inicio.'; end if;
 if t='indefinido' then fin:=null; end if;
 if t in ('termino_fijo','aprendizaje','prestacion_servicios') and fin is null then raise exception 'Este tipo de contrato necesita fecha de fin.'; end if;
 if fin is not null and fin<ini then raise exception 'La fecha de fin no puede ser antes del inicio.'; end if;
 if prueba is not null and (prueba<ini or prueba>(ini+interval '2 months')::date) then raise exception 'El periodo de prueba va desde el inicio y dura máximo 2 meses.'; end if;
 if not private.rrhh_ruta_ok(p_empleado,ruta) then raise exception 'El archivo del contrato no es válido.'; end if;
 update public.nomina_empleados set tipo_contrato=t,contrato_inicio=ini,contrato_fin=fin,periodo_prueba_fin=prueba,
  contrato_path=coalesce(ruta,contrato_path),fecha_ingreso=coalesce(fecha_ingreso,ini),updated_at=now() where id=p_empleado;
 if not exists(select 1 from public.rrhh_contrato_eventos where empleado_id=p_empleado and tipo='inicio') then
  insert into public.rrhh_contrato_eventos(empleado_id,tipo,fecha,fin_nuevo,descripcion,archivo_path,creado_por)
  values (p_empleado,'inicio',ini,fin,'Contrato registrado en el ERP',ruta,auth.uid());
 end if;
end $$;

-- Extension (new end date), amendment (otrosí) or termination of a contract.
create or replace function public.rrhh_contrato_evento(p_empleado uuid,p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare e public.nomina_empleados; t text:=p->>'tipo'; f date:=nullif(p->>'fecha','')::date; nuevo date:=nullif(p->>'fin_nuevo','')::date;
 d text:=nullif(btrim(coalesce(p->>'descripcion','')),''); ruta text:=nullif(btrim(coalesce(p->>'archivo_path','')),''); v_id uuid;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan los contratos laborales.' using errcode='42501'; end if;
 select * into e from public.nomina_empleados where id=p_empleado for update;
 if e.id is null then raise exception 'Empleada no encontrada.'; end if;
 if e.tipo_contrato is null then raise exception 'Primero registra el contrato.'; end if;
 if e.terminado_fecha is not null then raise exception 'Este contrato ya está terminado.'; end if;
 if t not in ('prorroga','otrosi','terminacion') or f is null then raise exception 'Revisa el tipo y la fecha.'; end if;
 if not private.rrhh_ruta_ok(p_empleado,ruta) then raise exception 'El archivo no es válido.'; end if;
 if t='prorroga' then
  if e.contrato_fin is null then raise exception 'Este contrato no tiene fecha de fin: no se prorroga.'; end if;
  if nuevo is null or nuevo<=e.contrato_fin then raise exception 'La nueva fecha de fin debe ser después de la actual (%).', to_char(e.contrato_fin,'DD/MM/YYYY'); end if;
  update public.nomina_empleados set contrato_fin=nuevo,updated_at=now() where id=p_empleado;
 elsif t='otrosi' then
  if d is null or length(d)<5 then raise exception 'Describe qué cambia el otrosí.'; end if;
  nuevo:=null;
 else
  if d is null or length(d)<5 then raise exception 'Escribe el motivo de la terminación.'; end if;
  if f<e.contrato_inicio then raise exception 'La terminación no puede ser antes del inicio del contrato.'; end if;
  update public.nomina_empleados set terminado_fecha=f,terminado_motivo=left(d,300),activo=false,updated_at=now() where id=p_empleado;
  nuevo:=null;
 end if;
 insert into public.rrhh_contrato_eventos(empleado_id,tipo,fecha,fin_nuevo,descripcion,archivo_path,creado_por)
 values (p_empleado,t,f,nuevo,d,ruta,auth.uid()) returning id into v_id;
 return v_id;
end $$;

create or replace function public.rrhh_ausencia_guardar(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p->>'id','')::uuid; emp uuid:=(p->>'empleado_id')::uuid; t text:=p->>'tipo'; d0 date:=nullif(p->>'desde','')::date; d1 date:=nullif(p->>'hasta','')::date;
 hab int:=nullif(p->>'dias_habiles','')::int; ruta text:=nullif(btrim(coalesce(p->>'soporte_path','')),''); old public.rrhh_ausencias;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad registran vacaciones e incapacidades.' using errcode='42501'; end if;
 if not exists(select 1 from public.nomina_empleados where id=emp) then raise exception 'Empleada no encontrada.'; end if;
 if t is null or d0 is null or d1 is null or d1<d0 then raise exception 'Revisa el tipo y las fechas.'; end if;
 if t='vacaciones' and coalesce(hab,0)<=0 then raise exception 'Escribe cuántos días hábiles de vacaciones toma.'; end if;
 if t<>'vacaciones' then hab:=null; end if;
 if not private.rrhh_ruta_ok(emp,ruta) then raise exception 'El soporte no es válido.'; end if;
 if exists(select 1 from public.rrhh_ausencias a where a.empleado_id=emp and a.anulado_at is null and a.id is distinct from v_id and a.desde<=d1 and a.hasta>=d0) then
  raise exception 'Esas fechas se cruzan con otra ausencia registrada de la misma empleada.';
 end if;
 if v_id is null then
  insert into public.rrhh_ausencias(empleado_id,tipo,desde,hasta,dias_habiles,remunerada,entidad,soporte_path,nota,creado_por)
  values (emp,t,d0,d1,hab,t<>'licencia_no_remunerada',nullif(btrim(coalesce(p->>'entidad','')),''),ruta,nullif(btrim(coalesce(p->>'nota','')),''),auth.uid()) returning id into v_id;
 else
  select * into old from public.rrhh_ausencias where id=v_id for update;
  if old.id is null or old.anulado_at is not null then raise exception 'Ausencia no encontrada.'; end if;
  update public.rrhh_ausencias set empleado_id=emp,tipo=t,desde=d0,hasta=d1,dias_habiles=hab,remunerada=t<>'licencia_no_remunerada',
   entidad=nullif(btrim(coalesce(p->>'entidad','')),''),soporte_path=coalesce(ruta,soporte_path),nota=nullif(btrim(coalesce(p->>'nota','')),''),updated_at=now() where id=v_id;
 end if;
 return v_id;
end $$;

create or replace function public.rrhh_ausencia_anular(p_id uuid,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad registran vacaciones e incapacidades.' using errcode='42501'; end if;
 if length(btrim(coalesce(p_motivo,'')))<5 then raise exception 'Escribe por qué se anula.'; end if;
 update public.rrhh_ausencias set anulado_at=now(),anulado_por=auth.uid(),anulado_motivo=left(btrim(p_motivo),300),updated_at=now() where id=p_id and anulado_at is null;
 if not found then raise exception 'Ausencia no encontrada.'; end if;
end $$;

-- Contracts ending within 45 days (or already past their end without being extended or terminated) and trial periods ending within 15 days.
create or replace function public.rrhh_alertas() returns table(empleado_id uuid,nombre text,sede text,tipo text,fecha date,dias int)
language sql stable security definer set search_path='' as $$
 with hoy as (select (now() at time zone 'America/Bogota')::date d)
 select e.id,e.nombre,s.nombre,'contrato_fin',e.contrato_fin,(e.contrato_fin-hoy.d)::int
 from public.nomina_empleados e join public.sedes s on s.id=e.sede_id, hoy
 where private.es_finanzas() and e.activo and e.terminado_fecha is null and e.contrato_fin is not null and e.contrato_fin<=hoy.d+45
 union all
 select e.id,e.nombre,s.nombre,'periodo_prueba',e.periodo_prueba_fin,(e.periodo_prueba_fin-hoy.d)::int
 from public.nomina_empleados e join public.sedes s on s.id=e.sede_id, hoy
 where private.es_finanzas() and e.activo and e.terminado_fecha is null and e.periodo_prueba_fin between hoy.d and hoy.d+15
 order by 6;
$$;

revoke all on function public.rrhh_puede(), public.rrhh_contrato_guardar(uuid,jsonb), public.rrhh_contrato_evento(uuid,jsonb), public.rrhh_ausencia_guardar(jsonb),
 public.rrhh_ausencia_anular(uuid,text), public.rrhh_alertas(), private.rrhh_ruta_ok(uuid,text) from public, anon;
grant execute on function public.rrhh_puede(), public.rrhh_contrato_guardar(uuid,jsonb), public.rrhh_contrato_evento(uuid,jsonb), public.rrhh_ausencia_guardar(jsonb),
 public.rrhh_ausencia_anular(uuid,text), public.rrhh_alertas() to authenticated;
