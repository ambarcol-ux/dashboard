-- Editar un gasto ya registrado (orden del dueño 10/12/2026): categoría, fecha, valor, medio, cuenta,
-- a quién se pagó, descripción y comprobantes. La sede y el tipo no cambian (para eso: anular y registrar).
-- El egreso de Cierres de caja se corrige con private.editar_movimiento_caja (mismos permisos y días abiertos).
-- Si el gasto ya está en Siigo, solo se cambian descripción, a quién se pagó y comprobantes.

create or replace function public.gastos_listar(p_desde date, p_hasta date)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
 select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'sede_id',g.sede_id,'sede',coalesce(s.nombre,'Administración'),'clase',g.clase,'categoria',g.categoria,
  'fecha',g.fecha,'valor',g.valor,'medio',g.medio,'cuenta',k.nombre,'cuenta_id',g.cuenta_id,'beneficiario',g.beneficiario,'descripcion',g.descripcion,'comprobante_path',g.comprobante_path,'comprobantes_extra',g.comprobantes_extra,
  'anulado',g.anulado_at is not null,'motivo_anulacion',g.motivo_anulacion,'registrado_por',pr.nombre) order by g.fecha desc,g.created_at desc),'[]'::jsonb)
 from public.gastos g left join public.sedes s on s.id=g.sede_id left join public.cuentas_dinero k on k.id=g.cuenta_id left join public.profiles pr on pr.id=g.registrado_por
 where g.fecha between p_desde and p_hasta and private.gastos_ver(g.sede_id);
$function$;

create or replace function public.gastos_editar(p_id uuid, p jsonb, p_motivo text)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare g public.gastos; n public.gastos; reason text:=btrim(coalesce(p_motivo,'')); k public.cuentas_dinero;
 v_caja uuid; v_caja_old uuid; m public.caja_movimientos; en_siigo boolean; extra text[];
