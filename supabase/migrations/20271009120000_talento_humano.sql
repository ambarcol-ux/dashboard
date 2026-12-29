-- Talento humano (orden del dueño, 29/12/2026): se trae al ERP la parte de talento humano de Nexora, sobre lo que ya existía
-- (nomina_empleados, rrhh_ausencias, nomina_periodos/nomina_lineas, sedes). Solo cambios aditivos:
--  · marcación con QR de la sede + ubicación + celular vinculado (th_qr, th_dispositivos, th_marcaciones, th_intentos, th_jornadas),
--  · horarios (th_plantillas, th_horarios, th_horario_dias, th_cambios) y festivos (calculados en lib/talento/festivos.ts),
--  · horas extra detectadas y aprobadas (th_horas_extra); las novedades usan rrhh_ausencias (+ estado de la solicitud),
--  · pre-nómina legal con parámetros versionados (th_parametros, th_prenomina) que pasa a la liquidación de Nómina.
-- Las pantallas leen y escriben por /api/talento (cuenta de servicio, con el alcance de th_actor()). Reversible: drop de las tablas
-- th_* y de las columnas nuevas.

-- ── Columnas nuevas en lo existente ──
alter table public.sedes add column if not exists latitud numeric(9,6), add column if not exists longitud numeric(9,6),
 add column if not exists radio_m int not null default 80;
alter table public.sedes drop constraint if exists sedes_radio_m_check;
alter table public.sedes add constraint sedes_radio_m_check check (radio_m between 20 and 2000);

alter table public.nomina_empleados add column if not exists horas_semanales numeric(5,2),
 add column if not exists arl_clase text not null default 'I', add column if not exists salario_integral boolean not null default false,
 add column if not exists exigir_celular boolean not null default true;
alter table public.nomina_empleados drop constraint if exists nomina_empleados_arl_clase_check;
alter table public.nomina_empleados add constraint nomina_empleados_arl_clase_check check (arl_clase in ('I','II','III','IV','V'));
alter table public.nomina_empleados drop constraint if exists nomina_empleados_horas_semanales_check;
alter table public.nomina_empleados add constraint nomina_empleados_horas_semanales_check check (horas_semanales is null or (horas_semanales>0 and horas_semanales<=60));

-- Novedades: la empleada las pide desde su celular y la líder las aprueba. Lo ya registrado queda «aprobada».
alter table public.rrhh_ausencias add column if not exists estado text not null default 'aprobada',
 add column if not exists horas numeric(6,2), add column if not exists solicitada_por uuid references auth.users(id),
 add column if not exists decidido_por uuid references auth.users(id), add column if not exists decidido_at timestamptz,
 add column if not exists nota_decision text;
alter table public.rrhh_ausencias drop constraint if exists rrhh_ausencias_estado_check;
alter table public.rrhh_ausencias add constraint rrhh_ausencias_estado_check check (estado in ('pendiente','aprobada','rechazada','retirada'));
alter table public.rrhh_ausencias drop constraint if exists rrhh_ausencias_horas_check;
alter table public.rrhh_ausencias add constraint rrhh_ausencias_horas_check check (horas is null or (horas>0 and horas<=24));
-- Dos tipos más de Nexora (ausencia injustificada y suspensión: no remunerados). Superconjunto del anterior.
do $c$ declare n text;
begin
 select conname into n from pg_constraint where conrelid='public.rrhh_ausencias'::regclass and contype='c' and pg_get_constraintdef(oid) like '%licencia_no_remunerada%';
 if n is not null then execute format('alter table public.rrhh_ausencias drop constraint %I',n); end if;
end $c$;
alter table public.rrhh_ausencias add constraint rrhh_ausencias_tipo_check check (tipo in ('vacaciones','incapacidad_eps','incapacidad_arl',
 'licencia_maternidad','licencia_paternidad','luto','calamidad','permiso_remunerado','licencia_no_remunerada','ausencia_injustificada','suspension'));

-- ── Configuración (una fila) ──
create table if not exists public.th_config(
 id int primary key default 1 check (id=1),
 tolerancia_min int not null default 5 check (tolerancia_min between 0 and 120),
 precision_max_m int not null default 100 check (precision_max_m between 10 and 1000),
 exigir_celular boolean not null default true,
 exoneracion_114 boolean not null default false,
 horas_extra_min int not null default 15 check (horas_extra_min between 1 and 120),
 updated_at timestamptz not null default now());
