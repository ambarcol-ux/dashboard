-- «Contrato sin firmar (borrador)» / «Borrador para revisar»: a draft fully paid whose event already passed is a fulfilled contract
-- (owner's order, 01/12/2026): it no longer shows as a novelty. Reversible: remove the added condition.
do $m$
declare f text:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure); n text;
begin
 n:=replace(f,'where k.sede_id=any(sedes) and lower(coalesce(k.estado,''''))=''borrador'' and k.created_at<now()-interval ''24 hours''',
  'where k.sede_id=any(sedes) and lower(coalesce(k.estado,''''))=''borrador'' and k.created_at<now()-interval ''24 hours''
  and not (k.fecha_evento<hoy and coalesce((select sum(p.valor_pagado) from public.pagos p where p.contrato_id=k.id and p.anulado_at is null),0)>=coalesce(k.valor_total,0))');
 if n=f then raise exception 'novedades_contables: no se pudo ajustar'; end if;
 execute n;
end $m$;
