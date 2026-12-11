-- Descartar un chat de WhatsApp (orden del dueño 11/12/2026): sale de la lista, la IA no contesta y no recibe mensajes automáticos.
-- Si la clienta vuelve a escribir, el chat regresa solo. Reversible: drop trigger whatsapp_mensajes_reabrir_descartado, drop columns descartado_*.
alter table public.whatsapp_conversaciones
 add column if not exists descartado_at timestamptz,
 add column if not exists descartado_por uuid,
 add column if not exists descartado_motivo text;

create or replace function private.whatsapp_reabrir_descartado()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
 if new.direccion='entrante' then
  update public.whatsapp_conversaciones set descartado_at=null,descartado_por=null,descartado_motivo=null,ia_pausada=false,ia_pausada_at=null,ia_pausada_por=null
  where id=new.conversacion_id and descartado_at is not null;
 end if;
 return new;
end $function$;
drop trigger if exists whatsapp_mensajes_reabrir_descartado on public.whatsapp_mensajes;
create trigger whatsapp_mensajes_reabrir_descartado after insert on public.whatsapp_mensajes for each row execute function private.whatsapp_reabrir_descartado();

-- Automatic messages skip discarded chats.
do $m$
declare fn text; f text;
begin
 foreach fn in array array['private.crm_aliados_tomar(integer)','private.crm_empujon_tomar(integer)','private.crm_reactivacion_tomar(integer)'] loop
  f:=pg_get_functiondef(fn::regprocedure);
  if position('not w.ia_pausada and not w.ia_atender' in f)=0 then raise exception 'Regla no encontrada en %',fn; end if;
  execute replace(f,'not w.ia_pausada and not w.ia_atender','not w.ia_pausada and not w.ia_atender and w.descartado_at is null');
 end loop;
 f:=pg_get_functiondef('private.seguimientos_auto_tomar(integer)'::regprocedure);
 if position('(w.ia_atender or w.etiqueta=''reclamo''' in f)=0 then raise exception 'Regla no encontrada en seguimientos'; end if;
 execute replace(f,'(w.ia_atender or w.etiqueta=''reclamo''','(w.ia_atender or w.descartado_at is not null or w.etiqueta=''reclamo''');
end $m$;