insert into public.th_config(id) values (1) on conflict do nothing;

-- ── QR por sede (al rotar, el anterior deja de servir) ──
create table if not exists public.th_qr(
 id uuid primary key default gen_random_uuid(),
 sede_id uuid not null references public.sedes(id),
 codigo text not null unique check (codigo ~ '^[A-Za-z0-9_-]{12,64}$'),
 version int not null,
 creado_por uuid references auth.users(id),
 created_at timestamptz not null default now(),
 revocado_at timestamptz,
 unique(sede_id,version));
create unique index if not exists th_qr_vigente on public.th_qr(sede_id) where revocado_at is null;

-- ── Celulares vinculados ──
create table if not exists public.th_dispositivos(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 token_hash text not null unique,
 etiqueta text not null check (length(etiqueta) between 1 and 120),
 user_agent text,
 estado text not null default 'pendiente' check (estado in ('pendiente','activo','revocado')),
 aprobado_por uuid references auth.users(id),
 created_at timestamptz not null default now(),
 activado_at timestamptz, ultimo_uso_at timestamptz, revocado_at timestamptz, motivo_revocado text);
create index if not exists th_dispositivos_emp on public.th_dispositivos(empleado_id,estado);

-- ── Marcaciones (nunca se borran ni se editan: una corrección es otra marcación con motivo) ──
create table if not exists public.th_marcaciones(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 sede_id uuid not null references public.sedes(id),
 tipo text not null check (tipo in ('entrada','salida')),
 at timestamptz not null default now(),
 origen text not null check (origen in ('qr','manual')),
 estado text not null default 'aceptada' check (estado in ('aceptada','revisar')),
 lat numeric(9,6), lng numeric(9,6), precision_m int, distancia_m int,
 qr_id uuid references public.th_qr(id), dispositivo_id uuid references public.th_dispositivos(id),
 creado_por uuid references auth.users(id),
 motivo text check (motivo is null or length(motivo) between 5 and 300),
 corrige_id uuid references public.th_marcaciones(id),
 idem text not null unique,
 user_agent text,
 check (origen='qr' or (motivo is not null and creado_por is not null)));
create index if not exists th_marcaciones_emp on public.th_marcaciones(empleado_id,at desc);
create index if not exists th_marcaciones_at on public.th_marcaciones(at);

create table if not exists public.th_intentos(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid references public.nomina_empleados(id),
 usuario_id uuid references auth.users(id),
 sede_id uuid references public.sedes(id),
 motivo text not null,
 detalle jsonb,
 at timestamptz not null default now(),
 user_agent text);
create index if not exists th_intentos_at on public.th_intentos(at desc);

create table if not exists public.th_jornadas(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 sede_id uuid not null references public.sedes(id),
 entrada_id uuid not null unique references public.th_marcaciones(id),
 salida_id uuid unique references public.th_marcaciones(id),
 inicio timestamptz not null, fin timestamptz,
 estado text not null default 'abierta' check (estado in ('abierta','cerrada','revisar')),
 nota_revision text,
 created_at timestamptz not null default now(),
 check (fin is null or fin>inicio));
create unique index if not exists th_jornadas_una_abierta on public.th_jornadas(empleado_id) where estado='abierta';
create index if not exists th_jornadas_emp on public.th_jornadas(empleado_id,inicio desc);
create index if not exists th_jornadas_inicio on public.th_jornadas(inicio);

-- ── Horarios ──
create table if not exists public.th_plantillas(
 id uuid primary key default gen_random_uuid(),
 nombre text not null unique check (length(btrim(nombre)) between 2 and 60),
 inicio_min int not null check (inicio_min between 0 and 1439),
 fin_min int not null check (fin_min between 1 and 2879),
 descanso_min int not null default 0 check (descanso_min between 0 and 240),
 descanso_pagado boolean not null default false,
 activa boolean not null default true,
 created_at timestamptz not null default now(),
 check (fin_min>inicio_min and fin_min-inicio_min<=1440));

