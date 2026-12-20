-- Marketing › Campañas (WhatsApp): campañas a clientas de Primeras visitas que no asistieron o no alquilaron.
-- Reutiliza la cola primeras_citas_mensajes (tipo promo_campana*), promociones y la plantilla ambar_seguimiento_promo_botones.
-- Aditivo. Reversión:
--   drop trigger campana_autopausa on public.primeras_citas_mensajes; drop function private.campana_autopausa();
--   drop function public.campana_contar(jsonb), public.campana_crear(text,uuid,jsonb,date,int,time,time,text,text),
--     public.campana_accion(uuid,text), public.campana_resultados(), public.campana_clientas(uuid), public.campana_imagen(text),
--     private.campana_candidatas(jsonb), private.campana_programar(uuid), private.campana_embudo(uuid,uuid);
--   restaurar public.tomar_mensaje_primera_cita() sin el filtro de campaña;
--   alter table public.primeras_citas_mensajes drop column campana_id; drop table public.campanas;
--   drop policy campanas_imagen_subir on storage.objects;

create table if not exists public.campanas(
 id uuid primary key default gen_random_uuid(),
 nombre text not null check (length(trim(nombre)) between 3 and 120),
 estado text not null default 'activa' check (estado in ('activa','pausada','cancelada')),
 motivo_pausa text,
 promocion_id uuid references public.promociones(id),
 plantilla text not null default 'ambar_seguimiento_promo_botones',
 imagen_url text,
 imagen_texto text,
 segmento jsonb not null default '{}'::jsonb,
 inicio date not null,
 por_dia int not null default 60 check (por_dia between 1 and 250),
 hora_inicio time not null default '10:00',
 hora_fin time not null default '12:00' check (hora_fin>hora_inicio),
 total int not null default 0,
 creada_por uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.campanas enable row level security;
drop policy if exists campanas_leer on public.campanas;
create policy campanas_leer on public.campanas for select to authenticated using (public.es_admin());
drop trigger if exists campanas_historial on public.campanas;
create trigger campanas_historial after insert or update or delete on public.campanas for each row execute function private.config_historial();

alter table public.primeras_citas_mensajes add column if not exists campana_id uuid references public.campanas(id);
create index if not exists primeras_citas_mensajes_campana_idx on public.primeras_citas_mensajes(campana_id) where campana_id is not null;

-- Imagen de la campaña (se envía cuando la clienta toca «Quiero mi cita»): solo administración, carpeta campanas/.
drop policy if exists campanas_imagen_subir on storage.objects;
create policy campanas_imagen_subir on storage.objects for insert to authenticated
 with check (bucket_id='contenido_marketing' and name like 'campanas/%' and public.es_admin());

-- Clientas del segmento (una por teléfono, su visita más reciente) y por qué se excluye cada una.
create or replace function private.campana_candidatas(p jsonb) returns table(cita_id uuid,telefono text,sede_id uuid,motivo text)
language sql stable security definer set search_path='' as $$
 with c as (
  select distinct on (right(regexp_replace(pc.telefono,'\D','','g'),10)) pc.id,right(regexp_replace(pc.telefono,'\D','','g'),10) t,pc.sede_id,pc.created_at,pc.resultado_comercial
  from public.primeras_citas pc
  where length(regexp_replace(coalesce(pc.telefono,''),'\D','','g'))>=10
   and (coalesce(p->>'sede','')='' or pc.sede_id=(p->>'sede')::uuid)
   and (coalesce(p->>'tipo','')='' or (p->>'tipo'='XV' and pc.tipo_vestido in ('Quince','XV años')) or pc.tipo_vestido=p->>'tipo')
   and ((coalesce(p->>'resultado','ambas') in ('no_asistio','ambas') and pc.estado='no_asistio')
     or (coalesce(p->>'resultado','ambas') in ('no_alquilo','ambas') and pc.estado in ('no_cerro','seguimiento')))
   and (coalesce(p->>'desde','')='' or pc.fecha>=(p->>'desde')::date)
   and (coalesce(p->>'hasta','')='' or pc.fecha<=(p->>'hasta')::date)
  order by right(regexp_replace(pc.telefono,'\D','','g'),10),pc.fecha desc,pc.created_at desc)
 select c.id,c.t,c.sede_id,
  case when c.resultado_comercial='NO CONTACTAR' or exists(select 1 from public.autorizaciones_datos a where right(regexp_replace(coalesce(a.telefono,''),'\D','','g'),10)=c.t and a.comercial_revocada_at is not null) then 'Pidió no recibir más'
   when exists(select 1 from public.contratos k where (right(regexp_replace(coalesce(k.cliente_whatsapp,''),'\D','','g'),10)=c.t or right(regexp_replace(coalesce(k.whatsapp,''),'\D','','g'),10)=c.t or k.primera_cita_id=c.id)
     and k.created_at>=c.created_at and lower(coalesce(k.estado,'')) not in ('cancelado','anulado','borrador')) then 'Ya alquiló'
   when exists(select 1 from public.primeras_citas y where right(regexp_replace(coalesce(y.telefono,''),'\D','','g'),10)=c.t and y.estado in ('agendada','confirmada')) then 'Ya tiene una cita agendada'
   when exists(select 1 from public.primeras_citas_mensajes m join public.primeras_citas x on x.id=m.cita_id
     where m.tipo like 'promo_campana%' and right(regexp_replace(coalesce(x.telefono,''),'\D','','g'),10)=c.t
      and ((m.estado in ('pendiente','error') and not exists(select 1 from public.campanas k where k.id=m.campana_id and k.estado='cancelada'))
        or (m.estado='enviado' and m.programado_at>now()-interval '7 days'))) then 'Ya está en otra campaña o recibió una esta semana'
  end
 from c;
$$;
revoke all on function private.campana_candidatas(jsonb) from public;

create or replace function public.campana_contar(p_segmento jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if not public.es_admin() then raise exception 'Solo administración.' using errcode='42501'; end if;
 select jsonb_build_object('incluidas',count(*) filter (where motivo is null),'excluidas',count(*) filter (where motivo is not null),
  'motivos',coalesce((select jsonb_object_agg(motivo,n) from (select motivo,count(*) n from private.campana_candidatas(p_segmento) where motivo is not null group by 1) x),'{}'::jsonb))
 into r from private.campana_candidatas(p_segmento);
 return r;
end $$;

-- Reparte los mensajes pendientes: «por_dia» cada día dentro del horario, desde el inicio (o desde ahora si ya pasó).
create or replace function private.campana_programar(p_id uuid) returns timestamptz language plpgsql security definer set search_path='' as $$
declare k public.campanas; ahora timestamp:=now() at time zone 'America/Bogota'; d0 date; paso interval; fin timestamptz;
begin
 select * into k from public.campanas where id=p_id;
 d0:=greatest(k.inicio,ahora::date);
 if d0=ahora::date and ahora::time>=k.hora_fin then d0:=d0+1; end if;
 paso:=greatest(interval '1 minute',(k.hora_fin-k.hora_inicio)/k.por_dia);
 with q as (select id,row_number() over (order by programado_at,id)-1 n from public.primeras_citas_mensajes where campana_id=p_id and estado in ('pendiente','error'))
 update public.primeras_citas_mensajes m set programado_at=greatest(((d0+(q.n/k.por_dia)::int)+k.hora_inicio) at time zone 'America/Bogota'+(q.n%k.por_dia)*paso,now()),updated_at=now()
 from q where m.id=q.id;
 select max(programado_at) into fin from public.primeras_citas_mensajes where campana_id=p_id and estado in ('pendiente','error');
 return fin;
end $$;
revoke all on function private.campana_programar(uuid) from public;

create or replace function public.campana_crear(p_nombre text,p_promocion uuid,p_segmento jsonb,p_inicio date,p_por_dia int,p_hora_inicio time,p_hora_fin time,p_imagen_url text default null,p_imagen_texto text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v uuid; n int; fin timestamptz; hoy date:=(now() at time zone 'America/Bogota')::date;
begin
 if not public.es_admin() then raise exception 'Solo administración puede crear campañas.' using errcode='42501'; end if;
 if not exists(select 1 from public.promociones where id=p_promocion and activo and hoy<=hasta and coalesce(p_inicio,hoy)<=hasta) then raise exception 'Elige una promoción activa que siga vigente en la fecha de inicio.'; end if;
 if p_inicio is null or p_inicio<hoy then raise exception 'La fecha de inicio no puede ser anterior a hoy.'; end if;
 if p_hora_fin<=p_hora_inicio then raise exception 'La hora final debe ser después de la inicial.'; end if;
 insert into public.campanas(nombre,promocion_id,segmento,inicio,por_dia,hora_inicio,hora_fin,imagen_url,imagen_texto,creada_por)
 values(trim(p_nombre),p_promocion,coalesce(p_segmento,'{}'::jsonb),p_inicio,p_por_dia,p_hora_inicio,p_hora_fin,nullif(trim(p_imagen_url),''),nullif(trim(p_imagen_texto),''),auth.uid()) returning id into v;
 insert into public.primeras_citas_mensajes(cita_id,revision,tipo,programado_at,estado,campana_id)
 select c.cita_id,pc.revision,'promo_campana_'||left(replace(v::text,'-',''),8),now(),'pendiente',v
 from private.campana_candidatas(p_segmento) c join public.primeras_citas pc on pc.id=c.cita_id where c.motivo is null;
 get diagnostics n=row_count;
 if n=0 then raise exception 'No hay clientas para escribir con este segmento.'; end if;
 update public.campanas set total=n where id=v;
 fin:=private.campana_programar(v);
 return jsonb_build_object('id',v,'total',n,'fin',fin);
end $$;

create or replace function public.campana_accion(p_id uuid,p_accion text) returns jsonb language plpgsql security definer set search_path='' as $$
declare n int:=0; e text;
begin
 if not public.es_admin() then raise exception 'Solo administración.' using errcode='42501'; end if;
 select estado into e from public.campanas where id=p_id;
 if e is null then raise exception 'Campaña no encontrada.'; end if;
 if p_accion='pausar' and e='activa' then
  update public.campanas set estado='pausada',motivo_pausa='Pausada por administración.',updated_at=now() where id=p_id;
 elsif p_accion='reanudar' and e='pausada' then
  update public.campanas set estado='activa',motivo_pausa=null,updated_at=now() where id=p_id;
  perform private.campana_programar(p_id);
 elsif p_accion='cancelar' and e in ('activa','pausada') then
  update public.campanas set estado='cancelada',updated_at=now() where id=p_id;
  update public.primeras_citas_mensajes set estado='omitido',error='Campaña cancelada',updated_at=now() where campana_id=p_id and estado in ('pendiente','error');
  get diagnostics n=row_count;
 elsif p_accion='reintentar' and e in ('activa','pausada') then
  update public.primeras_citas_mensajes set estado='pendiente',intentos=0,error=null,error_codigo=null,error_detalle=null,entrega_estado=null,updated_at=now()
  where campana_id=p_id and (estado='error' or (estado='revisar' and (entrega_estado='failed' or error_codigo is not null)));
  get diagnostics n=row_count;
  perform private.campana_programar(p_id);
 else raise exception 'Esta acción no aplica al estado actual de la campaña.';
 end if;
 return jsonb_build_object('ok',true,'mensajes',n);
end $$;

-- Embudo de una campaña (toda o una sede): mensajes, respuestas, citas nuevas, asistencias y contratos después del mensaje.
create or replace function private.campana_embudo(p_id uuid,p_sede uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with m as (select m.estado,m.entrega_estado,m.respondido_at,m.programado_at,c.id cid,right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10) t
  from public.primeras_citas_mensajes m join public.primeras_citas c on c.id=m.cita_id where m.campana_id=p_id and (p_sede is null or c.sede_id=p_sede)),
 e as (select * from m where estado='enviado'),
 ci as (select distinct y.id,y.estado from e join public.primeras_citas y on right(regexp_replace(coalesce(y.telefono,''),'\D','','g'),10)=e.t and y.created_at>=e.programado_at and y.id<>e.cid),
 ko as (select distinct k.id,k.valor_total,k.promocion_id from e join public.contratos k on (right(regexp_replace(coalesce(k.cliente_whatsapp,''),'\D','','g'),10)=e.t or right(regexp_replace(coalesce(k.whatsapp,''),'\D','','g'),10)=e.t)
  and k.created_at>=e.programado_at and lower(coalesce(k.estado,'')) not in ('cancelado','anulado','borrador'))
 select jsonb_build_object(
  'total',(select count(*) from m),'pendientes',(select count(*) from m where estado in ('pendiente','enviando')),
  'enviadas',(select count(*) from e),'entregadas',(select count(*) from e where entrega_estado in ('delivered','read')),'leidas',(select count(*) from e where entrega_estado='read'),
  'fallidas',(select count(*) from m where estado in ('revisar','error')),'omitidas',(select count(*) from m where estado='omitido'),
  'respondieron',(select count(*) from e where respondido_at is not null),
  'bajas',(select count(*) from e where exists(select 1 from public.autorizaciones_datos a where right(regexp_replace(coalesce(a.telefono,''),'\D','','g'),10)=e.t and a.comercial_revocada_at>=e.programado_at)),
  'citas',(select count(*) from ci),'asistieron',(select count(*) from ci where estado in ('asistio','no_cerro','seguimiento')),
  'contratos',(select count(*) from ko),'con_codigo',(select count(*) from ko where promocion_id=(select promocion_id from public.campanas where id=p_id)),
  'ventas',(select coalesce(sum(valor_total),0) from ko));
$$;
revoke all on function private.campana_embudo(uuid,uuid) from public;

create or replace function public.campana_resultados() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if not public.es_admin() then raise exception 'Solo administración.' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',k.id,'nombre',k.nombre,'estado',k.estado,'motivo_pausa',k.motivo_pausa,'promocion',p.nombre,'codigo',p.codigo,'hasta',p.hasta,
  'inicio',k.inicio,'por_dia',k.por_dia,'hora_inicio',to_char(k.hora_inicio,'HH24:MI'),'hora_fin',to_char(k.hora_fin,'HH24:MI'),'total',k.total,'created_at',k.created_at,'segmento',k.segmento,
  'fin',(select max(programado_at) from public.primeras_citas_mensajes where campana_id=k.id and estado in ('pendiente','error')),
  'embudo',private.campana_embudo(k.id,null),
  'sedes',(select coalesce(jsonb_agg(jsonb_build_object('sede',s.nombre,'embudo',private.campana_embudo(k.id,s.id)) order by s.nombre),'[]'::jsonb) from public.sedes s
    where exists(select 1 from public.primeras_citas_mensajes m join public.primeras_citas c on c.id=m.cita_id where m.campana_id=k.id and c.sede_id=s.id)))
  order by k.created_at desc),'[]'::jsonb)
 into r from public.campanas k left join public.promociones p on p.id=k.promocion_id;
 return r;
