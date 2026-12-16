-- Recursos humanos › Nómina: employees' payroll in the same format as the owner's spreadsheet (salary, days worked,
-- transport allowance, provisions, health and pension deductions, net pay). Monthly or fortnightly. Only administration
-- and accounting (private.es_finanzas). Paying an approved payroll records one expense per store in Cierres de caja
-- (category «Nómina / anticipos», origin «nomina», origin id = one payroll line of that store) with its receipt, reusing private.registrar_movimiento_caja.
-- Amounts are calculated in lib/nomina.ts; the server checks that every line adds up before storing it.
-- Reversión:
--   delete from public.roles_permisos where permiso='panel.nomina'; delete from public.permisos where codigo='panel.nomina';
--   delete from public.config_parametros where clave in ('nomina_smmlv','nomina_auxilio_transporte');
--   drop function public.nomina_empleado_guardar(jsonb), public.nomina_periodo_crear(text,text), public.nomina_lineas_guardar(uuid,jsonb),
--    public.nomina_periodo_estado(uuid,text), public.nomina_pagar(uuid,jsonb), public.nomina_dias_asistencia(date,date),
--    public.nomina_sedes_pago(uuid), private.nomina_periodo_guardia();
--   drop table public.nomina_lineas, public.nomina_periodos, public.nomina_empleados;
--   alter table public.caja_movimientos drop constraint caja_movimientos_origen_check, add constraint caja_movimientos_origen_check check (origen = any (array['pago','deposito','devolucion','pago_fijo','plan_ahorro','gasto','entre_sedes_salida','entre_sedes_entrada','prestamo_socio_entrada','prestamo_socio_salida','venta_abono','pago_proveedor']));