create table if not exists public.th_horarios(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 nombre text not null default 'Horario',
 ciclo_dias int not null default 7 check (ciclo_dias in (7,14)),
 ancla date not null,
 desde date not null,
 hasta date,
 creado_por uuid references auth.users(id),
 created_at timestamptz not null default now(),
 check (hasta is null or hasta>=desde));
create index if not exists th_horarios_emp on public.th_horarios(empleado_id,desde);
create table if not exists public.th_horario_dias(
 id uuid primary key default gen_random_uuid(),
 horario_id uuid not null references public.th_horarios(id) on delete cascade,
 dia int not null check (dia between 0 and 13),
 plantilla_id uuid not null references public.th_plantillas(id),
 sede_id uuid not null references public.sedes(id));
create index if not exists th_horario_dias_h on public.th_horario_dias(horario_id,dia);

-- Cambio puntual de un día: reemplaza al horario ese día (otro turno u otra sede, o descanso).
create table if not exists public.th_cambios(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 fecha date not null,
 tipo text not null check (tipo in ('turno','descanso')),
 plantilla_id uuid references public.th_plantillas(id),
 sede_id uuid references public.sedes(id),
 nota text check (nota is null or length(nota)<=300),
 creado_por uuid references auth.users(id),
 created_at timestamptz not null default now(),
 anulado_at timestamptz,
 check (tipo='descanso' or (plantilla_id is not null and sede_id is not null)));
create index if not exists th_cambios_emp on public.th_cambios(empleado_id,fecha) where anulado_at is null;

-- ── Horas extra (la decisión nunca cambia el tiempo registrado: solo cuánto se paga como extra) ──
create table if not exists public.th_horas_extra(
 id uuid primary key default gen_random_uuid(),
 empleado_id uuid not null references public.nomina_empleados(id),
 jornada_id uuid unique references public.th_jornadas(id),
 fecha date not null,
 detectados int not null check (detectados>=0),
 aprobados int check (aprobados is null or aprobados>=0),
 nota_empleado text check (nota_empleado is null or length(nota_empleado)<=300),
 estado text not null default 'pendiente' check (estado in ('pendiente','aprobada','rechazada','cancelada')),
 decidido_por uuid references auth.users(id), decidido_at timestamptz,
 nota_decision text check (nota_decision is null or length(nota_decision)<=300),
 created_at timestamptz not null default now(),
 check (aprobados is null or aprobados<=detectados));
create index if not exists th_horas_extra_emp on public.th_horas_extra(empleado_id,fecha);

-- ── Parámetros laborales con norma y vigencia (la contadora los valida) ──
create table if not exists public.th_parametros(
 id uuid primary key default gen_random_uuid(),
 clave text not null check (clave ~ '^[A-Z_]{2,40}$'),
 valor numeric(16,4) not null,
 unidad text not null check (unidad in ('COP','PERCENT','HOURS','MINUTES','TIME_OF_DAY','DAYS','COUNT')),
 desde date not null, hasta date,
 norma text not null, fuente_url text, notas text,
 verificado_at date, verificado_por uuid references auth.users(id),
 created_at timestamptz not null default now(),
 unique(clave,desde),
 check (hasta is null or hasta>=desde));

-- ── Pre-nómina por período de Nómina (estimación con su explicación; «Pasar a la liquidación» llena nomina_lineas) ──
create table if not exists public.th_prenomina(
 id uuid primary key default gen_random_uuid(),
 periodo_id uuid not null references public.nomina_periodos(id) on delete cascade,
 empleado_id uuid not null references public.nomina_empleados(id),
 bloqueado boolean not null,
 devengado numeric(14,2) not null default 0, deducciones numeric(14,2) not null default 0,
 neto numeric(14,2) not null default 0, costo_empleador numeric(14,2) not null default 0,
 dias_pagados int not null default 0,
 conceptos jsonb not null default '[]', advertencias jsonb not null default '[]', minutos jsonb, snapshot jsonb,
 calculado_por uuid references auth.users(id), calculado_at timestamptz not null default now(),
 unique(periodo_id,empleado_id));