end $$;

create or replace function public.campana_clientas(p_id uuid) returns table(nombre text,sede text,telefono text,estado text,entrega text,respondio boolean,programado_at timestamptz,cita boolean,contrato boolean,error text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.es_admin() then raise exception 'Solo administración.' using errcode='42501'; end if;
 return query
 select c.cliente_nombre::text,s.nombre::text,right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10),m.estado,m.entrega_estado,m.respondido_at is not null,m.programado_at,
  m.estado='enviado' and exists(select 1 from public.primeras_citas y where right(regexp_replace(coalesce(y.telefono,''),'\D','','g'),10)=right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10) and y.created_at>=m.programado_at and y.id<>c.id),
  m.estado='enviado' and exists(select 1 from public.contratos k where (right(regexp_replace(coalesce(k.cliente_whatsapp,''),'\D','','g'),10)=right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10)
   or right(regexp_replace(coalesce(k.whatsapp,''),'\D','','g'),10)=right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10)) and k.created_at>=m.programado_at and lower(coalesce(k.estado,'')) not in ('cancelado','anulado','borrador')),
  m.error
 from public.primeras_citas_mensajes m join public.primeras_citas c on c.id=m.cita_id left join public.sedes s on s.id=c.sede_id
 where m.campana_id=p_id order by m.programado_at;
