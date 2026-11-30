-- Ventas con saldo (pilot: Facturación por sede › parametros.ventas_con_saldo): the buyer pays part of a dress sale today and the rest later.
-- ventas_vestidos.pagado = what has entered so far; the Siigo invoice of the sale carries the rest on credit. Each later payment
-- (registrar_abono_venta) enters the cash register as «Venta de vestido» (origen 'venta_abono') and goes to Siigo as a cash receipt
-- crossed with the sale's invoice. History: private.config_historial().
-- Reversible: drop function public.registrar_abono_venta(uuid,numeric,text,uuid); drop table public.ventas_abonos;
-- alter table public.ventas_vestidos drop column pagado; re-create the previous registrar_venta_vestido / siigo_venta_documento and the
-- previous caja_movimientos_origen_check (without 'venta_abono').

alter table public.ventas_vestidos add column if not exists pagado numeric;
update public.ventas_vestidos set pagado=total where pagado is null;

alter table public.caja_movimientos drop constraint caja_movimientos_origen_check, add constraint caja_movimientos_origen_check check (origen = any (array['pago','deposito','devolucion',
 'pago_fijo','plan_ahorro','gasto','entre_sedes_salida','entre_sedes_entrada','prestamo_socio_entrada','prestamo_socio_salida','venta_abono']));

create table if not exists public.ventas_abonos(
 id uuid primary key default gen_random_uuid(),
 venta_id uuid not null references public.ventas_vestidos(id),
 fecha date not null,
 valor numeric not null check (valor>0),
 medio text not null,
 cuenta_id uuid references public.cuentas_dinero(id),
 caja_movimiento_id uuid references public.caja_movimientos(id),
 creado_por uuid default auth.uid(),
 created_at timestamptz not null default now());
create index if not exists ventas_abonos_venta on public.ventas_abonos(venta_id);
alter table public.ventas_abonos enable row level security;
create policy ventas_abonos_ver on public.ventas_abonos for select to authenticated using (exists(select 1 from public.ventas_vestidos v where v.id=venta_id));
create trigger ventas_abonos_historial after insert or update or delete on public.ventas_abonos for each row execute function private.config_historial();

