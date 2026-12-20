-- Módulo CLIENTES (solo consulta): busca y reúne lo que ya existe de cada clienta.
-- Security invoker: cada usuario ve solo lo que el RLS de cada tabla ya le deja ver (su sede).
-- Reversible: drop function public.clientes_buscar(text); drop function public.cliente_ficha(text,text);

create or replace function public.clientes_buscar(p_q text)
returns jsonb language sql stable set search_path='' as $$
 with q as (select trim(coalesce(p_q,'')) t, regexp_replace(coalesce(p_q,''),'\D','','g') d),
 r as (
  select c.cliente_nombre::text nombre, nullif(regexp_replace(coalesce(c.cliente_documento,''),'\D','','g'),'') doc,
   nullif(right(regexp_replace(coalesce(c.cliente_whatsapp,''),'\D','','g'),10),'') tel, c.sede_id, 'contrato' origen, c.created_at f
  from public.contratos c, q
  union all select p.cliente_nombre::text, nullif(regexp_replace(coalesce(p.cliente_documento,''),'\D','','g'),''), nullif(right(regexp_replace(coalesce(p.telefono,''),'\D','','g'),10),''), p.sede_id, 'cita', p.created_at from public.primeras_citas p
  union all select v.cliente_nombre::text, nullif(regexp_replace(coalesce(v.cliente_documento,''),'\D','','g'),''), nullif(right(regexp_replace(coalesce(v.cliente_telefono,''),'\D','','g'),10),''), v.sede_id, 'venta', v.created_at from public.ventas_vestidos v
  union all select a.titular_nombre::text, nullif(regexp_replace(coalesce(a.titular_documento,''),'\D','','g'),''), nullif(right(regexp_replace(coalesce(a.telefono,''),'\D','','g'),10),''), a.sede_id, 'plan', a.created_at from public.planes_ahorro a
 ),
 m as (
  select r.* from r, q where length(q.t)>=3 and (
   r.nombre ilike '%'||q.t||'%'
   or (length(q.d)>=5 and (r.doc like '%'||q.d||'%' or r.tel like '%'||q.d||'%')))
 ),
 g as (
  select coalesce(m.doc,'t'||m.tel,'n'||lower(m.nombre)) k,
   (array_agg(m.nombre order by m.f desc))[1] nombre, max(m.doc) doc, max(m.tel) tel,
   (array_agg(m.sede_id order by m.f desc))[1] sede_id,
   count(*) filter (where m.origen='contrato') contratos, count(*) filter (where m.origen='cita') citas,
   count(*) filter (where m.origen='venta') ventas, max(m.f) ultima
  from m group by 1
 )
 select coalesce(jsonb_agg(jsonb_build_object('nombre',g.nombre,'documento',g.doc,'telefono',g.tel,'sede',s.nombre,
   'contratos',g.contratos,'citas',g.citas,'ventas',g.ventas,'ultima',g.ultima) order by g.ultima desc),'[]'::jsonb)
 from (select * from g order by ultima desc limit 40) g left join public.sedes s on s.id=g.sede_id;
$$;

create or replace function public.cliente_ficha(p_documento text, p_telefono text)
returns jsonb language sql stable set search_path='' as $$
 with k as (select nullif(regexp_replace(coalesce(p_documento,''),'\D','','g'),'') doc,
   nullif(right(regexp_replace(coalesce(p_telefono,''),'\D','','g'),10),'') tel),
 kc as (
  select c.* from public.contratos c, k
  where (k.doc is not null and regexp_replace(coalesce(c.cliente_documento,''),'\D','','g')=k.doc)
     or (k.tel is not null and length(k.tel)=10 and right(regexp_replace(coalesce(c.cliente_whatsapp,''),'\D','','g'),10)=k.tel)
 )
 select jsonb_build_object(
  'contratos',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'numero',c.numero_contrato,'nombre',c.cliente_nombre,'documento',c.cliente_documento,
     'telefono',c.cliente_whatsapp,'email',c.cliente_email,'sede',s.nombre,'estado',c.estado,'evento',c.tipo_evento,'fecha_evento',c.fecha_evento,
     'valor',c.valor_total,'saldo',c.saldo,'deposito',c.valor_deposito,'fecha',coalesce(c.fecha_elaboracion,c.created_at::date)) order by c.created_at desc),'[]'::jsonb)
    from kc c left join public.sedes s on s.id=c.sede_id),
  'depositos',(select coalesce(jsonb_agg(jsonb_build_object('numero',c.numero_contrato,'tipo',m.tipo,'monto',m.monto,'metodo',m.metodo,'fecha',m.fecha) order by m.fecha),'[]'::jsonb)
    from public.movimientos_depositos m join kc c on c.id=m.contrato_id),
  'citas',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'codigo',p.codigo,'nombre',p.cliente_nombre,'telefono',p.telefono,'email',p.email,'sede',s.nombre,
     'fecha',p.fecha,'hora',p.hora,'estado',p.estado,'llego',p.llegada_at is not null,'alquilo',p.alquilo) order by p.fecha desc nulls last),'[]'::jsonb)
    from public.primeras_citas p left join public.sedes s on s.id=p.sede_id, k
    where (k.doc is not null and regexp_replace(coalesce(p.cliente_documento,''),'\D','','g')=k.doc)
       or (k.tel is not null and length(k.tel)=10 and right(regexp_replace(coalesce(p.telefono,''),'\D','','g'),10)=k.tel)),
  'ventas',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'consecutivo',v.consecutivo,'nombre',v.cliente_nombre,'sede',s.nombre,'fecha',v.fecha,
     'total',v.total,'pagado',v.pagado,'estado',v.estado,'anulada',v.anulada_at is not null) order by v.fecha desc),'[]'::jsonb)
    from public.ventas_vestidos v left join public.sedes s on s.id=v.sede_id, k
    where (k.doc is not null and regexp_replace(coalesce(v.cliente_documento,''),'\D','','g')=k.doc)
       or (k.tel is not null and length(k.tel)=10 and right(regexp_replace(coalesce(v.cliente_telefono,''),'\D','','g'),10)=k.tel)),
  'planes',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'numero',a.numero,'quinceanera',a.quinceanera_nombre,'estado',a.estado,'cuota',a.cuota_mensual,'fecha_evento',a.fecha_evento)),'[]'::jsonb)
    from public.planes_ahorro a, k
    where (k.doc is not null and regexp_replace(coalesce(a.titular_documento,''),'\D','','g')=k.doc)
       or (k.tel is not null and length(k.tel)=10 and right(regexp_replace(coalesce(a.telefono,''),'\D','','g'),10)=k.tel)),
  'chat',(select jsonb_build_object('telefono',w.telefono,'ultimo',w.ultimo_entrante_at) from public.whatsapp_conversaciones w, k
    where k.tel is not null and length(k.tel)=10 and coalesce(w.canal,'whatsapp')='whatsapp' and right(regexp_replace(coalesce(w.telefono,''),'\D','','g'),10)=k.tel
    order by w.ultimo_entrante_at desc nulls last limit 1)
 );
$$;

revoke all on function public.clientes_buscar(text) from public, anon;
revoke all on function public.cliente_ficha(text,text) from public, anon;
grant execute on function public.clientes_buscar(text) to authenticated;
grant execute on function public.cliente_ficha(text,text) to authenticated;
