-- Autogestión contable (orden del dueño 23/12/2026):
-- 1) Un documento detenido porque falta algo en Facturación por sede lleva directo a esa sede.
-- 2) Al guardar los parámetros de la sede, sus documentos detenidos por configuración se reintentan solos.
do $m$
declare f text;
 v1 text:=$q$case when d.contrato_id is not null then '/dashboard?contratoId='||d.contrato_id else '/admin/config/siigo' end$q$;
 n1 text:=$q$case when coalesce(d.error,'') like '%Facturación por sede%' then '/admin/config/siigo#sede-'||d.sede_id when d.contrato_id is not null then '/dashboard?contratoId='||d.contrato_id else '/admin/config/siigo' end$q$;
 v2 text:=$q$update private.credenciales_siigo set parametros=p_parametros,updated_at=now(),updated_by=auth.uid() where sede_id=p_sede;$q$;
 n2 text:=$q$update private.credenciales_siigo set parametros=p_parametros,updated_at=now(),updated_by=auth.uid() where sede_id=p_sede;
 update public.siigo_documentos set estado='pendiente',intentos=0,error=null,updated_at=now() where sede_id=p_sede and estado='error' and coalesce(error,'') like '%Facturación por sede%';$q$;
begin
 f:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure);
 if position(n1 in f)=0 then
  if position(v1 in f)=0 then raise exception 'No se encontró el enlace de documentos con error'; end if;
  execute replace(f,v1,n1);
 end if;
 f:=pg_get_functiondef('public.siigo_parametros_guardar(uuid,jsonb)'::regprocedure);
 if position('Facturación por sede%' in f)=0 then
  if position(v2 in f)=0 then raise exception 'No se encontró el guardado de parámetros'; end if;
  execute replace(f,v2,n2);
 end if;
end $m$;
