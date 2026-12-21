-- Pre XV + evento con el mismo vestido (orden del dueño 21/12/2026).
-- 1) Al regresar del Pre XV el contrato no se finaliza: «Listo para el evento» lo deja listo para la segunda salida.
-- 2) Al salir para el evento se exige el depósito que la clienta tenga GUARDADO (pagado menos devuelto o por devolver).
-- 3) La devolución al cerrar cuenta también el depósito vuelto a pagar.
-- Reversible: volver a aplicar las definiciones anteriores de las tres funciones y borrar las dos nuevas.

-- Depósito que la clienta tiene hoy en la tienda.
create or replace function private.deposito_guardado(p_contrato uuid) returns numeric
language sql stable security definer set search_path to '' as $f$
 select private.deposito_pagado(p_contrato)
  - coalesce((select sum(d.monto_devuelto+coalesce(d.monto_descuento,0)) from public.devoluciones_depositos d
      where d.contrato_id=p_contrato and coalesce(lower(d.estado),'completado') not in ('cancelado','anulado','rechazado')),0)
  - coalesce((select sum(s.monto+coalesce(s.descuento,0)) from public.solicitudes_depositos s
      where s.contrato_id=p_contrato and s.estado in ('pendiente','en_proceso')),0);
$f$;
revoke all on function private.deposito_guardado(uuid) from public, anon;

-- El vestido regresó del Pre XV y el evento todavía no ha pasado.
create or replace function private.en_fase_prexv(c public.contratos) returns boolean
language sql stable set search_path to '' as $f$
 select coalesce(c.entregado_prexv,false) and not coalesce(c.entregado_evento,false)
  and c.fecha_pre_xv is not null and c.fecha_evento is not null and c.fecha_pre_xv::date < c.fecha_evento::date
  and (now() at time zone 'America/Bogota')::date < c.fecha_evento::date;
$f$;
revoke all on function private.en_fase_prexv(public.contratos) from public, anon;

do $m$
declare f text; viejo text; nuevo text;
begin
 -- 2) Entrega: exigir el depósito guardado, no solo el pagado alguna vez.
 f:=pg_get_functiondef('private.bloquear_entrega_sin_deposito()'::regprocedure);
 viejo:='if private.deposito_pagado(c.id)<coalesce(c.valor_deposito,0) then raise exception ''Falta registrar el pago del depósito ($% pendiente). Usa «Pago de depósito» en Depósitos antes de entregar.'',to_char(coalesce(c.valor_deposito,0)-private.deposito_pagado(c.id),''FM999G999G999''); end if;';
 nuevo:='if private.deposito_guardado(c.id)<coalesce(c.valor_deposito,0) then raise exception ''Falta registrar el pago del depósito ($% pendiente). Usa «Pago de depósito» en Depósitos antes de entregar.'',to_char(coalesce(c.valor_deposito,0)-private.deposito_guardado(c.id),''FM999G999G999''); end if;';
 if position(viejo in f)=0 then raise exception 'No se encontró la regla de depósito en la entrega'; end if;
 execute replace(f,viejo,nuevo);

 -- 3) Solicitud automática al cerrar: contar el depósito vuelto a pagar.
 f:=pg_get_functiondef('private.cerrar_salida_y_solicitar_devolucion()'::regprocedure);
 viejo:='select coalesce(new.valor_deposito,0)-coalesce(sum(d.monto_devuelto+coalesce(d.monto_descuento,0)),0) into saldo';
 nuevo:='select greatest(coalesce(new.valor_deposito,0),private.deposito_pagado(new.id))-coalesce(sum(d.monto_devuelto+coalesce(d.monto_descuento,0)),0) into saldo';
 if position(viejo in f)=0 then raise exception 'No se encontró el saldo en el cierre'; end if;
 execute replace(f,viejo,nuevo);

 -- 1) y 3) Finalizar: no cerrar en fase Pre XV y contar el depósito vuelto a pagar.
 f:=pg_get_functiondef('private.finalizar_contrato_con_deposito(uuid,numeric,text,numeric,uuid)'::regprocedure);
 viejo:='SELECT coalesce(c.valor_deposito,0)-coalesce(sum(d.monto_devuelto+coalesce(d.monto_descuento,0)),0)';
 nuevo:='IF private.en_fase_prexv(c) THEN RAISE EXCEPTION ''Este vestido regresó del Pre XV y el evento sigue pendiente: toca «Listo para el evento». El contrato se cierra cuando regrese del evento.''; END IF;
 SELECT greatest(coalesce(c.valor_deposito,0),private.deposito_pagado(c.id))-coalesce(sum(d.monto_devuelto+coalesce(d.monto_descuento,0)),0)';
 if position(viejo in f)=0 then raise exception 'No se encontró el saldo al finalizar'; end if;
 f:=replace(f,viejo,nuevo);
 viejo:='IF existente AND p_descuento<>0 THEN';
 nuevo:='IF existente AND coalesce(c.entregado_prexv,false) AND disponible>s.monto+coalesce(s.descuento,0) THEN RAISE EXCEPTION ''Hay una devolución del Pre XV pendiente en Contabilidad. Cuando la paguen, finaliza el contrato para devolver el resto del depósito.''; END IF;
 IF existente AND p_descuento<>0 THEN';
 if position(viejo in f)=0 then raise exception 'No se encontró la solicitud existente al finalizar'; end if;
 execute replace(f,viejo,nuevo);
end $m$;

-- «Listo para el evento»: el vestido lavado vuelve a reservado y se habilita la entrega del evento.
create or replace function public.contrato_listo_para_evento(p_contrato uuid) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare u public.profiles%rowtype; c public.contratos%rowtype;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
 select * into u from public.profiles where id=auth.uid() and coalesce(activo,true);
 if not found or lower(btrim(u.rol)) not in ('admin','asesora') then raise exception 'No tienes permiso para este contrato.' using errcode='42501'; end if;
 select * into c from public.contratos where id=p_contrato for update;
 if not found or (lower(btrim(u.rol))<>'admin' and (u.sede_id is null or u.sede_id is distinct from c.sede_id)) then raise exception 'No tienes acceso a este contrato.' using errcode='42501'; end if;
 if lower(coalesce(c.estado,''))<>'mantenimiento' then raise exception 'Primero confirma el retorno del vestido del Pre XV.'; end if;
 if not private.en_fase_prexv(c) then raise exception 'Este contrato no tiene un evento pendiente después del Pre XV.'; end if;
 update public.contratos set estado=case when coalesce(saldo,0)>0 then 'firmado' else 'pagado totalmente' end where id=c.id;
 update public.vestidos set estado='Reservado' where id in (select vestido_id from public.contrato_items_vestidos where contrato_id=c.id and vestido_id is not null);
 update public.mantenimiento_bitacora set estado='finalizado' where contrato_id=c.id and estado<>'finalizado';
 insert into public.bitacora_contratos(contrato_id,accion,detalle,usuario)
  values(c.id,'Listo para el evento','Vestido lavado y alistado tras el Pre XV. Depósito guardado: '||private.deposito_guardado(c.id)||' de '||coalesce(c.valor_deposito,0)||'.',coalesce(u.nombre,u.email));
 return jsonb_build_object('ok',true,'deposito_guardado',private.deposito_guardado(c.id),'deposito_pactado',coalesce(c.valor_deposito,0));
end $f$;
revoke all on function public.contrato_listo_para_evento(uuid) from public, anon;
grant execute on function public.contrato_listo_para_evento(uuid) to authenticated;
