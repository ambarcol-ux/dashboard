-- Seguimientos más limpios (orden del dueño 23/12/2026). Reversible: drop trigger + volver a la versión anterior de replanificar_seguimientos; los seguimientos quitados quedan con anulado_at (no se borra nada).
-- Cuántas etapas merece una cita: 0 = ninguna, null = las normales.
create or replace function private.seguimiento_limite(p_cita uuid) returns int language sql stable security definer set search_path = '' as $f$
 with c as (select c.*, right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10) tel from public.primeras_citas c where c.id=p_cita)
 select case
  when c.estado='cancelada' then 0
  -- Ya agendó otra cita después: volvió sola.
  when c.tel<>'' and exists(select 1 from public.primeras_citas x where x.id<>c.id and x.created_at>c.created_at and right(regexp_replace(coalesce(x.telefono,''),'\D','','g'),10)=c.tel) then 0
  -- Tocó «No puedo» en el recordatorio y no asistió.
  when c.estado='no_asistio' and exists(select 1 from public.primeras_citas_mensajes m where m.cita_id=c.id and m.tipo='confirmar_cancelacion') then 0
  -- Ha faltado 2 veces o más: un solo intento.
  when c.estado='no_asistio' and c.tel<>'' and (select count(*) from public.primeras_citas x where x.estado='no_asistio' and right(regexp_replace(coalesce(x.telefono,''),'\D','','g'),10)=c.tel)>=2 then 1
  -- No asistió y nunca tocó un botón: dos intentos.
  when c.estado='no_asistio' and not exists(select 1 from public.primeras_citas_mensajes m where m.cita_id=c.id and m.respondido_at is not null) then 2
 end from c;
$f$;

do $m$
declare f text:=pg_get_functiondef('private.replanificar_seguimientos(uuid)'::regprocedure); viejo text:='order by g); fechas:=';
begin
 f:=regexp_replace(f,'order by g\);(\s*)fechas:=','order by g); declare_lim_placeholder\1fechas:=');
 if position('declare_lim_placeholder' in f)=0 then raise exception 'No se encontró el punto de replanificar_seguimientos'; end if;
 f:=replace(f,'declare_lim_placeholder',$x$ if private.seguimiento_limite(c.id)=0 then return; end if; if private.seguimiento_limite(c.id) is not null then libres:=array(select g from unnest(libres) g where g<=private.seguimiento_limite(c.id) order by g); end if;$x$);
 execute f;
end $m$;

-- Cuando la clienta agenda otra cita, sus seguimientos anteriores se cierran solos.
create or replace function private.seguimiento_cerrar_por_nueva_cita() returns trigger language plpgsql security definer set search_path = '' as $f$
declare t text:=right(regexp_replace(coalesce(new.telefono,''),'\D','','g'),10);
begin
 if t<>'' then
  update public.primeras_citas_seguimientos s set anulado_at=now(),updated_at=clock_timestamp()
  from public.primeras_citas c where c.id=s.cita_id and c.id<>new.id and c.created_at<new.created_at and s.realizado_at is null and s.anulado_at is null
   and right(regexp_replace(coalesce(c.telefono,''),'\D','','g'),10)=t;
 end if;
 return new;
end $f$;
drop trigger if exists seguimiento_cerrar_por_nueva_cita on public.primeras_citas;
create trigger seguimiento_cerrar_por_nueva_cita after insert on public.primeras_citas for each row execute function private.seguimiento_cerrar_por_nueva_cita();

-- Limpieza de la lista actual con la misma regla.
update public.primeras_citas_seguimientos s set anulado_at=now(),updated_at=clock_timestamp()
where s.realizado_at is null and s.anulado_at is null
 and private.seguimiento_limite(s.cita_id) is not null and s.etapa>private.seguimiento_limite(s.cita_id);
