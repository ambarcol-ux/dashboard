-- «¿Dónde está la plata?» por sede (owner's order, 30/11/2026): same report filtered to one store. New 3-argument version
-- (p_sede null = all stores); the 2-argument one stays as it is. Built from the current definition so both stay identical.
-- Reversión: drop function public.donde_esta_la_plata(date,date,uuid); drop function private.donde_esta_la_plata(date,date,uuid);
do $$
declare d text;
begin
 d:=pg_get_functiondef('private.donde_esta_la_plata(date,date)'::regprocedure);
 if position('and m.origen is distinct from ''deposito''' in d)=0 or position('from public.sedes s where s.activo is true and private.caja_ver(s.id)) q' in d)=0
  or position('depositos:=private.depositos_resumen(p_desde,p_hasta);' in d)=0 then raise exception 'La función cambió: revisar antes de agregar el filtro por sede.'; end if;
 d:=replace(d,'private.donde_esta_la_plata(p_desde date, p_hasta date)','private.donde_esta_la_plata(p_desde date, p_hasta date, p_sede uuid)');
 d:=replace(d,'and m.origen is distinct from ''deposito''','and (p_sede is null or m.sede_id=p_sede) and m.origen is distinct from ''deposito''');
 d:=replace(d,'from public.sedes s where s.activo is true and private.caja_ver(s.id)) q','from public.sedes s where s.activo is true and private.caja_ver(s.id) and (p_sede is null or s.id=p_sede)) q');
 d:=replace(d,'depositos:=private.depositos_resumen(p_desde,p_hasta);',
  'depositos:=private.depositos_resumen(p_desde,p_hasta);
 if p_sede is not null then
  depositos:=(select jsonb_build_object(''filas'',coalesce(jsonb_agg(f),''[]''::jsonb),''recibidos'',coalesce(sum((f->>''recibidos'')::numeric),0),
   ''devueltos'',coalesce(sum((f->>''devueltos'')::numeric),0),''retenidos'',coalesce(sum((f->>''retenidos'')::numeric),0))
   from jsonb_array_elements(depositos->''filas'') f where f->>''sede_id''=p_sede::text);
 end if;');
 execute d;
end $$;
create or replace function public.donde_esta_la_plata(p_desde date, p_hasta date, p_sede uuid) returns jsonb
language sql stable set search_path='' as $$ select private.donde_esta_la_plata(p_desde,p_hasta,p_sede); $$;
revoke all on function private.donde_esta_la_plata(date,date,uuid), public.donde_esta_la_plata(date,date,uuid) from public, anon;
grant execute on function private.donde_esta_la_plata(date,date,uuid), public.donde_esta_la_plata(date,date,uuid) to authenticated;
