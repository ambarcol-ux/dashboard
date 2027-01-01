-- Plan Ámbar 2027 · Bloque A (orden del dueño, 01/01/2027): que lleguen a la cita.
-- «Llamar ahora»: cita nueva que vino de un anuncio (primeras_citas.anuncio_id), sin llamada registrada, creada hace menos de 24 h.
-- «Llamar hoy»: citas de hoy y mañana sin confirmar (no tocaron «Confirmo» o no les llegó el recordatorio), sin llamada final.
-- Reutiliza registrar_llamada_confirmacion (historial) y Mi bandeja (pendientes_funciones / pendientes_responsables).
-- Reversible: drop function public.citas_por_llamar(); delete from public.pendientes_funciones where funcion='citas';
-- delete from public.pendientes_responsables where funcion='citas'; y volver a aplicar las versiones anteriores de las dos funciones reemplazadas.

create or replace function private.citas_por_llamar_base()
returns table(id uuid,grupo text,cliente_nombre text,telefono text,fecha date,hora time,modalidad text,sede_id uuid,sede text,motivo text,creada_at timestamptz,intentos int)
language sql stable security definer set search_path='' as $$
 with hoy as (select (now() at time zone 'America/Bogota')::date d),
 c as (
  select pc.*,s.nombre sede_nombre,
   (select count(*) from public.primeras_citas_historial h where h.cita_id=pc.id and h.accion='Llamada de confirmación')::int llamadas,
   (select count(*) from public.primeras_citas_historial h where h.cita_id=pc.id and h.accion='Llamada de confirmación' and h.detalle in ('Contestó y viene','Pide otra hora','No viene'))::int finales,
   (select count(*) from public.primeras_citas_historial h where h.cita_id=pc.id and h.accion='Llamada de confirmación' and h.detalle='No contestó')::int no_contesto,
   exists(select 1 from public.primeras_citas_mensajes m where m.cita_id=pc.id and m.tipo in ('confirmacion','recordatorio24') and m.estado in ('error','omitido','revisar')) fallo
  from public.primeras_citas pc left join public.sedes s on s.id=pc.sede_id, hoy
  where pc.estado in ('agendada','confirmada') and coalesce(pc.origen,'')<>'vitrina' and pc.fecha>=hoy.d
   and (pc.fecha+pc.hora) at time zone 'America/Bogota'>now())
 select c.id,
  case when c.anuncio_id is not null and c.created_at>now()-interval '24 hours' and c.llamadas=0 then 'ahora' else 'hoy' end,
  c.cliente_nombre,c.telefono,c.fecha,c.hora,c.modalidad,c.sede_id,c.sede_nombre,
  case when c.anuncio_id is not null and c.created_at>now()-interval '24 hours' and c.llamadas=0 then 'Nueva de anuncio'
   when c.fallo then 'No le llegó el recordatorio' else 'No ha confirmado' end,
  c.created_at,c.no_contesto
 from c, hoy
 where (c.anuncio_id is not null and c.created_at>now()-interval '24 hours' and c.llamadas=0)
  or (c.estado='agendada' and c.fecha<=hoy.d+1 and c.finales=0);
$$;
revoke all on function private.citas_por_llamar_base() from public;

-- Lista para la pantalla (solo las sedes de la usuaria) y medición de quién llamó en los últimos 7 días.
create or replace function public.citas_por_llamar() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 select jsonb_build_object(
  'items',coalesce((select jsonb_agg(to_jsonb(b) order by b.grupo,b.fecha,b.hora) from private.citas_por_llamar_base() b where private.acceso_primera_cita(b.sede_id,b.modalidad)),'[]'::jsonb),
  'medicion',coalesce((select jsonb_agg(x order by (x->>'llamadas')::int desc) from (
    select jsonb_build_object('nombre',coalesce(p.nombre,'—'),'llamadas',count(*),'viene',count(*) filter (where h.detalle='Contestó y viene'),
     'no_contesto',count(*) filter (where h.detalle='No contestó'),'otra_hora',count(*) filter (where h.detalle='Pide otra hora'),'no_viene',count(*) filter (where h.detalle='No viene')) x
    from public.primeras_citas_historial h join public.primeras_citas c on c.id=h.cita_id left join public.profiles p on p.id=h.usuario_id
    where h.accion='Llamada de confirmación' and h.created_at>now()-interval '7 days' and private.acceso_primera_cita(c.sede_id,c.modalidad)
    group by p.nombre) z),'[]'::jsonb)) into r;
 return r;
end $$;
revoke all on function public.citas_por_llamar() from public, anon;
grant execute on function public.citas_por_llamar() to authenticated;

-- Resultado de la llamada: «Contestó y viene» la confirma (como el botón «Confirmo»); «No viene» la cancela y libera el cupo.
create or replace function public.registrar_llamada_confirmacion(p_id uuid, p_resultado text)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare c public.primeras_citas;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 if p_resultado not in ('Contestó y viene','No contestó','Pide otra hora','No viene') then raise exception 'Elige el resultado de la llamada.'; end if;
 select * into c from public.primeras_citas where id=p_id;
 if c.id is null or not private.acceso_primera_cita(c.sede_id,c.modalidad) then raise exception 'No tienes acceso a esta visita.' using errcode='42501'; end if;
 insert into public.primeras_citas_historial(cita_id,usuario_id,accion,detalle) values(p_id,auth.uid(),'Llamada de confirmación',p_resultado);
 if p_resultado='Contestó y viene' then
  update public.primeras_citas set estado='confirmada',updated_at=clock_timestamp() where id=p_id and estado='agendada';
 elsif p_resultado='No viene' and c.estado in ('agendada','confirmada') then
  perform private.gestionar_primera_cita(p_id,'cancelada','Avisó por llamada que no viene.',c.updated_at);
 end if;
