-- Aviso a las líderes de sede: chats que la IA pasó a una persona («Atender persona») y llevan más de 30 minutos
-- sin respuesta de una asesora. Cada chat se avisa una vez por cada mensaje nuevo de la clienta (aviso_lider_at).
-- Reversible: drop function public.whatsapp_avisos_lider(); alter table … drop column aviso_lider_at; select cron.unschedule('whatsapp-aviso-lideres').

alter table public.whatsapp_conversaciones add column if not exists aviso_lider_at timestamptz;

create or replace function public.whatsapp_avisos_lider()
returns jsonb language sql stable security definer set search_path to '' as $$
 with pend as (
  select w.id, w.sede_id, coalesce(nullif(trim(w.nombre),''),w.telefono) nombre, left(coalesce(w.ia_motivo,''),140) motivo,
   w.ultimo_entrante_at, (w.aviso_lider_at is null or w.aviso_lider_at<w.ultimo_entrante_at) nuevo
  from public.whatsapp_conversaciones w
  where w.ia_atender and w.descartado_at is null and w.sede_id is not null
   and w.ultimo_entrante_at<now()-interval '30 minutes'
   and not exists(select 1 from public.whatsapp_mensajes m where m.conversacion_id=w.id and m.created_at>w.ultimo_entrante_at
    and (m.origen='celular' or (m.origen='erp' and m.enviado_por is not null))))
 select coalesce(jsonb_agg(x),'[]'::jsonb) from (
  select s.id sede_id, s.nombre sede,
   (select coalesce(jsonb_agg(distinct p.email),'[]'::jsonb) from public.usuarios_roles ur join public.profiles p on p.id=ur.usuario_id
     where ur.rol_id='asesora_lider' and p.sede_id=s.id and coalesce(p.activo,true) and p.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') correos,
   count(*) total,
   jsonb_agg(jsonb_build_object('id',pe.id,'nombre',pe.nombre,'motivo',pe.motivo,'desde',pe.ultimo_entrante_at,'nuevo',pe.nuevo) order by pe.ultimo_entrante_at) chats
  from pend pe join public.sedes s on s.id=pe.sede_id
  group by s.id, s.nombre
  having bool_or(pe.nuevo)) x;
$$;
revoke all on function public.whatsapp_avisos_lider() from public, anon, authenticated;
grant execute on function public.whatsapp_avisos_lider() to service_role;

-- Cada 15 minutos en horario de tienda (8:00 a 18:45, hora de Colombia).
select cron.schedule('whatsapp-aviso-lideres','*/15 13-23 * * *',$$
 select net.http_post(
  url:='https://erp.ambarcouture.com/api/whatsapp/aviso-lideres',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='erp_worker_secret')),
  body:='{}'::jsonb,
  timeout_milliseconds:=55000);
$$);