-- ── Seguridad: todo por /api/talento (cuenta de servicio). Contabilidad y administración también leen directo. ──
alter table public.th_config enable row level security;
alter table public.th_qr enable row level security;
alter table public.th_dispositivos enable row level security;
alter table public.th_marcaciones enable row level security;
alter table public.th_intentos enable row level security;
alter table public.th_jornadas enable row level security;
alter table public.th_plantillas enable row level security;
alter table public.th_horarios enable row level security;
alter table public.th_horario_dias enable row level security;
alter table public.th_cambios enable row level security;
alter table public.th_horas_extra enable row level security;
alter table public.th_parametros enable row level security;
alter table public.th_prenomina enable row level security;
do $p$ declare t text;
begin
 foreach t in array array['th_config','th_qr','th_dispositivos','th_marcaciones','th_intentos','th_jornadas','th_plantillas','th_horarios','th_horario_dias','th_cambios','th_horas_extra','th_parametros','th_prenomina'] loop
  execute format('drop policy if exists %I on public.%I',t||'_ver',t);
  execute format('create policy %I on public.%I for select to authenticated using (private.es_finanzas())',t||'_ver',t);
 end loop;
end $p$;

-- Historial (Configuración › Historial y auditoría) de lo que cambia cómo se trabaja o se paga.
do $h$ declare t text;
begin
 foreach t in array array['th_config','th_qr','th_dispositivos','th_plantillas','th_horarios','th_horario_dias','th_cambios','th_horas_extra','th_parametros'] loop
  execute format('drop trigger if exists %I on public.%I',t||'_historial',t);
  execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.config_historial()',t||'_historial',t);
 end loop;
end $h$;

-- ── Permiso nuevo: gestionar la asistencia de su sede (autogestión de la líder y del franquiciado) ──
insert into public.permisos(codigo,modulo,accion,descripcion,solo_admin,orden)
values ('asistencia.gestionar','Recursos humanos','Gestionar asistencia','Asistencia de su sede: celulares, QR, horarios, horas extra, permisos y correcciones de marcación',false,
 coalesce((select max(orden) from public.permisos),0)+1)
on conflict (codigo) do nothing;
insert into public.roles_permisos(rol_id,permiso,activo)
select r, p, true from (values ('asesora_lider','asistencia.gestionar'),('franquiciado','asistencia.gestionar'),('asesora_lider','panel.horarios')) v(r,p)
where exists(select 1 from public.roles where id=v.r)
 and not exists(select 1 from public.roles_permisos x where x.rol_id=v.r and x.permiso=v.p);
update public.roles_permisos set activo=true where (rol_id,permiso) in (('asesora_lider','asistencia.gestionar'),('franquiciado','asistencia.gestionar'),('asesora_lider','panel.horarios')) and not activo;

-- ── Quién es el usuario para Talento humano: finanzas (todas las sedes), gestor (sus sedes) y su ficha de empleada ──
create or replace function public.th_actor() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'usuario_id',auth.uid(),
  'finanzas',private.es_finanzas(),
  'gestiona',private.es_finanzas() or private.tiene_permiso('asistencia.gestionar'),
  'sedes',case when private.es_finanzas() then null else to_jsonb(coalesce(private.sedes_usuario(auth.uid()),'{}'::uuid[])) end,
  'empleado',(select jsonb_build_object('id',e.id,'nombre',e.nombre,'sede_id',e.sede_id,'exigir_celular',e.exigir_celular)
   from public.nomina_empleados e where e.usuario_id=auth.uid() and e.activo and e.terminado_fecha is null order by e.created_at limit 1))
 where auth.uid() is not null;
$$;
revoke all on function public.th_actor() from public, anon;
grant execute on function public.th_actor() to authenticated;

