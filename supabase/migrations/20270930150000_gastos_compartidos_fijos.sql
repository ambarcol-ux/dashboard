-- Gastos (orden del dueño, 22/12/2026):
-- 1) Gasto compartido entre sedes: el gasto queda una sola vez en la sede que pagó y el ERP crea en Entre sedes
--    las deudas de las demás sedes (tipo gasto_compartido, sin movimiento de caja). Se pagan con «Devolución».
-- 2) Gasto fijo: al registrarlo se crea el concepto en Pagos fijos y la cuota de ese mes queda pagada con este gasto.
-- 3) Siigo: un egreso que viene de otro módulo (Gastos, pagos fijos, entre sedes, socios) no se envía desde Caja.
alter table public.gastos add column if not exists reparto jsonb;
alter table public.movimientos_entre_sedes add column if not exists gasto_id uuid references public.gastos(id);
alter table public.movimientos_entre_sedes drop constraint if exists movimientos_entre_sedes_tipo_check;
alter table public.movimientos_entre_sedes add constraint movimientos_entre_sedes_tipo_check check (tipo = any (array['traslado','prestamo','devolucion','saldo_inicial','gasto_compartido']));
alter table public.movimientos_entre_sedes drop constraint if exists movimientos_entre_sedes_soportes;
alter table public.movimientos_entre_sedes add constraint movimientos_entre_sedes_soportes check (tipo in ('saldo_inicial','gasto_compartido') or (cuenta_origen is not null and cuenta_destino is not null and comprobante_path is not null));
create index if not exists movimientos_entre_sedes_gasto on public.movimientos_entre_sedes(gasto_id) where gasto_id is not null;