begin
 select * into g from public.gastos where id=p_id for update;
 if g.id is null or not private.gastos_ver(g.sede_id) then raise exception 'Gasto no encontrado.' using errcode='42501'; end if;
 if g.anulado_at is not null then raise exception 'El gasto está anulado.'; end if;
 if not (private.es_finanzas() or private.lider_contable(g.sede_id) or g.registrado_por=auth.uid()) then
  raise exception 'Solo administración, contabilidad, la líder de la sede o quien lo registró pueden editar el gasto.' using errcode='42501'; end if;
 if length(reason) not between 5 and 500 then raise exception 'Escribe el motivo del cambio (mínimo 5 caracteres).'; end if;
 n:=g;
 if p ? 'categoria' and g.clase='gasto' then n.categoria:=btrim(coalesce(p->>'categoria','')); end if;
 if p ? 'fecha' then n.fecha:=nullif(p->>'fecha','')::date; end if;
 if p ? 'valor' then n.valor:=(p->>'valor')::numeric; end if;
 if p ? 'medio' then n.medio:=p->>'medio'; end if;
 if p ? 'cuenta_id' then n.cuenta_id:=nullif(p->>'cuenta_id','')::uuid; end if;
 if p ? 'beneficiario' then n.beneficiario:=nullif(btrim(coalesce(p->>'beneficiario','')),''); end if;
 if p ? 'descripcion' then n.descripcion:=btrim(coalesce(p->>'descripcion','')); end if;
 if length(n.categoria) not between 2 and 60 then raise exception 'Elige la categoría.'; end if;
 if n.fecha is null or n.fecha>(now() at time zone 'America/Bogota')::date then raise exception 'Revisa la fecha.'; end if;
 if n.valor is null or n.valor<=0 or n.valor<>round(n.valor,2) then raise exception 'Revisa el valor.'; end if;
 if n.medio not in ('Efectivo','Transferencia','Tarjeta','Otro') then raise exception 'Elige el medio de pago.'; end if;
 if length(n.descripcion)<3 then raise exception 'Describe el gasto.'; end if;
 if n.medio='Efectivo' then
  n.cuenta_id:=null;
  if n.sede_id is null then raise exception 'Un gasto en efectivo sale de la caja menor de una sede.'; end if;
 elsif n.cuenta_id is not null then
  select * into k from public.cuentas_dinero where id=n.cuenta_id;
  if k.id is null or k.tipo='efectivo' then raise exception 'Elige la cuenta de donde salió el dinero.'; end if;
  if k.solo_depositos then raise exception 'La cuenta % es solo para depósitos en garantía.', k.nombre; end if;
 elsif exists(select 1 from public.cuentas_dinero where activo and tipo<>'efectivo' and not solo_depositos and (sede_id is null or sede_id=n.sede_id or n.sede_id is null)) then
  raise exception 'Elige la cuenta de donde salió el dinero.';
 end if;
 v_caja:=private.gastos_sede_caja(n.sede_id,n.cuenta_id,n.medio);
 if g.caja_movimiento_id is not null then select * into m from public.caja_movimientos where id=g.caja_movimiento_id; v_caja_old:=m.sede_id; end if;
 if v_caja is distinct from v_caja_old then
  raise exception 'Con ese medio o cuenta el gasto pasaría a otra caja: anúlalo y regístralo de nuevo.'; end if;
 -- Comprobantes: the main one stays required; all in the folder of the cash register (or administración).
 if p ? 'comprobante_path' then n.comprobante_path:=nullif(btrim(coalesce(p->>'comprobante_path','')),''); end if;
 if jsonb_typeof(p->'comprobantes_extra')='array' then
  if jsonb_array_length(p->'comprobantes_extra')>9 then raise exception 'Máximo 10 comprobantes por gasto.'; end if;
  extra:=array(select jsonb_array_elements_text(p->'comprobantes_extra'));
  n.comprobantes_extra:=extra;
 end if;
 if n.comprobante_path is null then raise exception 'El gasto debe tener al menos un comprobante.'; end if;
 if exists(select 1 from unnest(array[n.comprobante_path]||coalesce(n.comprobantes_extra,'{}')) x
   where x<>all(array[g.comprobante_path]||coalesce(g.comprobantes_extra,'{}'))
     and (split_part(x,'/',1)<>coalesce(v_caja::text,'administracion') or not exists(select 1 from storage.objects o where o.bucket_id='comprobantes_caja' and o.name=x))) then
  raise exception 'Revisa los comprobantes adjuntos.'; end if;
 -- Already in Siigo: amounts, dates and accounts stay as they were sent.
 en_siigo:=exists(select 1 from public.siigo_documentos d where d.origen='gasto' and d.origen_id=g.id and d.estado<>'anulado');
 if en_siigo and (n.categoria,n.fecha,n.valor,n.medio,n.cuenta_id) is distinct from (g.categoria,g.fecha,g.valor,g.medio,g.cuenta_id) then
  raise exception 'Este gasto ya está en Siigo: solo puedes cambiar la descripción, a quién se pagó y los comprobantes. Para lo demás, anúlalo en Siigo y en el ERP y regístralo de nuevo.'; end if;
 if (n.categoria,n.fecha,n.valor,n.medio,n.cuenta_id,n.beneficiario,n.descripcion,n.comprobante_path,n.comprobantes_extra)
  is not distinct from (g.categoria,g.fecha,g.valor,g.medio,g.cuenta_id,g.beneficiario,g.descripcion,g.comprobante_path,g.comprobantes_extra) then
  raise exception 'No hay cambios para guardar.'; end if;
 if m.id is not null then
  declare nd text:=left(concat_ws(' · ',n.descripcion,n.beneficiario,case when n.sede_id is null then 'Gasto de administración' when n.sede_id<>v_caja then 'Gasto de '||(select nombre from public.sedes where id=n.sede_id) end),500);
  begin
   if (n.fecha,n.medio,n.valor,n.categoria,nd,n.cuenta_id) is distinct from (m.fecha,m.medio,m.valor,m.categoria,m.descripcion,m.cuenta_id) then
    perform private.editar_movimiento_caja(m.id,jsonb_build_object('fecha',n.fecha,'medio',n.medio,'valor',n.valor,'categoria',n.categoria,'descripcion',nd,'cuenta_id',n.cuenta_id),reason);
   end if;
  end;
  update public.caja_movimientos set comprobante_path=n.comprobante_path where id=m.id and comprobante_path is distinct from n.comprobante_path;
 end if;
 update public.gastos set categoria=n.categoria,fecha=n.fecha,valor=n.valor,medio=n.medio,cuenta_id=n.cuenta_id,beneficiario=n.beneficiario,
  descripcion=n.descripcion,comprobante_path=n.comprobante_path,comprobantes_extra=coalesce(n.comprobantes_extra,'{}') where id=p_id;
end $function$;
revoke all on function public.gastos_editar(uuid,jsonb,text) from public, anon;
grant execute on function public.gastos_editar(uuid,jsonb,text) to authenticated;