end $$;

-- Imagen de la última campaña que recibió este teléfono (para el botón «Quiero mi cita»). Solo el servidor.
create or replace function public.campana_imagen(p_telefono text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('url',k.imagen_url,'texto',k.imagen_texto) from public.primeras_citas_mensajes m join public.primeras_citas c on c.id=m.cita_id join public.campanas k on k.id=m.campana_id
 where m.estado='enviado' and right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10)=right(regexp_replace(coalesce(p_telefono,''),'\D','','g'),10)
 order by m.programado_at desc limit 1;
$$;
revoke all on function public.campana_imagen(text) from public,anon,authenticated;
grant execute on function public.campana_imagen(text) to service_role;

-- Pausa automática cuando Meta no puede cobrar, bloquea la cuenta o la plantilla no está aprobada.
create or replace function private.campana_autopausa() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.error_codigo in (131042,131031) or new.error_codigo between 132000 and 132999 then
  update public.campanas set estado='pausada',updated_at=now(),motivo_pausa=case when new.error_codigo=131042 then 'Pausada sola: Meta no pudo cobrar los mensajes. Revisa el método de pago de WhatsApp y toca Reanudar y Reintentar fallidas.'
   when new.error_codigo=131031 then 'Pausada sola: Meta bloqueó la cuenta de WhatsApp.' else 'Pausada sola: la plantilla del mensaje no está aprobada en Meta.' end
  where id=new.campana_id and estado='activa';
 end if;
 return null;
