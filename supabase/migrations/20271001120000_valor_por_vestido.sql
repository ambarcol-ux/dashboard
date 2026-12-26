-- Valor de cada vestido del contrato (observación de la contadora, 26/12/2026): con XV + cambio,
-- la factura de Siigo ya no reparte el alquiler por mitades sino con el valor que la asesora escribe por vestido.
alter table public.contrato_items_vestidos add column if not exists valor numeric
  check (valor is null or valor >= 0);
comment on column public.contrato_items_vestidos.valor is 'Valor de alquiler de este vestido dentro del contrato (si hay varios vestidos). Vacío = reparto igual.';

-- Editar contrato: guarda también el valor de cada vestido.
do $m$
declare f text; a text; b text; c text; d text;
begin
 f:=pg_get_functiondef('public.editar_contrato_completo_admin(uuid,jsonb,jsonb,jsonb)'::regprocedure);
 a:=E'contrato_id, vestido_id, tipo_uso, tipo, observaciones\n  )';
 b:=E'contrato_id, vestido_id, tipo_uso, tipo, observaciones, valor\n  )';
 c:=E'nullif(btrim(x.observaciones),\'\')\n  from jsonb_to_recordset(p_vestidos)\n    as x(vestido_id uuid, tipo_uso text, tipo text, observaciones text);';
 d:=E'nullif(btrim(x.observaciones),\'\'),\n    nullif(x.valor,0)\n  from jsonb_to_recordset(p_vestidos)\n    as x(vestido_id uuid, tipo_uso text, tipo text, observaciones text, valor numeric);';
 if position(a in f)=0 or position(c in f)=0 then raise exception 'editar_contrato_completo_admin cambió: revisar'; end if;
 execute replace(replace(f,a,b),c,d);
end $m$;

-- Factura a Siigo: el trabajo lleva el valor de cada vestido.
do $m$
declare f text; a text:='''precio'',coalesce(v.precio_sugerido,0),';
begin
 f:=pg_get_functiondef('public.siigo_tomar_servidor(integer)'::regprocedure);
 if (length(f)-length(replace(f,a,'')))/length(a)<>1 then raise exception 'siigo_tomar_servidor cambió: revisar'; end if;
 execute replace(f,a,a||'''valor'',(select max(i2.valor) from public.contrato_items_vestidos i2 where i2.contrato_id=c.id and i2.vestido_id=v.id),');
end $m$;