-- Sale: «pago_hoy» (default: the total). Less than the total only in the pilot stores.
do $m$
declare f text:=pg_get_functiondef('public.registrar_venta_vestido(jsonb)'::regprocedure); n text;
begin
 n:=replace(f,'nuevo uuid; mov uuid; total numeric;','nuevo uuid; mov uuid; total numeric; pago numeric;');
 n:=replace(n,' total:=v.precio_venta-dto;
',' total:=v.precio_venta-dto;
 pago:=coalesce(nullif(p_datos->>''pago_hoy'','''')::numeric,total);
 if pago<=0 or pago>total or pago<>round(pago) then raise exception ''Lo que paga hoy debe ser mayor que cero y no más que el total.''; end if;
 if pago<total and coalesce(private.siigo_param(v.sede_actual_id)->>''ventas_con_saldo'','''')<>''true'' then
  raise exception ''Las ventas con saldo pendiente están en prueba solo en la sede piloto: cobra el total.''; end if;
');
 n:=replace(n,'cliente_telefono,cliente_email,numero_factura,codigo_siigo,vendedor_id,creado_por)','cliente_telefono,cliente_email,numero_factura,codigo_siigo,vendedor_id,creado_por,pagado)');
 n:=replace(n,'upper(btrim(v.codigo))||''V'',auth.uid(),auth.uid())','upper(btrim(v.codigo))||''V'',auth.uid(),auth.uid(),pago)');
 n:=replace(n,'''valor'',total,''descripcion'',''Venta ''||upper(btrim(v.codigo))||'' · ''||nombre||case when dto>0 then '' · descuento ''||dto::text else '''' end',
  '''valor'',pago,''descripcion'',''Venta ''||upper(btrim(v.codigo))||'' · ''||nombre||case when dto>0 then '' · descuento ''||dto::text else '''' end||case when pago<total then '' · saldo ''||(total-pago)::text else '''' end');
 n:=replace(n,'''Venta'',''Venta de contado'',nombre||'' · total ''||total::text','''Venta'',case when pago<total then ''Venta con saldo'' else ''Venta de contado'' end,nombre||'' · total ''||total::text');
 if n=f or position('pago)' in n)=0 or position('''valor'',pago' in n)=0 or position('Venta con saldo' in n)=0 then raise exception 'registrar_venta_vestido: no se pudo ajustar'; end if;
 execute n;
 f:=pg_get_functiondef('private.siigo_venta_documento()'::regprocedure);
 n:=replace(f,'''total'',new.total,''medio'',new.medio_pago','''total'',new.total,''pagado'',coalesce(new.pagado,new.total),''medio'',new.medio_pago');
 if n=f then raise exception 'siigo_venta_documento: no se pudo ajustar'; end if;
 execute n;
end $m$;

create or replace function private.registrar_abono_venta(p_venta uuid,p_valor numeric,p_medio text,p_cuenta uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare s public.ventas_vestidos; ab uuid:=gen_random_uuid(); mov uuid; fac uuid; cod text; hoy date:=private.caja_hoy();
begin
 if not (public.es_admin() or private.tiene_permiso('ventas.registrar')) then raise exception 'No tienes permiso para registrar abonos de ventas.' using errcode='42501'; end if;
 select * into s from public.ventas_vestidos where id=p_venta for update;
 if not found or s.estado<>'registrada' or s.anulada_at is not null then raise exception 'Venta no encontrada o anulada.'; end if;
 if not (public.es_admin() or private.sedes_limitadas() is null or s.sede_id=any(private.sedes_limitadas())) then raise exception 'Solo puedes registrar abonos de ventas de tu sede.' using errcode='42501'; end if;
 if p_valor is null or p_valor<=0 or p_valor<>round(p_valor) then raise exception 'Escribe el valor del abono.'; end if;
 if p_valor>s.total-coalesce(s.pagado,s.total) then raise exception 'El abono supera el saldo de la venta ($%).',to_char(s.total-coalesce(s.pagado,s.total),'FM999G999G999'); end if;
 select codigo into cod from public.vestidos where id=s.vestido_id;
 mov:=private.registrar_movimiento_caja(jsonb_build_object('sede_id',s.sede_id,'fecha',hoy,'tipo','ingreso','categoria','Venta de vestido','medio',p_medio,'valor',p_valor,
  'descripcion','Abono venta '||upper(btrim(coalesce(cod,'')))||' · '||s.cliente_nombre,'origen','venta_abono','origen_id',ab,'cuenta_id',p_cuenta));
 insert into public.ventas_abonos(id,venta_id,fecha,valor,medio,cuenta_id,caja_movimiento_id) values(ab,s.id,hoy,p_valor,p_medio,case when p_medio='Efectivo' then null else p_cuenta end,mov);
 update public.ventas_vestidos set pagado=coalesce(pagado,total)+p_valor where id=s.id;
 select id into fac from public.siigo_documentos where tipo='factura' and origen='venta' and origen_id=s.id and estado<>'anulado' order by created_at limit 1;
 if fac is not null and private.siigo_activo(s.sede_id) then
  insert into public.siigo_documentos(sede_id,tipo,origen,origen_id,factura_id,datos,creado_por)
  values(s.sede_id,'recibo_caja','venta_abono',ab,fac,jsonb_build_object('fecha',hoy,'medio',p_medio,'valor',p_valor,'numero_venta',s.consecutivo),auth.uid());
 end if;
 return ab;
end $$;
create or replace function public.registrar_abono_venta(p_venta uuid,p_valor numeric,p_medio text,p_cuenta uuid default null) returns uuid
language sql set search_path='' as $$ select private.registrar_abono_venta(p_venta,p_valor,p_medio,p_cuenta); $$;
grant execute on function public.registrar_abono_venta(uuid,numeric,text,uuid) to authenticated;
