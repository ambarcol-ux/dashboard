-- La sastre trabaja sobre medidas firmadas (orden del dueño, 29/12/2026).
-- 1) Un arreglo de sastrería ligado a un contrato exige la ficha de medidas aceptada por la clienta (sin ficha: desde el 05/01/2027,
--    con la fecha y la pausa de private.bloqueo_sede_activo; ficha sin aceptar: siempre).
-- 2) Portal del proveedor › «Mis arreglos»: la sastre ve la ficha firmada y marca Recibido, «Esta medida no se puede» o Terminado (con sus medidas finales).
-- 3) «Devolver a la sastre»: la sede reabre el arreglo sin costo; queda contado en devoluciones.
-- 4) Adaptaciones › «Ajustes de contratos sin enviar a la costurera» incluye las fichas aceptadas sin arreglo.
-- Reversible: drop de las funciones y triggers nuevos, de las columnas nuevas de mantenimiento_bitacora, y restaurar portal_proveedor y arreglos_tablero.
alter table public.mantenimiento_bitacora
 add column if not exists proveedor_recibido_at timestamptz,
 add column if not exists proveedor_aviso text,
 add column if not exists proveedor_aviso_at timestamptz,
 add column if not exists medidas_finales jsonb,
 add column if not exists proveedor_terminado_at timestamptz,
 add column if not exists devoluciones integer not null default 0;

create or replace function private.arreglo_exige_medidas() returns trigger language plpgsql security definer set search_path='' as $$
declare f text; s uuid;
begin
 if new.tipo is distinct from 'SASTRERÍA' or new.contrato_id is null then return new; end if;
 select estado into f from public.contrato_ficha_medidas where contrato_id=new.contrato_id;
 select sede_id into s from public.contratos where id=new.contrato_id;
 if f is not null and f<>'Aceptada' then
  raise exception 'La clienta aún no acepta sus medidas (ficha: %). Ábrela con 📏 en la cita de medidas y que la firme.',f using errcode='P0001';
 elsif f is null and private.bloqueo_sede_activo(s) then
  raise exception 'Primero registra la ficha de medidas (📏 en la cita de medidas) y que la clienta la acepte: la sastre trabaja solo con medidas firmadas.' using errcode='P0001';
 end if;
 return new;
end $$;
create trigger arreglo_exige_medidas before insert on public.mantenimiento_bitacora for each row execute function private.arreglo_exige_medidas();

