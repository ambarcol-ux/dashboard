-- Tablero CEO › Top 10 vestidos (orden del dueño 23/12/2026): ranking por periodo y sede con lo que produjo cada vestido.
-- Misma regla de Rotación (rotacion_vestidos / rotacion_vestidos_retorno): contratos válidos, valor del contrato repartido entre sus vestidos, agrupado por vestido (id) y por la sede que alquiló.
create or replace function public.ranking_vestidos(p_desde date, p_hasta date, p_sede uuid default null)
returns jsonb language sql stable security definer set search_path = public as $f$
 with u as (
  select k.vestido_id, k.id contrato_id from public.contratos k where k.vestido_id is not null
  union select i.vestido_id, i.contrato_id from public.contrato_items_vestidos i where i.vestido_id is not null),
 n as (select contrato_id, count(distinct vestido_id) n from u group by 1),
 c as (
  select u.vestido_id, k.id, k.sede_id, (k.created_at at time zone 'America/Bogota')::date dia, coalesce(k.valor_total,0)/greatest(n.n,1) valor
  from u join n on n.contrato_id=u.contrato_id join public.contratos k on k.id=u.contrato_id
  where lower(coalesce(k.estado,'')) not in ('anulado','cancelado','borrador','rechazado')
   and (k.created_at at time zone 'America/Bogota')::date between p_desde and p_hasta
   and (p_sede is null or k.sede_id=p_sede)),
 g as (select vestido_id, count(distinct id)::int veces, sum(valor) ingresos, max(dia) ultimo, (array_agg(sede_id order by dia desc))[1] sede_id from c group by 1),
 t as (select coalesce(sum(ingresos),0) total, count(*) vestidos from g),
 r as (
  select g.*, v.codigo, v.nombre, v.talla, v.costo_compra, coalesce(nullif(v.foto_frente,''),nullif(v.imagen_url,'')) foto, s.nombre sede, cl.nombre tipo,
   row_number() over (order by g.ingresos desc, g.veces desc) puesto
  from g join public.vestidos v on v.id=g.vestido_id left join public.sedes s on s.id=g.sede_id left join public.clasificaciones_vestido cl on cl.id=v.clasificacion_id)
 select case when not (public.es_admin() or public.es_finanzas()) then null else jsonb_build_object(
  'total', t.total, 'vestidos', t.vestidos,
  'top', coalesce((select jsonb_agg(jsonb_build_object('puesto',puesto,'id',vestido_id,'codigo',codigo,'nombre',nombre,'talla',talla,'tipo',tipo,'sede',sede,'foto',foto,
     'veces',veces,'ingresos',round(ingresos),'ultimo',ultimo,
     'retorno',case when coalesce(costo_compra,0)>0 then round((ingresos/costo_compra)::numeric,1) end) order by puesto) from r where puesto<=10),'[]'::jsonb)
 ) end from t;
$f$;
revoke execute on function public.ranking_vestidos(date,date,uuid) from public, anon;
grant execute on function public.ranking_vestidos(date,date,uuid) to authenticated, service_role;
