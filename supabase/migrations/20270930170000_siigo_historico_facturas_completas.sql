-- Saldos con Siigo: the nightly copy re-read only the last 45 days, so an older invoice paid later kept its old balance (false
-- differences). Invoices are now re-read from 2026-04-01 every night; the other documents keep the 45-day window.
-- Reversible: run the same replace with the two texts swapped.
do $m$
declare f text:=pg_get_functiondef('private.siigo_historico_paso(int)'::regprocedure);
 viejo text:='''?date_start=''||desde||''';
 nuevo text:='''?date_start=''||case when e.ep=''invoices'' then ''2026-04-01'' else desde end||''';
begin
 if position(nuevo in f)>0 then return; end if;
 if position(viejo in f)=0 then raise exception 'No se encontró el rango de fechas de la copia de Siigo'; end if;
 execute replace(f,viejo,nuevo);
end $m$;

-- Saldos con Siigo (contadora 22/12): «paid in Siigo» = invoice − credit notes − balance (payments made on the invoice itself count too).
do $m$
declare f text:=pg_get_functiondef('public.siigo_cruce_saldos(uuid)'::regprocedure);
 a text:='coalesce(rec.abonos,0) siigo_abonos, coalesce(pend.n_pago,0) pend, coalesce(dup.n,0) dup
  from k join fac';
begin
 if position('siigo_pagado' in f)=0 then
  if position(a in f)=0 then raise exception 'No se encontró el bloque de saldos'; end if;
  f:=replace(f,a,'coalesce(rec.abonos,0) siigo_abonos, coalesce(pend.n_pago,0) pend, coalesce(dup.n,0) dup,
   -- Paid according to Siigo: invoice minus credit notes minus balance (includes payments made on the invoice itself, not only receipts).
   fac.tot-coalesce(nc.tot,0)-coalesce(fac.bal,0) siigo_pagado
  from k join fac');
  f:=replace(f,'s.siigo_abonos','s.siigo_pagado');
  f:=replace(f,'Siigo tiene $%s más en recibos que los abonos del ERP','Siigo tiene $%s más en pagos que los abonos del ERP');
  f:=replace(f,'El ERP tiene $%s en abonos que no tienen recibo en Siigo','El ERP tiene $%s en abonos que en Siigo no aparecen pagados');
  execute f;
 end if;
end $m$;

-- An invoice's balance in the copy is lowered by receipts applied to it that were created after that invoice was copied.
do $m$
declare f text:=pg_get_functiondef('public.siigo_cruce_saldos(uuid)'::regprocedure);
 a text:='sum(coalesce((h.datos->>''balance'')::numeric,0)) bal';
 b text:='sum(greatest(0,coalesce((h.datos->>''balance'')::numeric,0)-coalesce((select sum((i->>''value'')::numeric) from public.siigo_historico r cross join jsonb_array_elements(case when jsonb_typeof(r.datos->''items'')=''array'' then r.datos->''items'' else ''[]''::jsonb end) i
   where r.sede_id=h.sede_id and r.tipo=''recibo'' and (i->''due''->>''prefix'')||''-''||(i->''due''->>''consecutive'')=h.numero
    and coalesce(((r.datos->''metadata''->>''created'')::timestamp at time zone ''America/Bogota''),r.importado_at)>h.importado_at),0))) bal';
begin
 if position('greatest(0,coalesce((h.datos' in f)>0 then return; end if;
 if position(a in f)=0 then raise exception 'No se encontró el saldo de la factura'; end if;
 execute replace(f,a,b);
end $m$;

