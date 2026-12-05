-- Cambiar el tipo de factura (electrónica / de ingreso) de un contrato ya facturado. Aditiva.
-- Reversión: drop function public.siigo_cambiar_tipo_factura(uuid,text);
create or replace function public.siigo_cambiar_tipo_factura(p_contrato uuid, p_tipo_factura text) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare c public.contratos; f public.siigo_documentos; actual text; nueva uuid;
 nom text:=case p_tipo_factura when 'ingreso' then 'factura de ingreso' else 'factura electrónica' end;
begin
 select * into c from public.contratos where id=p_contrato;
 if c.id is null or not (public.es_admin() or private.es_finanzas() or private.caja_operar(c.sede_id)) then raise exception 'Contrato no disponible.' using errcode='42501'; end if;
 if p_tipo_factura not in ('electronica','ingreso') then raise exception 'Elige factura electrónica o factura de ingreso.'; end if;
 select * into f from public.siigo_documentos where tipo='factura' and contrato_id=c.id and estado<>'anulado' order by created_at desc limit 1 for update;
 if f.id is null then raise exception 'El contrato aún no tiene factura: usa «Facturar en Siigo».'; end if;
 actual:=coalesce(f.datos->>'tipo_factura','electronica');
 if actual=p_tipo_factura then raise exception 'La factura ya es %.', nom; end if;
 if f.estado in ('pendiente','error') then
  -- Aún no está en Siigo: solo cambia el tipo en la cola.
  update public.siigo_documentos set datos=datos||jsonb_build_object('tipo_factura',p_tipo_factura),estado='pendiente',error=null,intentos=0,updated_at=now() where id=f.id;
  nueva:=f.id;
 else
  if not (public.es_admin() or private.es_finanzas()) then raise exception 'La factura ya está en Siigo: el cambio lo hace administración o contabilidad (lleva nota crédito).' using errcode='42501'; end if;
  if exists(select 1 from public.siigo_documentos where factura_id=f.id and tipo='recibo_caja' and estado='enviado') then
   raise exception 'La factura % ya tiene abonos (recibos de caja) en Siigo: el cambio de tipo lo hace la contadora en Siigo.', coalesce(f.siigo_numero,''); end if;
  perform public.siigo_nota_credito(f.id,'correccion',null,'Cambio a '||nom);
  nueva:=private.siigo_encolar_factura(c.id,p_tipo_factura,coalesce(c.siigo_tipo_venta,f.datos->>'tipo_venta','alquiler'),c.siigo_forma_pago,auth.uid());
  update public.siigo_documentos set factura_id=nueva,updated_at=now() where factura_id=f.id and tipo='recibo_caja' and estado in ('pendiente','error');
 end if;
 update public.contratos set siigo_tipo_factura=p_tipo_factura where id=c.id;
 insert into public.historial_cambios_contrato(contrato_id,usuario_id,motivo,campo) values(c.id,auth.uid(),left(format('Tipo de factura cambiado a %s (factura %s).',nom,coalesce(f.siigo_numero,'aún no enviada')),500),'Siigo tipo de factura');
 return jsonb_build_object('id',nueva);
end $function$;
revoke all on function public.siigo_cambiar_tipo_factura(uuid,text) from public, anon;
grant execute on function public.siigo_cambiar_tipo_factura(uuid,text) to authenticated;
