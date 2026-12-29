-- Talento humano: la ficha de Nómina › Empleadas guarda horas semanales, clase de riesgo ARL y salario integral (pre-nómina legal).
-- Mismo nomina_empleado_guardar de siempre; si la pantalla no manda esos campos, quedan como estaban. Reversible: volver a la versión anterior.
create or replace function public.nomina_empleado_guardar(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p->>'id','')::uuid;
begin
 if not private.es_finanzas() then raise exception 'Solo administración y contabilidad manejan la nómina.' using errcode='42501'; end if;
 if v_id is null then
  insert into public.nomina_empleados(usuario_id,nombre,documento,cargo,sede_id,sueldo_basico,auxilio_transporte,fecha_ingreso,activo,notas,creado_por,horas_semanales,arl_clase,salario_integral)
  values (nullif(p->>'usuario_id','')::uuid,btrim(p->>'nombre'),btrim(p->>'documento'),coalesce(nullif(btrim(p->>'cargo'),''),'Asesora'),(p->>'sede_id')::uuid,
   (p->>'sueldo_basico')::numeric,(p->>'auxilio_transporte')::boolean,nullif(p->>'fecha_ingreso','')::date,coalesce((p->>'activo')::boolean,true),nullif(btrim(p->>'notas'),''),auth.uid(),
   nullif(p->>'horas_semanales','')::numeric,coalesce(nullif(p->>'arl_clase',''),'I'),coalesce((p->>'salario_integral')::boolean,false))
  returning id into v_id;
 else
  update public.nomina_empleados set usuario_id=nullif(p->>'usuario_id','')::uuid,nombre=btrim(p->>'nombre'),documento=btrim(p->>'documento'),
   cargo=coalesce(nullif(btrim(p->>'cargo'),''),'Asesora'),sede_id=(p->>'sede_id')::uuid,sueldo_basico=(p->>'sueldo_basico')::numeric,
   auxilio_transporte=(p->>'auxilio_transporte')::boolean,fecha_ingreso=nullif(p->>'fecha_ingreso','')::date,activo=coalesce((p->>'activo')::boolean,true),
   notas=nullif(btrim(p->>'notas'),''),
   horas_semanales=case when p ? 'horas_semanales' then nullif(p->>'horas_semanales','')::numeric else horas_semanales end,
   arl_clase=case when p ? 'arl_clase' then coalesce(nullif(p->>'arl_clase',''),'I') else arl_clase end,
   salario_integral=case when p ? 'salario_integral' then coalesce((p->>'salario_integral')::boolean,false) else salario_integral end,
   updated_at=now() where id=v_id;
  if not found then raise exception 'Empleada no encontrada.'; end if;
 end if;
 return v_id;
exception when unique_violation then raise exception 'Ya hay una empleada con ese documento.';
end $$;
