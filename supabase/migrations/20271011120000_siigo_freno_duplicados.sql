-- Freno antiduplicados de Siigo (orden del dueño, 30/12/2026): la contadora registraba a mano en Siigo y el ERP volvía a enviar lo mismo
-- (11 casos: devoluciones de depósito y recibos). Antes de enviar un anticipo, un recibo de abono o una devolución de depósito, el ERP busca en la
-- copia de Siigo (siigo_historico) un documento del mismo cliente, por el mismo valor, a 10 días o menos, que no sea de un envío del ERP. Si lo hay,
-- no envía: queda «Posible duplicado» en Novedades contables con «Ya está en Siigo» (el mismo) o «Enviar igual» (es otro). Reversible.
create or replace function public.siigo_duplicado_de(p_id uuid) returns text language plpgsql stable security definer set search_path='' as $$
declare d public.siigo_documentos; doc text; v numeric; f date; n text;
begin
 select * into d from public.siigo_documentos where id=p_id;
 if d.id is null or d.tipo not in ('anticipo','recibo_caja','devolucion_anticipo') or coalesce((d.datos->>'forzar')::boolean,false) then return null; end if;
 select regexp_replace(coalesce(c.cliente_documento,''),'\D','','g') into doc from public.contratos c where c.id=d.contrato_id;
 v:=coalesce(nullif(d.datos->>'valor','')::numeric,nullif(d.datos->>'total','')::numeric);
 f:=coalesce(nullif(d.datos->>'fecha','')::date,d.created_at::date);
 if coalesce(doc,'')='' or v is null then return null; end if;
 select h.numero into n from public.siigo_historico h
 where h.sede_id=d.sede_id and regexp_replace(coalesce(h.tercero_doc,''),'\D','','g')=doc and abs(h.fecha-f)<=10
  and not exists(select 1 from public.siigo_documentos x where x.sede_id=h.sede_id and x.siigo_numero=h.numero)
  and coalesce(h.datos->>'observations','') not ilike '%ERP Ámbar%'
  and case d.tipo
   when 'anticipo' then h.tipo='recibo' and h.datos->>'type'='AdvancePayment' and abs(h.total-v)<1
   when 'recibo_caja' then h.tipo='recibo' and coalesce(h.datos->>'type','')<>'AdvancePayment' and abs(h.total-v)<1
   else h.tipo='comprobante' and exists(select 1 from jsonb_array_elements(case when jsonb_typeof(h.datos->'items')='array' then h.datos->'items' else '[]'::jsonb end) it
    where it->'account'->>'code' like '2805%' and it->'account'->>'movement'='Debit' and abs((it->>'value')::numeric-v)<1) end
 order by abs(h.fecha-f), h.numero limit 1;
 return n;
end $$;
revoke all on function public.siigo_duplicado_de(uuid) from public, anon, authenticated;
grant execute on function public.siigo_duplicado_de(uuid) to service_role;

-- «Enviar igual»: contabilidad confirma que no es duplicado y el ERP lo envía (sin volver a frenarlo).
create or replace function public.siigo_documento_accion(p_id uuid, p_accion text) returns void language plpgsql security definer set search_path='' as $$
declare d public.siigo_documentos;
begin
 select * into d from public.siigo_documentos where id=p_id for update;
 if d.id is null or not (public.es_admin() or private.es_finanzas() or private.caja_operar(d.sede_id)) then raise exception 'Documento no disponible.' using errcode='42501'; end if;
 if d.estado='enviado' then raise exception 'Ya está en Siigo: para reversarlo usa nota crédito.'; end if;
 if p_accion='reintentar' then update public.siigo_documentos set estado='pendiente',intentos=0,error=null,updated_at=now() where id=p_id;
 elsif p_accion='enviar_igual' then
  if not (public.es_admin() or private.es_finanzas() or private.lider_contable(d.sede_id)) then raise exception 'Solo administración o contabilidad confirman que no es un duplicado.' using errcode='42501'; end if;
  update public.siigo_documentos set estado='pendiente',intentos=0,error=null,datos=coalesce(datos,'{}'::jsonb)||jsonb_build_object('forzar',true,'forzado_por',auth.uid(),'forzado_at',now()),updated_at=now() where id=p_id;
 elsif p_accion='anular' then update public.siigo_documentos set estado='anulado',error='Anulado en el ERP.',updated_at=now() where id=p_id;
 else raise exception 'Acción no válida.'; end if;
end $$;
