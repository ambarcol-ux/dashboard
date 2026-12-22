-- Cruce de saldos ERP–Siigo (orden del dueño, 22/12/2026): por contrato, depósito y documentos de Siigo sin contrato,
-- con motivo y acción recomendada. Solo lee; «Marcar revisado» reutiliza novedades_revisadas. Aviso en Novedades contables.
create or replace function public.siigo_cruce_saldos(p_sede uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare r jsonb;
begin
 if not (public.es_admin() or private.es_finanzas()) then raise exception 'Solo administración y contabilidad.' using errcode='42501'; end if;
 if p_sede is null then raise exception 'Elige una sede.'; end if;
 with k as (
  select c.*, greatest(0,coalesce(c.valor_total,0)-coalesce(c.descuento_plan_ahorro,0))+coalesce(c.total_arreglos,0) valor
  from public.contratos c where c.sede_id=p_sede and lower(coalesce(c.estado,'')) not in ('anulado','borrador','rechazado')
 ), fac as (
  select h.contrato_id, sum(h.total) tot, sum(coalesce((h.datos->>'balance')::numeric,0)) bal, string_agg(h.numero,', ' order by h.fecha) nums
  from public.siigo_historico h where h.sede_id=p_sede and h.tipo='factura' and h.contrato_id is not null group by 1
 ), nc as (
  select h.contrato_id, sum(h.total) tot from public.siigo_historico h where h.sede_id=p_sede and h.tipo='nota_credito' and h.contrato_id is not null group by 1
 ), rec as (
  select h.contrato_id, sum(h.total) filter (where coalesce(h.datos->>'type','')<>'AdvancePayment') abonos
  from public.siigo_historico h where h.sede_id=p_sede and h.tipo='recibo' and h.contrato_id is not null group by 1
 ), ant as (
  -- Deposit receipts: the contract named in the receipt («Contrato X») wins over the automatic link by client.
  select k.id contrato_id, sum(h.total) anticipos from public.siigo_historico h join k on case when coalesce(h.datos->>'observations','') ~* 'Contrato [A-Z]+-[0-9]{4}-[0-9]+' then h.datos->>'observations' ilike '%Contrato '||k.numero_contrato||' %' else h.contrato_id=k.id end
  where h.sede_id=p_sede and h.tipo='recibo' and h.datos->>'type'='AdvancePayment' group by 1
 ), dup as (
  select h.contrato_id, count(*) n from (select contrato_id, tercero_doc, total, fecha, datos->>'type' t, count(*) c from public.siigo_historico where sede_id=p_sede and tipo='recibo' group by 1,2,3,4,5 having count(*)>1) h group by 1
 ), dev as (
  -- Only what moves the deposits account (2805…) counts: debit = returned or retained, credit = put back. Adjustments that do not touch it are ignored.
  select k.id contrato_id, sum(case when it->'account'->>'code' like '2805%' then case when it->'account'->>'movement'='Debit' then (it->>'value')::numeric else -(it->>'value')::numeric end else 0 end) tot
  from public.siigo_historico h join k on h.datos->>'observations' ilike '%Contrato '||k.numero_contrato||' %'
  cross join jsonb_array_elements(case when jsonb_typeof(h.datos->'items')='array' then h.datos->'items' else '[]'::jsonb end) it
  where h.sede_id=p_sede and h.tipo='comprobante' group by 1
 ), pend as (
  select d.contrato_id, count(*) filter (where d.tipo not in ('anticipo','devolucion_anticipo')) n_pago, count(*) filter (where d.tipo in ('anticipo','devolucion_anticipo')) n_dep
  from public.siigo_documentos d where d.sede_id=p_sede and d.estado in ('pendiente','error') and d.contrato_id is not null group by 1
 ), pag as (
  select p.contrato_id, sum(p.valor_pagado) tot from public.pagos p join k on k.id=p.contrato_id where p.anulado_at is null group by 1
 ), sal as (
  select k.id, k.numero_contrato, k.numero_factura, k.cliente_nombre, k.cliente_documento, k.estado, k.valor,
   coalesce(k.saldo,0) erp_saldo, coalesce(pag.tot,0) erp_pagado, fac.tot fac_tot, coalesce(nc.tot,0) nc_tot, fac.bal siigo_saldo, fac.nums,
   coalesce(rec.abonos,0) siigo_abonos, coalesce(pend.n_pago,0) pend, coalesce(dup.n,0) dup
  from k join fac on fac.contrato_id=k.id left join nc on nc.contrato_id=k.id left join rec on rec.contrato_id=k.id
  left join pend on pend.contrato_id=k.id left join pag on pag.contrato_id=k.id left join dup on dup.contrato_id=k.id
 ), dep as (
  select k.id, k.numero_contrato, k.numero_factura, k.cliente_nombre, k.cliente_documento,
   private.deposito_pagado(k.id) erp_pagado,
   coalesce((select sum(d2.monto_devuelto+coalesce(d2.monto_descuento,0)) from public.devoluciones_depositos d2 where d2.contrato_id=k.id and coalesce(lower(d2.estado),'completado') not in ('cancelado','anulado','rechazado')),0) erp_salio,
   coalesce(ant.anticipos,0) siigo_anticipo, coalesce(dev.tot,0) siigo_salio, coalesce(pend.n_dep,0) pend, coalesce(dup.n,0) dup,
   -- A hand-made deposit receipt in Siigo with the same value and date (±10 days) as a payment of the contract is probably that payment.
   exists(select 1 from public.siigo_historico h join public.pagos p on p.contrato_id=k.id and p.anulado_at is null and abs(p.valor_pagado-h.total)<1 and abs(p.fecha_pago::date-h.fecha)<=10
    where h.contrato_id=k.id and h.tipo='recibo' and h.datos->>'type'='AdvancePayment' and coalesce(h.datos->>'observations','') !~* 'Contrato') abono_como_anticipo
  from k left join ant on ant.contrato_id=k.id left join dev on dev.contrato_id=k.id left join pend on pend.contrato_id=k.id left join dup on dup.contrato_id=k.id
  where exists(select 1 from fac where fac.contrato_id=k.id) and (coalesce(ant.anticipos,0)>0 or private.deposito_pagado(k.id)>0)
 ), casos as (
  select 'contrato' grupo, s.id contrato_id, s.numero_contrato contrato, coalesce(s.nums,s.numero_factura) factura, s.cliente_nombre cliente, s.cliente_documento documento,
   s.erp_saldo erp, s.siigo_saldo siigo, s.erp_saldo-s.siigo_saldo dif,
   case when s.pend>0 then 'Hay '||s.pend||' envío(s) a Siigo pendientes o con error de este contrato'
    when abs(s.valor-(s.fac_tot-s.nc_tot))>1000 then format('El valor del contrato ($%s) no es el de la factura en Siigo ($%s)',to_char(s.valor,'FM999G999G999'),to_char(s.fac_tot-s.nc_tot,'FM999G999G999'))
    when s.siigo_abonos>s.erp_pagado+1000 then format('Siigo tiene $%s más en recibos que los abonos del ERP%s',to_char(s.siigo_abonos-s.erp_pagado,'FM999G999G999'),case when s.dup>0 then ' (hay un recibo posiblemente repetido)' else '' end)
    when s.erp_pagado>s.siigo_abonos+1000 then format('El ERP tiene $%s en abonos que no tienen recibo en Siigo',to_char(s.erp_pagado-s.siigo_abonos,'FM999G999G999'))
    when abs(s.erp_saldo-s.siigo_saldo)<=1000 then 'Diferencia por redondeo'
    else 'Los abonos coinciden, pero en Siigo hay recibos o anticipos sin cruzar con la factura' end motivo,
   case when s.pend>0 then 'En Novedades contables › Documento con error toca Reintentar; si está pendiente, se envía solo.'
    when abs(s.valor-(s.fac_tot-s.nc_tot))>1000 then 'Si el contrato está bien, la contadora corrige la factura en Siigo (corrección o nota crédito). Si el error está en el contrato, corrige su valor en el ERP.'
    when s.siigo_abonos>s.erp_pagado+1000 then 'Busca el recibo que sobra en Siigo: si el pago es real, regístralo como abono en el contrato; si está repetido, anúlalo en Siigo.'
    when s.erp_pagado>s.siigo_abonos+1000 then 'Revisa los abonos del contrato: el que no tenga recibo, regístralo en Siigo (si se pagó antes de conectar Siigo, lo hace la contadora).'
    when abs(s.erp_saldo-s.siigo_saldo)<=1000 then 'No requiere acción; si quieres, ajústalo a mano en Siigo.'
    else 'En Siigo, cruza el recibo o el anticipo con la factura '||coalesce(s.nums,'')||'.' end accion
  from sal s where abs(s.erp_saldo-s.siigo_saldo)>0 or abs(s.valor-(s.fac_tot-s.nc_tot))>1000
  union all
  select 'deposito', d.id, d.numero_contrato, d.numero_factura, d.cliente_nombre, d.cliente_documento,
   d.erp_pagado-d.erp_salio, d.siigo_anticipo-d.siigo_salio, (d.erp_pagado-d.erp_salio)-(d.siigo_anticipo-d.siigo_salio),
   case when d.pend>0 then 'Hay '||d.pend||' envío(s) del depósito a Siigo pendientes o con error'
    when d.siigo_anticipo>d.erp_pagado+1000 and d.abono_como_anticipo then format('Siigo tiene $%s como depósito, pero un recibo de anticipo parece ser un abono del contrato (mismo valor y fecha)',to_char(d.siigo_anticipo-d.erp_pagado,'FM999G999G999'))
    when d.siigo_anticipo>d.erp_pagado+1000 then format('Siigo tiene el depósito por $%s y el ERP por $%s%s',to_char(d.siigo_anticipo,'FM999G999G999'),to_char(d.erp_pagado,'FM999G999G999'),case when d.dup>0 then ' (posible depósito registrado dos veces)' else '' end)
    when d.erp_pagado>d.siigo_anticipo+1000 then format('Depósito de $%s en el ERP sin anticipo en Siigo (Siigo tiene $%s)',to_char(d.erp_pagado,'FM999G999G999'),to_char(d.siigo_anticipo,'FM999G999G999'))
    when d.erp_salio>d.siigo_salio+1000 then format('El ERP devolvió o retuvo $%s del depósito y Siigo solo tiene $%s: en Siigo queda como saldo a favor de la clienta',to_char(d.erp_salio,'FM999G999G999'),to_char(d.siigo_salio,'FM999G999G999'))
    when d.siigo_salio>d.erp_salio+1000 then format('Siigo tiene una devolución de $%s que no está en el ERP',to_char(d.siigo_salio-d.erp_salio,'FM999G999G999'))
    else 'Diferencia por redondeo' end,
   case when d.pend>0 then 'En Novedades contables › Documento con error toca Reintentar.'
    when d.siigo_anticipo>d.erp_pagado+1000 and d.abono_como_anticipo then 'La contadora cambia ese recibo en Siigo de anticipo a abono de la factura (o lo cruza con la factura).'
    when d.siigo_anticipo>d.erp_pagado+1000 then 'Si el depósito real es el del ERP, anula en Siigo el recibo de anticipo que sobra; si es el de Siigo, corrige el valor en Devoluciones de depósitos › Editar.'
    when d.erp_pagado>d.siigo_anticipo+1000 then 'Registra en Siigo el recibo de anticipo del depósito (la contadora, si se pagó antes de conectar Siigo).'
    when d.erp_salio>d.siigo_salio+1000 then 'Registra en Siigo la devolución (o la retención por daños) con el comprobante del ERP, para cruzar el anticipo.'
    when d.siigo_salio>d.erp_salio+1000 then 'Registra la devolución en Devoluciones de depósitos con su comprobante, o anúlala en Siigo si no se hizo.'
    else 'No requiere acción.' end
  from dep d where abs((d.erp_pagado-d.erp_salio)-(d.siigo_anticipo-d.siigo_salio))>0
  union all
  select 'sin_contrato', null, null, h.numero, h.tercero_nombre, h.tercero_doc, null, case when h.tipo='factura' then coalesce((h.datos->>'balance')::numeric,0) else h.total end, null,
   case when h.tipo='factura' then 'Factura de Siigo sin contrato en el ERP' else 'Recibo de Siigo sin contrato en el ERP' end,
   case when h.tipo='factura' then 'Si es de un contrato, vincúlala en Facturación por sede › Facturas hechas a mano. Si es una venta u otro servicio, márcala revisada.' else 'Si es abono de un contrato, revisa que el contrato tenga ese abono y que la factura esté vinculada. Si no corresponde, márcalo revisado.' end
  from public.siigo_historico h where h.sede_id=p_sede and h.tipo in ('factura','recibo') and h.contrato_id is null
 )
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('clave','cruce:'||c.grupo||':'||coalesce(c.contrato_id::text,c.factura,'')||':'||round(coalesce(c.dif,c.siigo,0))) order by c.grupo, abs(coalesce(c.dif,0)) desc),'[]'::jsonb) into r
 from casos c where not exists(select 1 from public.novedades_revisadas v where v.clave='cruce:'||c.grupo||':'||coalesce(c.contrato_id::text,c.factura,'')||':'||round(coalesce(c.dif,c.siigo,0)));
 return r;