create table if not exists public.nomina_empleados(
 id uuid primary key default gen_random_uuid(),
 usuario_id uuid references public.profiles(id) on delete set null,
 nombre text not null check (length(btrim(nombre)) between 2 and 120),
 documento text not null check (length(btrim(documento)) between 3 and 20),
 cargo text not null default 'Asesora' check (length(btrim(cargo)) between 2 and 80),
 sede_id uuid not null references public.sedes(id),
 sueldo_basico numeric not null check (sueldo_basico>0 and sueldo_basico<1000000000),
 -- null = automatic (only when the salary is up to 2 minimum wages); true/false forces it.
 auxilio_transporte boolean,
 fecha_ingreso date,
 activo boolean not null default true,
 notas text check (notas is null or length(notas)<=300),
 creado_por uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists nomina_empleados_documento on public.nomina_empleados(btrim(documento));

create table if not exists public.nomina_periodos(
 id uuid primary key default gen_random_uuid(),
 mes text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 tipo text not null check (tipo in ('mensual','quincena1','quincena2')),
 desde date not null,
 hasta date not null,
 smmlv numeric not null check (smmlv>0),
 auxilio_transporte numeric not null check (auxilio_transporte>=0),
 estado text not null default 'borrador' check (estado in ('borrador','aprobada','pagada')),
 creado_por uuid references public.profiles(id) on delete set null,
 aprobado_por uuid references public.profiles(id) on delete set null,
 aprobado_at timestamptz,
 pagado_por uuid references public.profiles(id) on delete set null,
 pagado_at timestamptz,
 pago_fecha date,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (mes,tipo)
);

create table if not exists public.nomina_lineas(
 id uuid primary key default gen_random_uuid(),
 periodo_id uuid not null references public.nomina_periodos(id) on delete cascade,
 empleado_id uuid not null references public.nomina_empleados(id),
 nombre text not null, documento text not null, cargo text not null,
 sede_id uuid not null references public.sedes(id),
 sueldo_basico numeric not null check (sueldo_basico>0),
 dias int not null check (dias between 0 and 31),
 basico numeric not null check (basico>=0),
 aux_transporte numeric not null default 0 check (aux_transporte>=0),
 otros_devengos numeric not null default 0 check (otros_devengos>=0),
 devengado numeric not null check (devengado>=0),
 cesantias numeric not null default 0, int_cesantias numeric not null default 0, prima numeric not null default 0, vacaciones numeric not null default 0,
 salud numeric not null default 0, pension numeric not null default 0,
 otras_deducciones numeric not null default 0 check (otras_deducciones>=0),
 total_deducciones numeric not null default 0,
 neto numeric not null,
 nota text check (nota is null or length(nota)<=300),
 caja_movimiento_id uuid references public.caja_movimientos(id),
 updated_at timestamptz not null default now(),
 unique (periodo_id,empleado_id),
 check (devengado=basico+aux_transporte+otros_devengos),
 check (total_deducciones=salud+pension+otras_deducciones),
 check (neto=devengado-total_deducciones)
);

create trigger nomina_empleados_historial after insert or update or delete on public.nomina_empleados for each row execute function private.config_historial();
create trigger nomina_periodos_historial after insert or update or delete on public.nomina_periodos for each row execute function private.config_historial();
create trigger nomina_lineas_historial after insert or update or delete on public.nomina_lineas for each row execute function private.config_historial();

alter table public.nomina_empleados enable row level security;
alter table public.nomina_periodos enable row level security;
alter table public.nomina_lineas enable row level security;
create policy nomina_empleados_ver on public.nomina_empleados for select to authenticated using (private.es_finanzas());
create policy nomina_periodos_ver on public.nomina_periodos for select to authenticated using (private.es_finanzas());
create policy nomina_lineas_ver on public.nomina_lineas for select to authenticated using (private.es_finanzas());
revoke insert,update,delete on public.nomina_empleados, public.nomina_periodos, public.nomina_lineas from anon, authenticated;

-- Payroll payments in Cierres de caja carry origin «nomina».
alter table public.caja_movimientos drop constraint caja_movimientos_origen_check,
 add constraint caja_movimientos_origen_check check (origen = any (array['pago','deposito','devolucion','pago_fijo','plan_ahorro','gasto','entre_sedes_salida','entre_sedes_entrada','prestamo_socio_entrada','prestamo_socio_salida','venta_abono','pago_proveedor','nomina']));

-- Minimum wage and transport allowance, edited every year in Configuración base › Parámetros (values of 2026, Decreto 1470 de 2025).
insert into public.config_parametros(clave,modulo,etiqueta,tipo,valor,minimo,maximo,orden,ayuda) values
 ('nomina_smmlv','nomina','Nómina · salario mínimo mensual (COP)','entero','1750905'::jsonb,1,100000000,1,'Se actualiza cada enero. Decide quién recibe auxilio de transporte (hasta 2 salarios mínimos).'),
 ('nomina_auxilio_transporte','nomina','Nómina · auxilio de transporte mensual (COP)','entero','249095'::jsonb,0,100000000,2,'Se actualiza cada enero. Se paga proporcional a los días trabajados.')
on conflict (clave) do nothing;

insert into public.permisos(codigo,modulo,accion,descripcion,solo_admin,orden)
values ('panel.nomina','Recursos humanos','Ver y liquidar la nómina','Empleadas, liquidación mensual o quincenal y pago de la nómina',false,90)
on conflict (codigo) do nothing;
insert into public.roles_permisos(rol_id,permiso) values ('contabilidad','panel.nomina') on conflict do nothing;

-- Lines change only while the payroll is a draft; a paid payroll can't change, and «pagada» is set only by nomina_pagar.
create or replace function private.nomina_periodo_guardia() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_table_name='nomina_lineas' then
  if exists(select 1 from public.nomina_periodos where id=coalesce(new.periodo_id,old.periodo_id) and estado<>'borrador')
     and coalesce(current_setting('nomina.pago',true),'')<>'1' then
   raise exception 'Esta nómina ya está aprobada: vuélvela a borrador para cambiarla.';
  end if;
  return coalesce(new,old);
 end if;
 if tg_op='DELETE' then
  if old.estado<>'borrador' then raise exception 'Solo se puede borrar una nómina en borrador.'; end if;
  return old;
 end if;
 if old.estado='pagada' then raise exception 'Esta nómina ya está pagada y no se puede cambiar.'; end if;
 if new.estado='pagada' and coalesce(current_setting('nomina.pago',true),'')<>'1' then raise exception 'La nómina se marca como pagada al registrar el pago.'; end if;
 return new;
end $$;
create trigger nomina_periodos_guardia before update or delete on public.nomina_periodos for each row execute function private.nomina_periodo_guardia();
create trigger nomina_lineas_guardia before insert or update or delete on public.nomina_lineas for each row execute function private.nomina_periodo_guardia();

create or replace function public.nomina_empleado_guardar(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p->>'id','')::uuid;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan la nómina.' using errcode='42501'; end if;
 if v_id is null then
  insert into public.nomina_empleados(usuario_id,nombre,documento,cargo,sede_id,sueldo_basico,auxilio_transporte,fecha_ingreso,activo,notas,creado_por)
  values (nullif(p->>'usuario_id','')::uuid,btrim(p->>'nombre'),btrim(p->>'documento'),coalesce(nullif(btrim(p->>'cargo'),''),'Asesora'),(p->>'sede_id')::uuid,
   (p->>'sueldo_basico')::numeric,(p->>'auxilio_transporte')::boolean,nullif(p->>'fecha_ingreso','')::date,coalesce((p->>'activo')::boolean,true),nullif(btrim(p->>'notas'),''),auth.uid())
  returning id into v_id;
 else
  update public.nomina_empleados set usuario_id=nullif(p->>'usuario_id','')::uuid,nombre=btrim(p->>'nombre'),documento=btrim(p->>'documento'),
   cargo=coalesce(nullif(btrim(p->>'cargo'),''),'Asesora'),sede_id=(p->>'sede_id')::uuid,sueldo_basico=(p->>'sueldo_basico')::numeric,
   auxilio_transporte=(p->>'auxilio_transporte')::boolean,fecha_ingreso=nullif(p->>'fecha_ingreso','')::date,activo=coalesce((p->>'activo')::boolean,true),
   notas=nullif(btrim(p->>'notas'),''),updated_at=now()
  where id=v_id;
  if not found then raise exception 'Empleada no encontrada.'; end if;
 end if;
 return v_id;
exception when unique_violation then raise exception 'Ya hay una empleada con ese documento.';
end $$;

create or replace function public.nomina_periodo_crear(p_mes text,p_tipo text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid; d0 date; d1 date; fin date; smmlv numeric; aux numeric;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan la nómina.' using errcode='42501'; end if;
 if p_mes !~ '^\d{4}-(0[1-9]|1[0-2])$' or p_tipo not in ('mensual','quincena1','quincena2') then raise exception 'Periodo inválido.'; end if;
 select id into v_id from public.nomina_periodos where mes=p_mes and tipo=p_tipo;
 if v_id is not null then return v_id; end if;
 d0:=(p_mes||'-01')::date; fin:=(d0+interval '1 month'-interval '1 day')::date;
 if p_tipo='quincena1' then d1:=d0+14; elsif p_tipo='quincena2' then d0:=d0+15; d1:=fin; else d1:=fin; end if;
 select (valor#>>'{}')::numeric into smmlv from public.config_parametros where clave='nomina_smmlv';
 select (valor#>>'{}')::numeric into aux from public.config_parametros where clave='nomina_auxilio_transporte';
 insert into public.nomina_periodos(mes,tipo,desde,hasta,smmlv,auxilio_transporte,creado_por)
 values (p_mes,p_tipo,d0,d1,coalesce(smmlv,1750905),coalesce(aux,249095),auth.uid()) returning id into v_id;
 return v_id;
end $$;

-- Replaces the draft's lines; each line must add up (checked by the table constraints).
create or replace function public.nomina_lineas_guardar(p_periodo uuid,p_lineas jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare l jsonb; e public.nomina_empleados; n int:=0;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan la nómina.' using errcode='42501'; end if;
 if not exists(select 1 from public.nomina_periodos where id=p_periodo and estado='borrador') then raise exception 'Esta nómina ya no está en borrador.'; end if;
 delete from public.nomina_lineas where periodo_id=p_periodo and not (empleado_id::text in (select x->>'empleado_id' from jsonb_array_elements(p_lineas) x));
 for l in select * from jsonb_array_elements(p_lineas) loop
  select * into e from public.nomina_empleados where id=(l->>'empleado_id')::uuid;
  if e.id is null then raise exception 'Empleada no encontrada.'; end if;
  insert into public.nomina_lineas(periodo_id,empleado_id,nombre,documento,cargo,sede_id,sueldo_basico,dias,basico,aux_transporte,otros_devengos,devengado,
   cesantias,int_cesantias,prima,vacaciones,salud,pension,otras_deducciones,total_deducciones,neto,nota)
  values (p_periodo,e.id,e.nombre,e.documento,e.cargo,e.sede_id,e.sueldo_basico,(l->>'dias')::int,(l->>'basico')::numeric,(l->>'aux_transporte')::numeric,
   (l->>'otros_devengos')::numeric,(l->>'devengado')::numeric,(l->>'cesantias')::numeric,(l->>'int_cesantias')::numeric,(l->>'prima')::numeric,(l->>'vacaciones')::numeric,
   (l->>'salud')::numeric,(l->>'pension')::numeric,(l->>'otras_deducciones')::numeric,(l->>'total_deducciones')::numeric,(l->>'neto')::numeric,nullif(btrim(l->>'nota'),''))
  on conflict (periodo_id,empleado_id) do update set nombre=excluded.nombre,documento=excluded.documento,cargo=excluded.cargo,sede_id=excluded.sede_id,
   sueldo_basico=excluded.sueldo_basico,dias=excluded.dias,basico=excluded.basico,aux_transporte=excluded.aux_transporte,otros_devengos=excluded.otros_devengos,
   devengado=excluded.devengado,cesantias=excluded.cesantias,int_cesantias=excluded.int_cesantias,prima=excluded.prima,vacaciones=excluded.vacaciones,
   salud=excluded.salud,pension=excluded.pension,otras_deducciones=excluded.otras_deducciones,total_deducciones=excluded.total_deducciones,neto=excluded.neto,
   nota=excluded.nota,updated_at=now();
  n:=n+1;
 end loop;
 update public.nomina_periodos set updated_at=now() where id=p_periodo;
 return n;
end $$;

create or replace function public.nomina_periodo_estado(p_periodo uuid,p_estado text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan la nómina.' using errcode='42501'; end if;
 if p_estado not in ('borrador','aprobada') then raise exception 'Estado inválido.'; end if;
 if p_estado='aprobada' and not exists(select 1 from public.nomina_lineas where periodo_id=p_periodo) then raise exception 'La nómina no tiene empleadas.'; end if;
 update public.nomina_periodos set estado=p_estado,
  aprobado_por=case when p_estado='aprobada' then auth.uid() end,aprobado_at=case when p_estado='aprobada' then now() end,updated_at=now()
 where id=p_periodo;
 if not found then raise exception 'Nómina no encontrada.'; end if;
end $$;

-- Days with a check-in in Control de asistencia, per ERP user (to pre-fill «días trabajados»).
create or replace function public.nomina_dias_asistencia(p_desde date,p_hasta date) returns table(usuario_id uuid,dias int)
language sql stable security definer set search_path='' as $$
 select h.asesora_id, count(distinct h.fecha)::int from public.control_horarios h
 where private.es_finanzas() and h.fecha between p_desde and p_hasta and h.hora_entrada_real is not null group by h.asesora_id;
$$;

-- Stores that receive a payroll expense (net > 0), for the receipt upload.
create or replace function public.nomina_sedes_pago(p_periodo uuid) returns setof uuid
language sql stable security definer set search_path='' as $$
 select distinct l.sede_id from public.nomina_lineas l where private.es_finanzas() and l.periodo_id=p_periodo and l.neto>0;
$$;

-- Pays an approved payroll: one expense per store in Cierres de caja, with its receipt (one path per store).
create or replace function public.nomina_pagar(p_periodo uuid,p jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare per public.nomina_periodos; r record; mov uuid; n int:=0;
 etiqueta text;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan la nómina.' using errcode='42501'; end if;
 select * into per from public.nomina_periodos where id=p_periodo for update;
 if per.id is null then raise exception 'Nómina no encontrada.'; end if;
 if per.estado<>'aprobada' then raise exception 'Primero aprueba la nómina.'; end if;
 etiqueta:=case per.tipo when 'mensual' then 'mensual' when 'quincena1' then '1.ª quincena' else '2.ª quincena' end||' '||to_char(per.desde,'MM/YYYY');
 for r in select l.sede_id, sum(l.neto) neto, count(*) personas, (array_agg(l.id order by l.id))[1] ref from public.nomina_lineas l where l.periodo_id=p_periodo and l.neto>0 group by l.sede_id loop
  if coalesce(p->'rutas'->>(r.sede_id::text),'')='' then raise exception 'Falta el comprobante del pago de una sede.'; end if;
  mov:=private.registrar_movimiento_caja(jsonb_build_object('sede_id',r.sede_id,'fecha',p->>'fecha','tipo','egreso','categoria','Nómina / anticipos','medio',p->>'medio',
   'valor',r.neto,'descripcion',left('Pago de nómina '||etiqueta||' · '||r.personas||' empleada(s)',500),
   'origen','nomina','origen_id',r.ref,'comprobante_path',p->'rutas'->>(r.sede_id::text),'cuenta_id',coalesce(p->'cuentas'->>(r.sede_id::text),p->>'cuenta_id')));
  perform set_config('nomina.pago','1',true);
  update public.nomina_lineas set caja_movimiento_id=mov where periodo_id=p_periodo and sede_id=r.sede_id;
  n:=n+1;
 end loop;
 perform set_config('nomina.pago','1',true);
 update public.nomina_periodos set estado='pagada',pagado_por=auth.uid(),pagado_at=now(),pago_fecha=(p->>'fecha')::date,updated_at=now() where id=p_periodo;
 perform set_config('nomina.pago','',true);
 return n;
end $$;

revoke all on function public.nomina_empleado_guardar(jsonb), public.nomina_periodo_crear(text,text), public.nomina_lineas_guardar(uuid,jsonb),
 public.nomina_periodo_estado(uuid,text), public.nomina_pagar(uuid,jsonb), public.nomina_dias_asistencia(date,date), public.nomina_sedes_pago(uuid) from public, anon;
grant execute on function public.nomina_empleado_guardar(jsonb), public.nomina_periodo_crear(text,text), public.nomina_lineas_guardar(uuid,jsonb),
 public.nomina_periodo_estado(uuid,text), public.nomina_pagar(uuid,jsonb), public.nomina_dias_asistencia(date,date), public.nomina_sedes_pago(uuid) to authenticated;