-- Clearer reasons: a receipt that is in Siigo but not applied to the invoice, and an invoice the ERP sent that the copy does not bring yet.
do $m$
declare f text:=pg_get_functiondef('public.siigo_cruce_saldos(uuid)'::regprocedure);
 r1a text:='select h.contrato_id, sum(h.total) filter (where coalesce(h.datos->>''type'','''')<>''AdvancePayment'') abonos
  from public.siigo_historico h where h.sede_id=p_sede and h.tipo=''recibo'' and h.contrato_id is not null group by 1';
 r1b text:='select h.contrato_id, sum(h.total) filter (where coalesce(h.datos->>''type'','''')<>''AdvancePayment'') abonos,
   -- Receipts of the contract that were not applied to an invoice (their «due» is not an FV): the client keeps them as a credit.
   sum(h.total) filter (where coalesce(h.datos->>''type'','''')<>''AdvancePayment'' and coalesce(h.datos->''items''->0->''due''->>''prefix'','''') not like ''FV%'') sin_cruce
  from public.siigo_historico h where h.sede_id=p_sede and h.tipo=''recibo'' and h.contrato_id is not null group by 1';
 r2a text:='fac.tot-coalesce(nc.tot,0)-coalesce(fac.bal,0) siigo_pagado';
 r2b text:='fac.tot-coalesce(nc.tot,0)-coalesce(fac.bal,0) siigo_pagado, coalesce(rec.sin_cruce,0) sin_cruce,
   (select d.siigo_numero from public.siigo_documentos d where d.contrato_id=k.id and d.tipo=''factura'' and d.estado=''enviado''
     and not exists(select 1 from public.siigo_historico x where x.sede_id=p_sede and x.tipo=''factura'' and x.numero=d.siigo_numero) order by d.created_at desc limit 1) fac_sin_copia';
 r3a text:='case when s.pend>0 then ''Hay ''||s.pend||'' envío(s) a Siigo pendientes o con error de este contrato''';
 r3b text:='case when s.fac_sin_copia is not null then format(''La factura %s ya se envió a Siigo, pero la copia de Siigo todavía no la trae: se revisa sola en la próxima copia'',s.fac_sin_copia)
    when s.pend>0 then ''Hay ''||s.pend||'' envío(s) a Siigo pendientes o con error de este contrato''';
 r4a text:='case when s.pend>0 then ''En Novedades contables › Documento con error toca Reintentar; si está pendiente, se envía solo.''';
 r4b text:='case when s.fac_sin_copia is not null then ''No requiere acción.''
    when s.erp_pagado>s.siigo_pagado+1000 and s.sin_cruce>=s.erp_pagado-s.siigo_pagado-1000 then ''En Siigo, cruza el recibo con la factura ''||coalesce(s.nums,'''')||''. El pago ya está en Siigo: hoy queda como saldo a favor de la clienta y la factura sigue con saldo.''
    when s.pend>0 then ''En Novedades contables › Documento con error toca Reintentar; si está pendiente, se envía solo.''';
 r5a text:='    when s.erp_pagado>s.siigo_pagado+1000 then format(''El ERP tiene $%s en abonos que en Siigo no aparecen pagados''';
 r5b text:='    when s.erp_pagado>s.siigo_pagado+1000 and s.sin_cruce>=s.erp_pagado-s.siigo_pagado-1000 then format(''Siigo tiene el pago de $%s, pero el recibo no está cruzado con la factura'',to_char(s.erp_pagado-s.siigo_pagado,''FM999G999G999''))
    when s.erp_pagado>s.siigo_pagado+1000 then format(''El ERP tiene $%s en abonos que en Siigo no aparecen pagados''';
begin
 if position('fac_sin_copia' in f)>0 then return; end if;
 if position(r1a in f)=0 or position(r2a in f)=0 or position(r3a in f)=0 or position(r4a in f)=0 or position(r5a in f)=0 then raise exception 'Bloque no encontrado'; end if;
 f:=replace(f,r1a,r1b); f:=replace(f,r2a,r2b); f:=replace(f,r3a,r3b); f:=replace(f,r4a,r4b); f:=replace(f,r5a,r5b);
 execute f;
end $m$;

-- An invoice the ERP itself sent belongs to that contract, even if the copy linked it earlier to another contract of the same client.
do $m$
declare f text:=pg_get_functiondef('private.siigo_historico_enlazar()'::regprocedure);
 a text:='begin
 with c as (';
 b text:='begin
 -- An invoice the ERP itself sent belongs to that contract, even if it was linked earlier to another contract of the same client.
 update public.siigo_historico h set contrato_id=d.contrato_id from public.siigo_documentos d
 where h.tipo=''factura'' and d.sede_id=h.sede_id and d.tipo=''factura'' and d.estado=''enviado'' and d.siigo_numero=h.numero and d.contrato_id is not null
  and h.contrato_id is distinct from d.contrato_id;
 with c as (';
begin
 if position('An invoice the ERP itself sent' in f)>0 then return; end if;
 if position(a in f)=0 then raise exception 'No se encontró el inicio del enlace'; end if;
 execute replace(f,a,b);
end $m$;