end $f$;
grant execute on function public.siigo_cruce_saldos(uuid) to authenticated;

do $m$
declare f text;
begin
 f:=pg_get_functiondef('public.novedad_marcar_revisada(text,text)'::regprocedure);
 if position('(''dif'',''depfin'',''desliq'',''valfac'',''sinfac'')' in f)=0 then raise exception 'novedad_marcar_revisada cambió'; end if;
 execute replace(f,'(''dif'',''depfin'',''desliq'',''valfac'',''sinfac'')','(''dif'',''depfin'',''desliq'',''valfac'',''sinfac'',''cruce'')');
 f:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure);
 if position(') z(c1,c2,c3,c4,c5,c6,c7,c8,c9,c10)' in f)=0 then raise exception 'novedades_contables cambió'; end if;
 execute replace(f,') z(c1,c2,c3,c4,c5,c6,c7,c8,c9,c10)',$x$ union all select 'crucesede:'||s.id, 'Diferencias de saldo con Siigo', s.nombre::text, s.id, x.n||' caso(s) por revisar', 'Cada caso trae el motivo y qué hacer: Cierres de caja › Cuadre con Siigo › Saldos con Siigo.', '/dashboard/caja?vista=siigo&cruce=1&sede='||s.id, 'Contabilidad', false, hoy from public.sedes s cross join lateral (select jsonb_array_length(public.siigo_cruce_saldos(s.id)) n) x where todo and s.id=any(sedes) and x.n>0 ) z(c1,c2,c3,c4,c5,c6,c7,c8,c9,c10)$x$);
end $m$;
-- (aplicado también: el enlace del aviso abre directo «Saldos con Siigo» con &cruce=1)
