-- Abonos of contracts whose invoice was made by hand in Siigo (owner's order, 01/12/2026). Before, a payment of a contract with no
-- invoice linked in the ERP stayed only in the ERP (no cash receipt in Siigo). Now, when the payment arrives, the ERP looks in
-- siigo_historico for that customer's invoice with the number written in the contract (or, failing that, a single invoice for the
-- contract value), links it and sends the receipt. If none is found, the payment shows in Novedades contables as «Abono sin recibo en
-- Siigo» so accounting links the invoice by hand.
-- Reversible: restore private.siigo_pago_recibo and public.novedades_contables from pg_get_functiondef before this migration.

do $m$
declare f text; n text;
begin
 f:=pg_get_functiondef('private.siigo_pago_recibo()'::regprocedure);
 n:=replace(f,'declare f public.siigo_documentos; c public.contratos;','declare f public.siigo_documentos; c public.contratos; h public.siigo_historico; auto boolean:=false;');
 n:=replace(n,' if f.id is null then return new; end if;
 if f.datos->>''vinculada''=''true'' and',' if f.id is null then
  select * into c from public.contratos where id=new.contrato_id;
  select x.* into h from public.siigo_historico x
   where x.sede_id=c.sede_id and x.tipo=''factura'' and x.tercero_doc=regexp_replace(coalesce(c.cliente_documento,''''),''\D'','''',''g'') and x.tercero_doc<>''''
    and coalesce(x.datos->>''annulled'',''false'')<>''true'' and (x.contrato_id is null or x.contrato_id=c.id)
    and not exists(select 1 from public.siigo_documentos d where d.tipo=''factura'' and d.siigo_id=x.siigo_id and d.estado<>''anulado'')
    and regexp_replace(x.numero,''^.*-'','''')=substring(coalesce(c.numero_factura,'''') from ''(\d+)\s*$'')
   order by x.fecha desc limit 1;
  if h.id is null and (select count(*) from public.siigo_historico x where x.sede_id=c.sede_id and x.tipo=''factura''
    and x.tercero_doc=regexp_replace(coalesce(c.cliente_documento,''''),''\D'','''',''g'') and x.tercero_doc<>'''' and coalesce(x.datos->>''annulled'',''false'')<>''true''
    and (x.contrato_id is null or x.contrato_id=c.id) and abs(coalesce(x.total,0)-coalesce(c.valor_total,0))<=1000
    and not exists(select 1 from public.siigo_documentos d where d.tipo=''factura'' and d.siigo_id=x.siigo_id and d.estado<>''anulado''))=1 then
   select x.* into h from public.siigo_historico x where x.sede_id=c.sede_id and x.tipo=''factura''
    and x.tercero_doc=regexp_replace(coalesce(c.cliente_documento,''''),''\D'','''',''g'') and coalesce(x.datos->>''annulled'',''false'')<>''true''
    and (x.contrato_id is null or x.contrato_id=c.id) and abs(coalesce(x.total,0)-coalesce(c.valor_total,0))<=1000
    and not exists(select 1 from public.siigo_documentos d where d.tipo=''factura'' and d.siigo_id=x.siigo_id and d.estado<>''anulado'') limit 1;
  end if;
  if h.id is null then return new; end if;
  perform public.siigo_vincular_factura_servidor(c.id,h.siigo_id,h.numero,h.datos);
  select * into f from public.siigo_documentos where tipo=''factura'' and contrato_id=new.contrato_id and estado<>''anulado'' order by created_at desc limit 1;
  if f.id is null then return new; end if;
  auto:=true;
 end if;
 if not auto and f.datos->>''vinculada''=''true'' and');
 if n=f or position('auto:=true' in n)=0 or position('if not auto and' in n)=0 then raise exception 'siigo_pago_recibo: no se pudo ajustar'; end if;
 execute n;

 f:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure);
 n:=replace(f,' union all
 select ''docerr:''||d.id',' union all
 select ''abosin:''||p.id, ''Abono sin recibo en Siigo'', s.nombre::text, s.id, k.numero_contrato::text,
  format(''$%s del %s: no se encontró la factura de este contrato en Siigo. Contabilidad la vincula en Facturación por sede › Facturas hechas a mano (o la hace) y el recibo sale solo.'',to_char(p.valor_pagado,''FM999G999G999''),to_char(p.fecha_pago,''DD/MM/YYYY'')),
  ''/dashboard?contratoId=''||k.id, ''Contabilidad'', false, p.fecha_pago::date
 from public.pagos p join public.contratos k on k.id=p.contrato_id join public.sedes s on s.id=k.sede_id
 where k.sede_id=any(sedes) and private.siigo_activo(k.sede_id) and p.anulado_at is null and p.fecha_pago>=timestamptz ''2026-11-20'' and coalesce(p.valor_pagado,0)>0
  and p.created_at<now()-interval ''1 hour'' and lower(coalesce(k.estado,'''')) not in (''anulado'',''cancelado'',''cancelada'',''rechazado'')
  and not exists(select 1 from public.siigo_documentos d where d.tipo=''recibo_caja'' and d.origen=''pago'' and d.origen_id=p.id)
  and not exists(select 1 from public.siigo_documentos d where d.tipo=''factura'' and d.contrato_id=k.id and d.estado<>''anulado'')
 union all
 select ''docerr:''||d.id');
 if n=f or position('abosin:' in n)=0 then raise exception 'novedades_contables: no se pudo ajustar'; end if;
 execute n;
end $m$;
