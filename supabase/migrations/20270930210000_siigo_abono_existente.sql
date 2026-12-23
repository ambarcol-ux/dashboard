-- «Registrar abono que ya está en Siigo» (orden del dueño 23/12/2026): pagos que Siigo tiene en un contrato y el ERP no,
-- para que la sede o contabilidad los registren con un toque, con la fecha, el valor y el número de Siigo, sin volver a enviarlos.
create or replace function private.siigo_pagos_sin_abono(p_contrato uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare k public.contratos; fp jsonb; r record; usados uuid[]:='{}'; m uuid; out jsonb:='[]'::jsonb; cta uuid; dup boolean; ts numeric:=0; gap numeric;
begin
 select * into k from public.contratos where id=p_contrato; if k.id is null then return out; end if;
 select coalesce(parametros->'formas_pago','{}'::jsonb) into fp from private.credenciales_siigo where sede_id=k.sede_id;
 for r in
  select h.numero, h.fecha, (p->>'id') pid, coalesce(p->>'name','') forma, (p->>'value')::numeric valor
   from public.siigo_historico h, jsonb_array_elements(coalesce(h.datos->'payments','[]'::jsonb)) p
   where h.contrato_id=k.id and h.tipo='factura' and coalesce(h.datos->>'annulled','false')<>'true' and p->>'due_date' is null and (p->>'value')::numeric>0
  union all
  select h.numero, h.fecha, h.datos#>>'{payment,id}', coalesce(h.datos#>>'{payment,name}',''), h.total
   from public.siigo_historico h
   where h.contrato_id=k.id and h.tipo='recibo' and h.datos->>'type'='DebtPayment' and coalesce(h.datos->>'annulled','false')<>'true' and h.total>0
  order by 2, 1
 loop
  select x.id into m from public.pagos x where x.contrato_id=k.id and x.anulado_at is null and x.valor_pagado=r.valor and not x.id=any(usados)
   and abs(x.fecha_pago::date-r.fecha)<=15 order by (x.numero_recibo=r.numero) desc nulls last, abs(x.fecha_pago::date-r.fecha) limit 1;
  ts:=ts+r.valor;
  if m is not null then usados:=usados||m; continue; end if;
  select (substr(e.key,8))::uuid into cta from jsonb_each_text(fp) e where e.key like 'cuenta:%' and e.value=r.pid limit 1;
  dup:=exists(select 1 from public.pagos x where x.contrato_id=k.id and x.anulado_at is null and x.valor_pagado=r.valor and not x.id=any(usados));
  out:=out||jsonb_build_object('numero',r.numero,'fecha',r.fecha,'valor',r.valor,'forma',r.forma,'cuenta_id',cta,
   'medio',case when r.pid=fp->>'efectivo' or r.forma ilike '%efectivo%' or r.forma ilike '%caja%' then 'Efectivo' else 'Transferencia' end,'posible_duplicado',dup);
 end loop;
 -- Only what Siigo has of more in total (a single ERP payment can cover two Siigo payments).
 gap:=ts-coalesce((select sum(valor_pagado) from public.pagos where contrato_id=k.id and anulado_at is null),0);
 if gap<=0 then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(e||jsonb_build_object('falta',gap)) from jsonb_array_elements(out) e where (e->>'valor')::numeric<=gap),'[]'::jsonb);
end $f$;

create or replace function public.siigo_pagos_sin_abono(p_contrato uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare s uuid:=(select sede_id from public.contratos where id=p_contrato);
begin
 if s is null or not (public.es_finanzas() or private.caja_operar(s)) then raise exception 'No puedes ver los pagos de este contrato.' using errcode='42501'; end if;
 return private.siigo_pagos_sin_abono(p_contrato);
end $f$;

create or replace function public.siigo_registrar_abono_existente(p_contrato uuid, p_numero text)
returns uuid language plpgsql security definer set search_path to '' as $f$
declare s uuid:=(select sede_id from public.contratos where id=p_contrato); x jsonb; nid uuid;
begin
 if s is null or not (public.es_finanzas() or private.caja_operar(s)) then raise exception 'No puedes registrar abonos en este contrato.' using errcode='42501'; end if;
 select e into x from jsonb_array_elements(private.siigo_pagos_sin_abono(p_contrato)) e where e->>'numero'=btrim(p_numero) limit 1;
 if x is null then raise exception 'El pago % de Siigo ya está registrado en el ERP o no pertenece a este contrato.', p_numero; end if;
 perform set_config('app.cuenta_abono',coalesce(x->>'cuenta_id',''),true);
 insert into public.pagos(contrato_id,valor_pagado,medio_pago,numero_recibo,observaciones,fecha_pago)
  values (p_contrato,(x->>'valor')::numeric,x->>'medio',x->>'numero','Ya registrado en Siigo como '||(x->>'numero')||' ('||(x->>'forma')||'). No se vuelve a enviar.',(x->>'fecha')::date)
  returning id into nid;
 update public.siigo_documentos set estado='enviado',siigo_numero=x->>'numero',error=null,enviado_at=now(),updated_at=now(),datos=coalesce(datos,'{}'::jsonb)||jsonb_build_object('ya_en_siigo',x->>'numero')
  where tipo='recibo_caja' and origen='pago' and origen_id=nid;
 return nid;
end $f$;

revoke all on function private.siigo_pagos_sin_abono(uuid) from public;
revoke all on function public.siigo_pagos_sin_abono(uuid) from public, anon;
revoke all on function public.siigo_registrar_abono_existente(uuid,text) from public, anon;
grant execute on function public.siigo_pagos_sin_abono(uuid) to authenticated;
grant execute on function public.siigo_registrar_abono_existente(uuid,text) to authenticated;
