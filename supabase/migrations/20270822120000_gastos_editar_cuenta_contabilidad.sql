-- Editar gastos: solo la cuenta «Contabilidad» (rol administración) y quien tenga rol contabilidad (orden del dueño 10/12/2026).
create or replace function private.gastos_puede_editar()
 returns boolean language sql stable security definer set search_path to ''
as $function$
 select private.es_contabilidad()
  or exists(select 1 from public.profiles where id=auth.uid() and id='de4cfef2-7cb1-4daf-b01c-2ce3166a95c3'::uuid and coalesce(activo,true));
$function$;
revoke all on function private.gastos_puede_editar() from public, anon;

do $m$
declare f text;
begin
 f:=pg_get_functiondef('public.gastos_editar(uuid,jsonb,text)'::regprocedure);
 if position('if not private.es_contabilidad() then' in f)=0 then raise exception 'No se encontró la regla de permisos'; end if;
 execute replace(f,'if not private.es_contabilidad() then','if not private.gastos_puede_editar() then');
 f:=pg_get_functiondef('public.gastos_listar(date,date)'::regprocedure);
 if position('''puede_editar'',private.es_contabilidad()' in f)=0 then raise exception 'No se encontró puede_editar'; end if;
 execute replace(f,'''puede_editar'',private.es_contabilidad()','''puede_editar'',private.gastos_puede_editar()');
end $m$;