end $function$;

-- Mi bandeja: cada cita por llamar le llega a la líder de su sede (función «citas»), con plazo el mismo día a mediodía.
insert into public.pendientes_funciones(funcion,nombre,tipos,plazo_horas,orden,activo)
select 'citas','Llamar a clientas con cita',array['Llamar a clienta'],12,5,true
where not exists(select 1 from public.pendientes_funciones where funcion='citas');
insert into public.pendientes_responsables(funcion,sede_id,usuario_id)
select 'citas',r.sede_id,r.usuario_id from public.pendientes_responsables r
where r.funcion='contratos' and r.sede_id is not null and not exists(select 1 from public.pendientes_responsables x where x.funcion='citas' and x.sede_id=r.sede_id);

-- Igual que antes, más las citas por llamar (tipo «Llamar a clienta»).
create or replace function private.pendientes_todos()
 returns table(clave text, funcion text, funcion_nombre text, tipo text, sede_id uuid, sede text, titulo text, detalle text, href text, fecha date, usuario_id uuid, vence_at timestamp with time zone, reasignado_motivo text)
 language plpgsql security definer set search_path to ''
as $function$
declare previo text:=current_setting('request.jwt.claims',true); desde timestamptz:=private.cfg_fecha('pendientes_desde',20270105);
 amnistia timestamptz:=private.cfg_fecha('pendientes_amnistia',20270116)+interval '1 day'-interval '1 second';
begin
 perform set_config('request.jwt.claims','{"sub":"9978c8f3-9961-45a9-91d4-410cd30511ed","role":"authenticated"}',true);
 create temp table if not exists _pend(clave text,tipo text,sede_id uuid,sede text,titulo text,detalle text,href text,responsable text,fecha date) on commit drop;
 truncate _pend;
 insert into _pend select n.clave,n.tipo,n.sede_id,n.sede,n.titulo,n.detalle,n.href,n.responsable,n.fecha from public.novedades_contables(null) n;
 insert into _pend select 'devolucion:'||d.id,'Depósito por devolver',k.sede_id,s.nombre,'Devolver depósito '||coalesce(k.numero_contrato,''),
  coalesce(k.cliente_nombre,'')||' · $'||to_char(coalesce(d.monto,0),'FM999G999G999'),'/dashboard/devoluciones-depositos#pendientes','Contabilidad',(d.created_at at time zone 'America/Bogota')::date
  from public.solicitudes_depositos d join public.contratos k on k.id=d.contrato_id left join public.sedes s on s.id=k.sede_id where d.estado in ('pendiente','en_proceso');
 insert into _pend select 'fuera:'||v.id,'Vestido fuera de tienda',s.id,v.sede,'Vestido '||coalesce(v.vestido_codigo,'')||' fuera de tienda hace '||v.dias_fuera||' días',
  coalesce(v.cliente_nombre,'')||' · '||coalesce(v.numero_contrato,''),'/dashboard#vestidos-fuera','Sede',((v.salida_at at time zone 'America/Bogota')+interval '5 days')::date
  from public.vestidos_fuera_activos() v left join public.sedes s on s.nombre=v.sede where v.semaforo='ALERTA';
 insert into _pend select 'llamar:'||b.id,'Llamar a clienta',b.sede_id,b.sede,'Llamar a '||coalesce(b.cliente_nombre,'')||' · cita '||to_char(b.fecha,'DD/MM')||' '||to_char(b.hora,'HH24:MI'),
  b.motivo||case when b.intentos>0 then ' · '||b.intentos||' llamada(s) sin contestar' else '' end,'/dashboard/primeras-citas#llamar','Sede',(now() at time zone 'America/Bogota')::date
  from private.citas_por_llamar_base() b;
 perform set_config('request.jwt.claims',coalesce(previo,''),true);
 return query
 with f as (select p.*,coalesce((select x.funcion from public.pendientes_funciones x where x.activo and p.tipo=any(x.tipos) order by x.orden limit 1),
   case when p.responsable='Contabilidad' then 'siigo' else 'contratos' end) fn from _pend p)
 select f.clave,f.fn,pf.nombre,f.tipo,f.sede_id,f.sede,f.titulo,f.detalle,f.href,f.fecha,
  coalesce(r.a_usuario,(select pr.usuario_id from public.pendientes_responsables pr where pr.funcion=f.fn and (pr.sede_id=f.sede_id or pr.sede_id is null) order by pr.sede_id is null limit 1)),
  case when r.clave is not null then r.created_at+make_interval(hours=>pf.plazo_horas)
   when (f.fecha::timestamp at time zone 'America/Bogota')<desde then amnistia
   else (f.fecha::timestamp at time zone 'America/Bogota')+make_interval(hours=>pf.plazo_horas) end,
  r.motivo
 from f join public.pendientes_funciones pf on pf.funcion=f.fn left join public.pendientes_reasignados r on r.clave=f.clave;
end $function$;