-- ── Marcación atómica (solo la cuenta de servicio): una a la vez por empleada, idempotente, jornada olvidada a revisión ──
create or replace function public.th_registrar_marcacion(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare emp uuid:=(p->>'empleado_id')::uuid; sede uuid:=(p->>'sede_id')::uuid; ahora timestamptz:=now(); prev public.th_marcaciones;
 ult timestamptz; abierta public.th_jornadas; olvidada boolean:=false; m public.th_marcaciones; revisar boolean:=coalesce((p->>'revisar')::boolean,false);
begin
 perform pg_advisory_xact_lock(hashtext('th:'||emp::text));
 select * into prev from public.th_marcaciones where idem=p->>'idem';
 if prev.id is not null then
  if prev.empleado_id<>emp then return jsonb_build_object('ok',false,'motivo','OTRO'); end if;
  return jsonb_build_object('ok',true,'tipo',prev.tipo,'at',prev.at,'repetida',true);
 end if;
 select max(at) into ult from public.th_marcaciones where empleado_id=emp;
 if ult is not null and ahora-ult<interval '60 seconds' then return jsonb_build_object('ok',false,'motivo','DUPLICADA'); end if;
 select * into abierta from public.th_jornadas where empleado_id=emp and estado='abierta';
 if abierta.id is not null and ahora-abierta.inicio>interval '16 hours' then
  update public.th_jornadas set estado='revisar',nota_revision='Sin salida registrada después de 16 h' where id=abierta.id;
  abierta:=null; olvidada:=true;
 end if;
 insert into public.th_marcaciones(empleado_id,sede_id,tipo,at,origen,estado,lat,lng,precision_m,distancia_m,qr_id,dispositivo_id,idem,user_agent)
 values (emp,sede,case when abierta.id is null then 'entrada' else 'salida' end,ahora,'qr',
  case when revisar or (abierta.id is not null and abierta.sede_id<>sede) then 'revisar' else 'aceptada' end,
  (p->>'lat')::numeric,(p->>'lng')::numeric,(p->>'precision_m')::int,(p->>'distancia_m')::int,nullif(p->>'qr_id','')::uuid,nullif(p->>'dispositivo_id','')::uuid,
  p->>'idem',left(p->>'user_agent',300)) returning * into m;
 if nullif(p->>'dispositivo_id','') is not null then update public.th_dispositivos set ultimo_uso_at=ahora where id=(p->>'dispositivo_id')::uuid; end if;
 if abierta.id is null then
  insert into public.th_jornadas(empleado_id,sede_id,entrada_id,inicio) values (emp,sede,m.id,ahora);
  return jsonb_build_object('ok',true,'tipo','entrada','at',ahora,'revisar',m.estado='revisar','olvidada',olvidada);
 end if;
 update public.th_jornadas set salida_id=m.id,fin=ahora,estado='cerrada' where id=abierta.id;
 return jsonb_build_object('ok',true,'tipo','salida','at',ahora,'revisar',m.estado='revisar','inicio',abierta.inicio,'jornada_id',abierta.id,
  'minutos',round(extract(epoch from ahora-abierta.inicio)/60));
end $$;
revoke all on function public.th_registrar_marcacion(jsonb) from public, anon, authenticated;
grant execute on function public.th_registrar_marcacion(jsonb) to service_role;

-- ── Parámetros laborales de Colombia (los mismos de Nexora, con norma y fuente; verificado_at queda vacío hasta que la contadora los valide) ──
insert into public.th_parametros(clave,valor,unidad,desde,hasta,norma,fuente_url,notas) values
('SMMLV',1423500,'COP','2025-01-01','2025-12-31','Decreto 1572 de 2024','https://www.mintrabajo.gov.co',null),
('SMMLV',1750905,'COP','2026-01-01',null,'Decreto 0159 de 2026 (fijación transitoria; el Decreto 1469 de 2025 fue suspendido por el Consejo de Estado)','https://www.cancilleria.gov.co/normograma/compilacion/docs/decreto_0159_2026.htm','Valor transitorio mientras el Consejo de Estado decide la nulidad del Decreto 1469 de 2025. Si la sentencia cambia el valor, cargar una nueva versión.'),
('AUX_TRANSPORTE',200000,'COP','2025-01-01','2025-12-31','Decreto 1573 de 2024','https://www.mintrabajo.gov.co',null),
('AUX_TRANSPORTE',249095,'COP','2026-01-01',null,'Decreto 1470 de 2025','https://www.mintrabajo.gov.co','Se paga en proporción a los días trabajados; no se paga en vacaciones, incapacidades ni licencias.'),
('AUX_TRANSPORTE_TOPE_SMMLV',2,'COUNT','2025-01-01',null,'Ley 15 de 1959 y decreto anual de auxilio de transporte (hasta dos SMMLV)','https://www.mintrabajo.gov.co',null),
('JORNADA_MAX_SEMANAL',44,'HOURS','2025-07-15','2026-07-14','Ley 2101 de 2021, art. 3 (reducción gradual)','http://www.secretariasenado.gov.co/senado/basedoc/ley_2101_2021.html',null),
('JORNADA_MAX_SEMANAL',42,'HOURS','2026-07-15',null,'Ley 2101 de 2021, art. 3 (reducción gradual)','http://www.secretariasenado.gov.co/senado/basedoc/ley_2101_2021.html',null),
('NOCTURNA_INICIO',1260,'TIME_OF_DAY','2025-01-01','2025-12-24','Código Sustantivo del Trabajo, art. 160 (antes de la Ley 2466 de 2025)','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('NOCTURNA_INICIO',1140,'TIME_OF_DAY','2025-12-25',null,'Ley 2466 de 2025 (modifica el art. 160 del CST; rige seis meses después de su promulgación)','http://www.secretariasenado.gov.co/senado/basedoc/ley_2466_2025.html','Algunas fuentes citan el 26 de diciembre de 2025 como primer día; validar la fecha exacta.'),
('NOCTURNA_FIN',360,'TIME_OF_DAY','2025-01-01',null,'Código Sustantivo del Trabajo, art. 160','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('RECARGO_NOCTURNO',35,'PERCENT','2025-01-01',null,'Código Sustantivo del Trabajo, art. 168 num. 1','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('HE_DIURNA',25,'PERCENT','2025-01-01',null,'Código Sustantivo del Trabajo, art. 168 num. 2','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html','Los recargos del art. 168 no se acumulan entre sí; sí se acumulan con el dominical/festivo (art. 179).'),
('HE_NOCTURNA',75,'PERCENT','2025-01-01',null,'Código Sustantivo del Trabajo, art. 168 num. 3','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('RECARGO_DOMINICAL_FESTIVO',75,'PERCENT','2025-01-01','2025-06-30','Código Sustantivo del Trabajo, art. 179 (antes de la Ley 2466 de 2025)','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('RECARGO_DOMINICAL_FESTIVO',80,'PERCENT','2025-07-01','2026-06-30','Ley 2466 de 2025 (modifica el art. 179 del CST; aumento gradual)','http://www.secretariasenado.gov.co/senado/basedoc/ley_2466_2025.html',null),
('RECARGO_DOMINICAL_FESTIVO',90,'PERCENT','2026-07-01','2027-06-30','Ley 2466 de 2025 (modifica el art. 179 del CST; aumento gradual)','http://www.secretariasenado.gov.co/senado/basedoc/ley_2466_2025.html',null),
('RECARGO_DOMINICAL_FESTIVO',100,'PERCENT','2027-07-01',null,'Ley 2466 de 2025 (modifica el art. 179 del CST; aumento gradual)','http://www.secretariasenado.gov.co/senado/basedoc/ley_2466_2025.html',null),
('SALUD_EMPLEADO',4,'PERCENT','2025-01-01',null,'Ley 1122 de 2007, art. 10 (cotización total 12,5 %)','http://www.secretariasenado.gov.co/senado/basedoc/ley_1122_2007.html',null),
('SALUD_EMPLEADOR',8.5,'PERCENT','2025-01-01',null,'Ley 1122 de 2007, art. 10 (cotización total 12,5 %)','http://www.secretariasenado.gov.co/senado/basedoc/ley_1122_2007.html','Exonerado para trabajadores que devenguen menos de 10 SMMLV si el empleador cumple el art. 114-1 del E.T.'),
('PENSION_EMPLEADO',4,'PERCENT','2025-01-01',null,'Ley 100 de 1993, art. 20 (modificado por la Ley 797 de 2003; cotización total 16 %)','http://www.secretariasenado.gov.co/senado/basedoc/ley_0100_1993.html','No incluye el aporte al Fondo de Solidaridad Pensional (desde 4 SMMLV); el ERP lo advierte sin calcularlo.'),
('PENSION_EMPLEADOR',12,'PERCENT','2025-01-01',null,'Ley 100 de 1993, art. 20 (modificado por la Ley 797 de 2003; cotización total 16 %)','http://www.secretariasenado.gov.co/senado/basedoc/ley_0100_1993.html',null),
('FONDO_SOLIDARIDAD_DESDE_SMMLV',4,'COUNT','2025-01-01',null,'Ley 100 de 1993, art. 27 (modificado por la Ley 797 de 2003, art. 8)','http://www.secretariasenado.gov.co/senado/basedoc/ley_0100_1993.html','Desde este ingreso el trabajador aporta 1 % adicional (más en ingresos superiores). El ERP solo lo advierte.'),
('ARL_CLASE_I',0.522,'PERCENT','2025-01-01',null,'Decreto 1772 de 1994, art. 13 (compilado en el Decreto 1072 de 2015); tarifa inicial de la clase','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8803','La ARL puede fijar una tarifa distinta dentro del rango de la clase; usar la de la póliza si se conoce.'),
('ARL_CLASE_II',1.044,'PERCENT','2025-01-01',null,'Decreto 1772 de 1994, art. 13 (compilado en el Decreto 1072 de 2015); tarifa inicial de la clase','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8803','La ARL puede fijar una tarifa distinta dentro del rango de la clase; usar la de la póliza si se conoce.'),
('ARL_CLASE_III',2.436,'PERCENT','2025-01-01',null,'Decreto 1772 de 1994, art. 13 (compilado en el Decreto 1072 de 2015); tarifa inicial de la clase','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8803','La ARL puede fijar una tarifa distinta dentro del rango de la clase; usar la de la póliza si se conoce.'),
('ARL_CLASE_IV',4.35,'PERCENT','2025-01-01',null,'Decreto 1772 de 1994, art. 13 (compilado en el Decreto 1072 de 2015); tarifa inicial de la clase','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8803','La ARL puede fijar una tarifa distinta dentro del rango de la clase; usar la de la póliza si se conoce.'),
('ARL_CLASE_V',6.96,'PERCENT','2025-01-01',null,'Decreto 1772 de 1994, art. 13 (compilado en el Decreto 1072 de 2015); tarifa inicial de la clase','https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8803','La ARL puede fijar una tarifa distinta dentro del rango de la clase; usar la de la póliza si se conoce.'),
('CAJA_COMPENSACION',4,'PERCENT','2025-01-01',null,'Ley 21 de 1982, art. 12','http://www.secretariasenado.gov.co/senado/basedoc/ley_0021_1982.html',null),
('ICBF',3,'PERCENT','2025-01-01',null,'Ley 89 de 1988, art. 1','http://www.secretariasenado.gov.co/senado/basedoc/ley_0089_1988.html','Exonerado con el art. 114-1 del E.T. para trabajadores que devenguen menos de 10 SMMLV.'),
('SENA',2,'PERCENT','2025-01-01',null,'Ley 21 de 1982, art. 12','http://www.secretariasenado.gov.co/senado/basedoc/ley_0021_1982.html','Exonerado con el art. 114-1 del E.T. para trabajadores que devenguen menos de 10 SMMLV.'),
('EXONERACION_TOPE_SMMLV',10,'COUNT','2025-01-01',null,'Estatuto Tributario, art. 114-1','http://www.secretariasenado.gov.co/senado/basedoc/estatuto_tributario.html','Aplica a sociedades y personas jurídicas declarantes de renta (y personas naturales con dos o más empleados). La empresa lo indica en Configuración.'),
('CESANTIAS_DIAS_ANIO',30,'DAYS','2025-01-01',null,'Código Sustantivo del Trabajo, art. 249','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('INT_CESANTIAS',12,'PERCENT','2025-01-01',null,'Ley 52 de 1975, art. 1','http://www.secretariasenado.gov.co/senado/basedoc/ley_0052_1975.html',null),
('PRIMA_DIAS_ANIO',30,'DAYS','2025-01-01',null,'Código Sustantivo del Trabajo, art. 306','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null),
('VACACIONES_DIAS_ANIO',15,'DAYS','2025-01-01',null,'Código Sustantivo del Trabajo, art. 186 (15 días hábiles por año)','http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo.html',null)
on conflict (clave,desde) do nothing;