end $$;
drop trigger if exists campana_autopausa on public.primeras_citas_mensajes;
create trigger campana_autopausa after insert or update of error_codigo on public.primeras_citas_mensajes for each row
 when (new.campana_id is not null and new.error_codigo is not null) execute function private.campana_autopausa();

-- La cola no toma mensajes de campañas pausadas o canceladas.
do $m$
declare f text:=pg_get_functiondef('public.tomar_mensaje_primera_cita()'::regprocedure);
 viejo text:='where estado in (''pendiente'',''error'') and intentos<3 and programado_at<=now() order by programado_at';
 nuevo text:='where estado in (''pendiente'',''error'') and intentos<3 and programado_at<=now() and (campana_id is null or exists(select 1 from public.campanas k where k.id=public.primeras_citas_mensajes.campana_id and k.estado=''activa'')) order by programado_at';
begin
 if position('public.campanas' in f)=0 then
  if position(viejo in f)=0 then raise exception 'tomar_mensaje_primera_cita: no se encontró el texto a reemplazar'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;

-- La campaña del 30 % que ya está corriendo pasa al módulo con sus mensajes.
do $m$
declare v uuid; p uuid;
begin
 if exists(select 1 from public.primeras_citas_mensajes where tipo='promo_campana' and campana_id is null) then
  select id into p from public.promociones where codigo='VUELVE30' limit 1;
  insert into public.campanas(nombre,promocion_id,segmento,inicio,por_dia,hora_inicio,hora_fin,imagen_url,imagen_texto,total)
  values('¿Y si todavía puede ser tuyo? · 30 %',p,'{"resultado":"ambas"}',
   coalesce((select min(programado_at at time zone 'America/Bogota')::date from public.primeras_citas_mensajes where tipo='promo_campana'),current_date),60,'10:00','12:00',
   '/campanas/vuelve30.jpg','Tu 30% de descuento en tu nueva factura de alquiler de vestidos de gala y XV, hasta el 31 de diciembre 💛',
   (select count(*) from public.primeras_citas_mensajes where tipo='promo_campana')) returning id into v;
  update public.primeras_citas_mensajes set campana_id=v where tipo='promo_campana' and campana_id is null;
 end if;
end $m$;