do $m$
declare f text;
begin
 -- gastos_registrar: reparto entre sedes y gasto fijo.
 f:=pg_get_functiondef('public.gastos_registrar(jsonb)'::regprocedure);
 if (select count(*) from regexp_matches(f,'return v_id;','g'))<>1 then raise exception 'gastos_registrar cambió'; end if;
 f:=replace(f,'return v_id;',$x$
  -- Shared expense: the paying store keeps the whole expense; the others owe it their part (Entre sedes).
  if jsonb_typeof(p->'reparto')='array' and jsonb_array_length(p->'reparto')>0 then
   if v_sede is null then raise exception 'Un gasto compartido debe registrarse en la sede que pagó.'; end if;
   if v_clase<>'gasto' then raise exception 'Solo los gastos se pueden compartir entre sedes.'; end if;
   if jsonb_array_length(p->'reparto')<2 then raise exception 'Elige al menos dos sedes que asumen el gasto.'; end if;
   if exists(select 1 from jsonb_array_elements(p->'reparto') r where not exists(select 1 from public.sedes s where s.id=nullif(r->>'sede_id','')::uuid) or coalesce((r->>'valor')::numeric,-1)<0 or (r->>'valor')::numeric<>round((r->>'valor')::numeric,2))
    then raise exception 'Revisa las sedes y los valores del reparto.'; end if;
   if (select count(distinct r->>'sede_id') from jsonb_array_elements(p->'reparto') r)<>jsonb_array_length(p->'reparto') then raise exception 'Una sede está repetida en el reparto.'; end if;
   if (select sum((r->>'valor')::numeric) from jsonb_array_elements(p->'reparto') r)<>v_valor then raise exception 'El reparto entre sedes debe sumar el valor del gasto (%).','$'||to_char(v_valor,'FM999G999G999'); end if;
   update public.gastos set reparto=(select jsonb_agg(jsonb_build_object('sede_id',r->>'sede_id','sede',s.nombre,'valor',(r->>'valor')::numeric)) from jsonb_array_elements(p->'reparto') r join public.sedes s on s.id=(r->>'sede_id')::uuid) where id=v_id;
   insert into public.movimientos_entre_sedes(fecha,tipo,sede_origen,sede_destino,valor,descripcion,gasto_id,registrado_por)
    select v_fecha,'gasto_compartido',v_sede,(r->>'sede_id')::uuid,(r->>'valor')::numeric,left('Su parte del gasto «'||v_desc||'» ('||v_cat||') que pagó '||(select nombre from public.sedes where id=v_sede),500),v_id,auth.uid()
    from jsonb_array_elements(p->'reparto') r where (r->>'sede_id')::uuid<>v_sede and (r->>'valor')::numeric>0;
  end if;
  -- Fixed expense: create its concept in Pagos fijos and mark this month's installment as paid with this expense.
  if jsonb_typeof(p->'fijo')='object' and nullif(p->'fijo'->>'frecuencia','') is not null then
   if v_sede is null then raise exception 'Un gasto fijo debe ser de una sede.'; end if;
   declare cid uuid;
   begin
    insert into public.pagos_fijos_conceptos(sede_id,nombre,categoria,proveedor,frecuencia,primer_vencimiento,valor,valor_fijo,medio,cuenta_id,dias_aviso,notas,creado_por)
     values(v_sede,left(coalesce(nullif(btrim(p->'fijo'->>'nombre'),''),v_desc),80),v_cat,left(v_benef,120),p->'fijo'->>'frecuencia',v_fecha,v_valor,true,v_medio,v_cuenta,5,'Creado desde Gastos',auth.uid()) returning id into cid;
    insert into public.pagos_fijos_cuotas(concepto_id,sede_id,periodo,vence,valor,estado,pagada_fecha,valor_pagado,caja_movimiento_id,gasto_id,pagado_por,nota)
     values(cid,v_sede,date_trunc('month',v_fecha)::date,v_fecha,v_valor,'pagada',v_fecha,v_valor,(select caja_movimiento_id from public.gastos where id=v_id),v_id,auth.uid(),'Pagado con el gasto que lo creó');
    perform private.pagos_fijos_generar(cid);
   end;
  end if;
  return v_id;$x$);
 execute f;

 -- gastos_anular: también anula las deudas del reparto.
 f:=pg_get_functiondef('public.gastos_anular(uuid,text)'::regprocedure);
 if position('update public.gastos set anulado_at=now()' in f)=0 then raise exception 'gastos_anular cambió'; end if;
 f:=replace(f,'update public.gastos set anulado_at=now()','update public.movimientos_entre_sedes set anulado_at=now(),anulado_por=auth.uid(),motivo_anulacion=left(''Gasto anulado: ''||reason,500) where gasto_id=p_id and tipo=''gasto_compartido'' and anulado_at is null;
  update public.gastos set anulado_at=now()');
 execute f;

 -- entre_sedes_listar: las deudas incluyen las partes de gastos compartidos.
 f:=pg_get_functiondef('public.entre_sedes_listar(date,date)'::regprocedure);
 if (select count(*) from regexp_matches(f,'tipo in \(''prestamo'',''saldo_inicial''\)','g'))<>2 then raise exception 'entre_sedes_listar cambió'; end if;
 f:=replace(f,'tipo in (''prestamo'',''saldo_inicial'')','tipo in (''prestamo'',''saldo_inicial'',''gasto_compartido'')');
 execute f;

 -- siigo_registrar_compra: desde Caja solo se envían los egresos registrados en Caja; los de otros módulos se envían desde su módulo.
 f:=pg_get_functiondef('public.siigo_registrar_compra(uuid,jsonb)'::regprocedure);
 if position('v:=private.siigo_compra_validar(m.sede_id,p);' in f)=0 then raise exception 'siigo_registrar_compra cambió'; end if;
 f:=replace(f,'v:=private.siigo_compra_validar(m.sede_id,p);','if m.origen is not null then raise exception ''Este egreso viene de otro módulo (%): se envía a Siigo desde Gastos, no desde Caja.'',m.origen; end if;
 v:=private.siigo_compra_validar(m.sede_id,p);');
 execute f;
end $m$;
