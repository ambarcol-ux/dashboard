-- Un pedido de reseña que Meta no entrega (p. ej. bloqueo por pago, 131042) no cuenta como pedido:
-- queda marcado como fallido y la clienta puede volver a recibirlo.
alter table public.resenas_solicitudes add column if not exists fallida_at timestamptz;

create or replace function private.resena_permitida(p_telefono text, p_email text)
returns boolean language sql stable security definer set search_path='' as $f$
 select not exists(select 1 from public.resenas_solicitudes s where s.created_at>now()-interval '6 months' and s.fallida_at is null
   and ((nullif(right(regexp_replace(coalesce(p_telefono,''),'\D','','g'),10),'') is not null and s.telefono=right(regexp_replace(p_telefono,'\D','','g'),10))
     or (nullif(lower(trim(coalesce(p_email,''))),'') is not null and lower(s.email)=lower(trim(p_email)))))
 and not exists(select 1 from public.whatsapp_conversaciones w where nullif(right(regexp_replace(coalesce(p_telefono,''),'\D','','g'),10),'') is not null
   and right(w.telefono,10)=right(regexp_replace(p_telefono,'\D','','g'),10) and (w.ia_atender or w.etiqueta='reclamo'));
$f$;

create or replace function private.resena_marcar_fallida() returns trigger language plpgsql security definer set search_path='' as $f$
begin
 if new.tipo='resena' and new.error_codigo is not null and new.error_codigo is distinct from old.error_codigo then
  update public.resenas_solicitudes set fallida_at=now()
  where cita_id=new.cita_id and canal='whatsapp' and origen='visita' and fallida_at is null;
 end if;
 return new;
end $f$;
drop trigger if exists resena_fallida on public.primeras_citas_mensajes;
create trigger resena_fallida after update of error_codigo on public.primeras_citas_mensajes
 for each row execute function private.resena_marcar_fallida();
