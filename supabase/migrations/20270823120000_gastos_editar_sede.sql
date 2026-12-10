-- Editar gasto: también cambiar de quién es (sede o administración) cuando sigue saliendo de la misma caja
-- (ej.: registrado como Administración pero pagado desde la cuenta de Villavicencio). Orden del dueño 10/12/2026.
do $m$
declare f text:=pg_get_functiondef('public.gastos_editar(uuid,jsonb,text)'::regprocedure);
 a1 constant text:=$v$ if p ? 'categoria' and g.clase='gasto'$v$;
 b1 constant text:=$v$ if p ? 'sede_id' then n.sede_id:=nullif(p->>'sede_id','')::uuid;
  if not private.gastos_ver(n.sede_id) then raise exception 'No puedes pasar el gasto a esa sede.' using errcode='42501'; end if;
 end if;
 if p ? 'categoria' and g.clase='gasto'$v$;
 a2 constant text:=$v$(n.categoria,n.fecha,n.valor,n.medio,n.cuenta_id) is distinct from (g.categoria,g.fecha,g.valor,g.medio,g.cuenta_id) then$v$;
 b2 constant text:=$v$(n.categoria,n.fecha,n.valor,n.medio,n.cuenta_id,n.sede_id) is distinct from (g.categoria,g.fecha,g.valor,g.medio,g.cuenta_id,g.sede_id) then$v$;
 a3 constant text:=$v$ if (n.categoria,n.fecha,n.valor,n.medio,n.cuenta_id,n.beneficiario$v$;
 b3 constant text:=$v$ if (n.sede_id,n.categoria,n.fecha,n.valor,n.medio,n.cuenta_id,n.beneficiario$v$;
 a4 constant text:=$v$ is not distinct from (g.categoria,g.fecha,$v$;
 b4 constant text:=$v$ is not distinct from (g.sede_id,g.categoria,g.fecha,$v$;
 a5 constant text:=$v$update public.gastos set categoria=n.categoria,$v$;
 b5 constant text:=$v$update public.gastos set sede_id=n.sede_id,categoria=n.categoria,$v$;
begin
 if position(a1 in f)=0 or position(a2 in f)=0 or position(a3 in f)=0 or position(a4 in f)=0 or position(a5 in f)=0 then raise exception 'No se encontró el texto a cambiar'; end if;
 f:=replace(replace(replace(replace(replace(f,a1,b1),a2,b2),a3,b3),a4,b4),a5,b5);
 f:=replace(f,'Este gasto ya está en Siigo: solo puedes cambiar la descripción','Este gasto ya está en Siigo: no se cambia la sede ni los valores; solo la descripción');
 execute f;
end $m$;
