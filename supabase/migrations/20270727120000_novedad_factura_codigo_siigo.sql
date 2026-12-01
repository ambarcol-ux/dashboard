-- «Factura de Siigo por corregir · vestido que no está en la factura»: a dress is in the invoice when its ERP code OR its Siigo rental code
-- (siigo_productos.codigo_alquiler, e.g. T820VI → T820) is among the invoice items. Reversible: compare the ERP code only, as before.
do $m$
declare f text:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure); n text;
begin
 n:=replace(f,'upper(btrim(v.codigo)) not in (select upper(btrim(it->>''code'')) from jsonb_array_elements(case when jsonb_typeof(h.datos->''items'')=''array'' then h.datos->''items'' else ''[]''::jsonb end) it)',
  'not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(h.datos->''items'')=''array'' then h.datos->''items'' else ''[]''::jsonb end) it
       where upper(btrim(it->>''code'')) in (upper(btrim(v.codigo)),coalesce((select upper(btrim(sp.codigo_alquiler)) from public.siigo_productos sp where sp.vestido_id=v.id and sp.sede_id=k.sede_id limit 1),'''')))');
 if n=f then raise exception 'novedades_contables: no se pudo ajustar'; end if;
 execute n;
end $m$;
