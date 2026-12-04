-- Siigo jobs taken again after a lost answer (owner's order, 04/12/2026): the worker sent a receipt, Siigo created it, the answer never
-- reached the ERP and the job was sent again, creating a duplicate (PERE-0006 RC-1-4/RC-1-5; VILL-0247/0248/0250). siigo_tomar_servidor
-- now says «retoma» for a job that had already been taken; the worker then looks in Siigo for the same receipt before creating it.
-- Reversible: restore public.siigo_tomar_servidor without «retoma» (previous definition).
do $m$
declare f text:=pg_get_functiondef('public.siigo_tomar_servidor(integer)'::regprocedure); n text;
begin
 n:=replace(f,'declare ids uuid[];','declare ids uuid[]; ret uuid[];');
 n:=replace(n,'  select id from public.siigo_documentos
  where (estado=','  select id, tomado_at is not null as re from public.siigo_documentos
  where (estado=');
 n:=replace(n,' , u as (update public.siigo_documentos d set tomado_at=now() from t where d.id=t.id returning d.id)
 select array_agg(id) into ids from u;',' , u as (update public.siigo_documentos d set tomado_at=now() from t where d.id=t.id returning d.id, t.re)
 select array_agg(id), array_agg(id) filter (where re) into ids, ret from u;');
 n:=replace(n,'jsonb_build_object(''id'',d.id,''sede_id'',d.sede_id,','jsonb_build_object(''id'',d.id,''retoma'',d.id=any(coalesce(ret,''{}'')),''sede_id'',d.sede_id,');
 if n=f or position('retoma' in n)=0 or position('filter (where re)' in n)=0 then raise exception 'siigo_tomar_servidor: no se pudo ajustar'; end if;
 execute n;
end $m$;
