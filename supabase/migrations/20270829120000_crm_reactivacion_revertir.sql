-- Un seguimiento automático de la IA que Meta rechaza por el pago de la cuenta de WhatsApp (131042)
-- no cuenta como intento ni cierra a la clienta: se recalculan los intentos con los que sí salieron.
create or replace function private.crm_reactivacion_recalcular(p_conv uuid, p_desde timestamptz)
returns void language plpgsql security definer set search_path='' as $f$
declare w public.whatsapp_conversaciones; n int; ult timestamptz;
begin
 select * into w from public.whatsapp_conversaciones where id=p_conv for update;
 if w.id is null or coalesce(w.etiqueta,'') in ('aliado','reclamo') then return; end if;
 select count(*), max(m.created_at) into n, ult from public.whatsapp_mensajes m
  where m.conversacion_id=w.id and m.origen='ia' and m.tipo='template' and m.estado<>'failed'
   and m.created_at>coalesce(w.ultimo_entrante_at,'-infinity');
 update public.whatsapp_conversaciones set reactivacion_n=n, reactivacion_at=case when n>0 then ult end,
  cierre_crm_at=case when cierre_crm_at>=p_desde then null else cierre_crm_at end
 where id=w.id;
end $f$;

create or replace function public.crm_reactivacion_revertir(p_wa_id text)
returns void language plpgsql security definer set search_path='' as $f$
declare m public.whatsapp_mensajes;
begin
 select * into m from public.whatsapp_mensajes where wa_id=p_wa_id and origen='ia' and tipo='template' and estado='failed' limit 1;
 if m.id is null then return; end if;
 if not exists(select 1 from public.whatsapp_conversaciones w where w.id=m.conversacion_id
   and w.reactivacion_at between m.created_at-interval '10 minutes' and m.created_at+interval '10 minutes') then return; end if;
 perform private.crm_reactivacion_recalcular(m.conversacion_id, m.created_at-interval '10 minutes');
end $f$;
revoke all on function public.crm_reactivacion_revertir(text) from public, anon, authenticated;
revoke all on function private.crm_reactivacion_recalcular(uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.crm_reactivacion_revertir(text) to service_role;
