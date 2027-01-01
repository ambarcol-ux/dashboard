-- Filtro legal de Campañas (orden del dueño, 01/01/2027).
-- Ley 1581 de 2012: la promoción solo va a clientas que autorizaron recibir publicidad (autorizaciones_datos.comercial, vigente).
-- Ley 2300 de 2023: mensajes comerciales de lunes a viernes de 7 a. m. a 7 p. m. y sábados de 8 a. m. a 3 p. m.; nunca domingos ni festivos.
-- Reversible: volver a aplicar las versiones de 20270906120000_campanas_whatsapp.sql.

create or replace function private.campana_candidatas(p jsonb)
 returns table(cita_id uuid, telefono text, sede_id uuid, motivo text)
 language sql stable security definer set search_path to ''
as $function$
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
   when not exists(select 1 from public.autorizaciones_datos a where right(regexp_replace(coalesce(a.telefono,''),'\D','','g'),10)=c.t and a.comercial and a.comercial_revocada_at is null and a.revocada_at is null) then 'No autorizó recibir publicidad'
   when exists(select 1 from public.contratos k where (right(regexp_replace(coalesce(k.cliente_whatsapp,''),'\D','','g'),10)=c.t or right(regexp_replace(coalesce(k.whatsapp,''),'\D','','g'),10)=c.t or k.primera_cita_id=c.id)
     and k.created_at>=c.created_at and lower(coalesce(k.estado,'')) not in ('cancelado','anulado','borrador')) then 'Ya alquiló'
   when exists(select 1 from public.primeras_citas y where right(regexp_replace(coalesce(y.telefono,''),'\D','','g'),10)=c.t and y.estado in ('agendada','confirmada')) then 'Ya tiene una cita agendada'
   when exists(select 1 from public.primeras_citas_mensajes m join public.primeras_citas x on x.id=m.cita_id
     where m.tipo like 'promo_campana%' and right(regexp_replace(coalesce(x.telefono,''),'\D','','g'),10)=c.t
      and ((m.estado in ('pendiente','error') and not exists(select 1 from public.campanas k where k.id=m.campana_id and k.estado='cancelada'))
        or (m.estado='enviado' and m.programado_at>now()-interval '7 days'))) then 'Ya está en otra campaña o recibió una esta semana'
  end
 from c;
$function$;

-- Reparte los mensajes solo en horario legal: cada día usa la parte de «desde–hasta» que cae dentro del horario de la Ley 2300.
create or replace function private.campana_programar(p_id uuid) returns timestamptz language plpgsql security definer set search_path='' as $$
declare k public.campanas; ahora timestamp:=now() at time zone 'America/Bogota'; d date; ini time; fin_h time; paso interval; r record; cupo int:=0; guard int:=0; fin timestamptz;
begin
 select * into k from public.campanas where id=p_id;
 d:=greatest(k.inicio,ahora::date);
 for r in select id from public.primeras_citas_mensajes where campana_id=p_id and estado in ('pendiente','error') order by programado_at,id loop
  guard:=0;
  loop
   guard:=guard+1;
   if guard>800 then raise exception 'El horario de la campaña no cae dentro del horario legal (lunes a viernes 7 a. m.–7 p. m., sábados 8 a. m.–3 p. m.).'; end if;
   if extract(dow from d)=0 or private.festivo_colombia(d) then d:=d+1; cupo:=0; continue; end if;
   ini:=greatest(k.hora_inicio,case when extract(dow from d)=6 then time '08:00' else time '07:00' end);
   fin_h:=least(k.hora_fin,case when extract(dow from d)=6 then time '15:00' else time '19:00' end);
   if d=ahora::date then ini:=greatest(ini,ahora::time); end if;
   if fin_h<=ini or cupo>=k.por_dia then d:=d+1; cupo:=0; continue; end if;
   exit;
  end loop;
  paso:=greatest(interval '1 minute',(fin_h-ini)/k.por_dia);
  update public.primeras_citas_mensajes set programado_at=((d+ini) at time zone 'America/Bogota')+cupo*paso,updated_at=now() where id=r.id;
  cupo:=cupo+1;
 end loop;
 select max(programado_at) into fin from public.primeras_citas_mensajes where campana_id=p_id and estado in ('pendiente','error');
 return fin;
end $$;
revoke all on function private.campana_programar(uuid) from public;

create or replace function public.campana_crear(p_nombre text, p_promocion uuid, p_segmento jsonb, p_inicio date, p_por_dia integer, p_hora_inicio time without time zone, p_hora_fin time without time zone, p_imagen_url text default null::text, p_imagen_texto text default null::text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v uuid; n int; fin timestamptz; hoy date:=(now() at time zone 'America/Bogota')::date;
begin
 if not public.es_admin() then raise exception 'Solo administración puede crear campañas.' using errcode='42501'; end if;
 if not exists(select 1 from public.promociones where id=p_promocion and activo and hoy<=hasta and coalesce(p_inicio,hoy)<=hasta) then raise exception 'Elige una promoción activa que siga vigente en la fecha de inicio.'; end if;
 if p_inicio is null or p_inicio<hoy then raise exception 'La fecha de inicio no puede ser anterior a hoy.'; end if;
 if p_hora_fin<=p_hora_inicio then raise exception 'La hora final debe ser después de la inicial.'; end if;
 if p_hora_inicio<time '07:00' or p_hora_fin>time '19:00' then raise exception 'Por la Ley 2300, las promociones solo salen de lunes a viernes de 7 a. m. a 7 p. m. y los sábados de 8 a. m. a 3 p. m. (nunca domingos ni festivos). Elige un horario entre 7 a. m. y 7 p. m.'; end if;
 insert into public.campanas(nombre,promocion_id,segmento,inicio,por_dia,hora_inicio,hora_fin,imagen_url,imagen_texto,creada_por)
 values(trim(p_nombre),p_promocion,coalesce(p_segmento,'{}'::jsonb),p_inicio,p_por_dia,p_hora_inicio,p_hora_fin,nullif(trim(p_imagen_url),''),nullif(trim(p_imagen_texto),''),auth.uid()) returning id into v;
 insert into public.primeras_citas_mensajes(cita_id,revision,tipo,programado_at,estado,campana_id)
 select c.cita_id,pc.revision,'promo_campana_'||left(replace(v::text,'-',''),8),now(),'pendiente',v
 from private.campana_candidatas(p_segmento) c join public.primeras_citas pc on pc.id=c.cita_id where c.motivo is null;
 get diagnostics n=row_count;
 if n=0 then raise exception 'No hay clientas para escribir con este segmento (solo se incluyen las que autorizaron recibir publicidad).'; end if;
 update public.campanas set total=n where id=v;
 fin:=private.campana_programar(v);
 return jsonb_build_object('id',v,'total',n,'fin',fin);
end $function$;
