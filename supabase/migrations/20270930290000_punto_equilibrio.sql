-- Punto de equilibrio por sede (orden del dueño 23/12/2026). Solo lectura (cada sede ve la suya; administración y finanzas, todas): toma lo que ya está cargado
-- (Nómina › Empleadas, Pagos fijos y Gastos del mes) y marca lo que falta. Reversible: drop function public.punto_equilibrio(date).
create or replace function public.punto_equilibrio(p_mes date default null)
returns jsonb language sql stable security definer set search_path to 'public' as $$
with m as (select date_trunc('month',coalesce(p_mes,(now() at time zone 'America/Bogota')::date))::date ini),
r as (select m.ini, (m.ini+interval '1 month')::date fin from m),
s as (select id, nombre from public.sedes where activo union all select null::uuid, 'Administración'),
-- Fixed costs, monthly, by line (Pagos fijos), classified by category or name.
f as (select f.sede_id,
  case when lower(f.nombre) ~ 'seguridad social|parafiscal|pila' then 'seguridad_social'
       when lower(f.nombre) ~ 'n[oó]mina|sueldo|salario|provisi[oó]n|liquidaci' then 'nomina'
       when f.categoria='Arriendo' or lower(f.nombre) ~ 'arriendo|alquiler local|canon' then 'arriendo'
       when f.categoria='Servicios públicos' then 'servicios'
       when f.categoria='Internet y telefonía' then 'internet'
       when lower(f.nombre) ~ 'pauta|publicidad|meta|facebook|instagram' then 'pauta'
       else 'otros' end rubro,
  case f.frecuencia when 'quincenal' then f.valor*2 when 'semanal' then f.valor*52/12.0 when 'bimestral' then f.valor/2 when 'trimestral' then f.valor/3
   when 'semestral' then f.valor/6 when 'anual' then f.valor/12 else f.valor end v
  from public.pagos_fijos_conceptos f where f.activo),
-- Payroll loaded in Nómina › Empleadas (monthly salary + transport aid). If there is any, it replaces the payroll line of Pagos fijos.
n as (select e.sede_id, sum(coalesce(e.sueldo_basico,0)+case when e.auxilio_transporte then coalesce((select p.auxilio_transporte from public.nomina_periodos p order by p.desde desc limit 1),0) else 0 end) v, count(*) c from public.nomina_empleados e where e.activo group by 1),
-- Variable expenses of the month: Gastos not linked to a fixed payment.
g as (select g.sede_id, sum(g.valor) v from public.gastos g, r where g.anulado_at is null and g.fecha>=r.ini and g.fecha<r.fin
  and not exists(select 1 from public.pagos_fijos_cuotas q where q.gasto_id=g.id) group by 1),
x as (select s.id, s.nombre,
  (select c from n where n.sede_id is not distinct from s.id) empleados,
  coalesce((select v from n where n.sede_id is not distinct from s.id),(select sum(v) from f where f.sede_id is not distinct from s.id and rubro='nomina')) nomina,
  (select sum(v) from f where f.sede_id is not distinct from s.id and rubro='seguridad_social') seguridad_social,
  (select sum(v) from f where f.sede_id is not distinct from s.id and rubro='arriendo') arriendo,
  (select sum(v) from f where f.sede_id is not distinct from s.id and rubro='servicios') servicios,
  (select sum(v) from f where f.sede_id is not distinct from s.id and rubro='internet') internet,
  (select sum(v) from f where f.sede_id is not distinct from s.id and rubro='pauta') pauta,
  (select sum(v) from f where f.sede_id is not distinct from s.id and rubro='otros') otros,
  (select v from g where g.sede_id is not distinct from s.id) variables
 from s)
select case when auth.uid() is null then null else jsonb_build_object(
 'mes',(select ini from m),
 'sedes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'empleados',empleados,'nomina',round(nomina),'seguridad_social',round(seguridad_social),
   'arriendo',round(arriendo),'servicios',round(servicios),'internet',round(internet),'pauta',round(pauta),'otros',round(otros),'variables',round(variables)) order by id is null, nombre) from x where public.es_admin() or public.es_finanzas() or (x.id is not null and private.caja_ver(x.id))),'[]'::jsonb)) end;
$$;
revoke execute on function public.punto_equilibrio(date) from public, anon;
grant execute on function public.punto_equilibrio(date) to authenticated, service_role;