-- The seamstress, from her portal (only her own open tailoring jobs).
create or replace function public.proveedor_arreglo(p_id uuid,p_accion text,p_datos jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare me uuid:=private.prov_mi_proveedor(); m public.mantenimiento_bitacora; t text:=nullif(btrim(coalesce(p_datos->>'texto','')),'');
begin
 if me is null then raise exception 'Tu usuario no está enlazado a un proveedor activo.' using errcode='42501'; end if;
 select * into m from public.mantenimiento_bitacora where id=p_id for update;
 if m.id is null or m.proveedor_id is distinct from me then raise exception 'Arreglo no encontrado.' using errcode='42501'; end if;
 if lower(coalesce(m.estado,'')) in ('finalizado','completado','cancelado') then raise exception 'Este arreglo ya está cerrado.'; end if;
 if p_accion='recibido' then update public.mantenimiento_bitacora set proveedor_recibido_at=coalesce(proveedor_recibido_at,now()),fecha_envio=coalesce(fecha_envio,now()) where id=p_id;
 elsif p_accion='no_se_puede' then
  if t is null or length(t)<5 then raise exception 'Escribe qué medida no se puede y por qué.'; end if;
  update public.mantenimiento_bitacora set proveedor_aviso=left(t,600),proveedor_aviso_at=now() where id=p_id;
 elsif p_accion='terminado' then
  if jsonb_typeof(p_datos->'medidas')<>'object' or p_datos->'medidas'='{}'::jsonb then raise exception 'Anota cómo quedó cada medida.'; end if;
  update public.mantenimiento_bitacora set medidas_finales=p_datos->'medidas',proveedor_terminado_at=now(),proveedor_recibido_at=coalesce(proveedor_recibido_at,now()) where id=p_id;
 else raise exception 'Acción no válida.';
 end if;
end $$;
revoke all on function public.proveedor_arreglo(uuid,text,jsonb) from public,anon;
grant execute on function public.proveedor_arreglo(uuid,text,jsonb) to authenticated;

-- The store sends it back: the job reopens without extra cost and the return is counted.
create or replace function public.arreglo_devolver_sastre(p_id uuid,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare m public.mantenimiento_bitacora; t text:=nullif(btrim(coalesce(p_motivo,'')),'');
begin
 select * into m from public.mantenimiento_bitacora where id=p_id for update;
 if m.id is null or not private.arreglo_ver(m.vestido_id) then raise exception 'Arreglo no encontrado.' using errcode='42501'; end if;
 if m.tipo<>'SASTRERÍA' or lower(coalesce(m.estado,'')) in ('finalizado','completado','cancelado') then raise exception 'Solo se devuelve un arreglo de sastrería abierto (antes de recibirlo).'; end if;
 if t is null or length(t)<5 then raise exception 'Escribe qué no quedó bien (ej.: cintura quedó en 70, debía quedar en 68).'; end if;
 update public.mantenimiento_bitacora set devoluciones=devoluciones+1,proveedor_terminado_at=null,medidas_finales=null,proveedor_aviso=null,proveedor_aviso_at=null,
  trabajo=left(coalesce(trabajo,'')||E'\n↩️ Devuelto ('||to_char(now() at time zone 'America/Bogota','DD/MM HH24:MI')||'): '||t,2000) where id=p_id;
end $$;
revoke all on function public.arreglo_devolver_sastre(uuid,text) from public,anon;
grant execute on function public.arreglo_devolver_sastre(uuid,text) to authenticated;

-- Ficha of an open job, for the store and the portal.
create or replace function private.arreglo_ficha(p_contrato uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('estado',f.estado,'vestido',f.vestido,'clienta',f.clienta,'notas',f.notas,'aceptada_at',f.decision_at,'firmo',f.nombre_firma)
 from public.contrato_ficha_medidas f where f.contrato_id=p_contrato $$;

do $m$
declare d text; n text;
begin
 d:=pg_get_functiondef('private.portal_proveedor()'::regprocedure);
 n:=replace(d,$x$'documentos',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,$x$,$x$'arreglos',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'vestido',v.codigo,'vestido_nombre',v.nombre,'sede',sd.nombre,
  'contrato',c.numero_contrato,'clienta',split_part(coalesce(c.cliente_nombre,''),' ',1),'limite',coalesce(c.fecha_prueba_final-1,c.fecha_entrega_envio,c.fecha_evento),
  'trabajo',m.trabajo,'descripcion',m.descripcion_danos,'recibido_at',m.proveedor_recibido_at,'aviso',m.proveedor_aviso,'terminado_at',m.proveedor_terminado_at,
  'medidas_finales',m.medidas_finales,'devoluciones',m.devoluciones,'ficha',case when m.contrato_id is not null then private.arreglo_ficha(m.contrato_id) end)
  order by coalesce(c.fecha_prueba_final-1,c.fecha_entrega_envio,c.fecha_evento) nulls last)
  from public.mantenimiento_bitacora m join public.vestidos v on v.id=m.vestido_id left join public.contratos c on c.id=m.contrato_id left join public.sedes sd on sd.id=coalesce(m.sede_id,v.sede_actual_id)
  where m.proveedor_id=me and m.tipo='SASTRERÍA' and lower(coalesce(m.estado,'')) not in ('finalizado','completado','cancelado')),'[]'::jsonb),
 'documentos',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,$x$);
 if n=d then raise exception 'portal_proveedor: no se pudo ajustar'; end if;
 execute n;
 d:=pg_get_functiondef('public.arreglos_tablero(uuid)'::regprocedure);
 n:=replace(d,$x$ 'proveedores',case when private.prov_es_personal()$x$,$x$ 'fichas',coalesce((select jsonb_agg(jsonb_build_object('contrato_id',c.id,'contrato',c.numero_contrato,'cliente',c.cliente_nombre,'fecha_evento',c.fecha_evento,
  'fecha_prueba_final',c.fecha_prueba_final,'sede',s.nombre,'ficha',private.arreglo_ficha(c.id),
  'vestidos',(select jsonb_agg(jsonb_build_object('id',v.id,'codigo',v.codigo)) from public.contrato_items_vestidos i join public.vestidos v on v.id=i.vestido_id where i.contrato_id=c.id)) order by c.fecha_evento)
  from public.contrato_ficha_medidas f join public.contratos c on c.id=f.contrato_id left join public.sedes s on s.id=c.sede_id
  where f.estado='Aceptada' and c.fecha_evento>=(now() at time zone 'America/Bogota')::date
   and not exists(select 1 from public.mantenimiento_bitacora m where m.contrato_id=c.id and m.tipo='SASTRERÍA' and m.created_at>=f.decision_at)
   and (private.es_finanzas() or private.caja_ver(c.sede_id)) and (p_sede is null or c.sede_id=p_sede)),'[]'::jsonb),
 'proveedores',case when private.prov_es_personal()$x$);
 if n=d then raise exception 'arreglos_tablero: no se pudo ajustar'; end if;
 d:=n;
 n:=replace(d,$x$'contrato',c.numero_contrato,'cobro_arreglo',m.cobro_arreglo,$x$,$x$'contrato',c.numero_contrato,'ficha',case when m.contrato_id is not null and m.tipo='SASTRERÍA' then private.arreglo_ficha(m.contrato_id) end,
  'aviso_sastre',m.proveedor_aviso,'recibido_sastre',m.proveedor_recibido_at,'terminado_sastre',m.proveedor_terminado_at,'medidas_finales',m.medidas_finales,'devoluciones',m.devoluciones,'cobro_arreglo',m.cobro_arreglo,$x$);
 if n=d then raise exception 'arreglos_tablero (arreglos): no se pudo ajustar'; end if;
 execute n;
end $m$;
