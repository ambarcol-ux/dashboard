-- Entre sedes y préstamos de socios con varios comprobantes (orden del dueño, 10/12/2026). Aditivo.
alter table public.movimientos_entre_sedes add column if not exists comprobantes_extra text[] not null default '{}';
alter table public.prestamos_socios add column if not exists comprobantes_extra text[] not null default '{}';

do $m$
declare r record; f text; nuevo text;
begin
 for r in select * from (values ('public.entre_sedes_registrar(jsonb)','movimientos_entre_sedes'),('public.prestamos_socios_registrar(jsonb)','prestamos_socios')) v(fn,tb) loop
  f:=pg_get_functiondef(r.fn::regprocedure);
  if position('comprobantes_extra' in f)=0 then
   nuevo:=' returning id into v_id;
 if jsonb_typeof(p->''comprobantes_extra'')=''array'' and jsonb_array_length(p->''comprobantes_extra'')>0 then
  if jsonb_array_length(p->''comprobantes_extra'')>9 then raise exception ''Máximo 10 comprobantes.''; end if;
  if v_path is null or exists(select 1 from jsonb_array_elements_text(p->''comprobantes_extra'') x where split_part(x,''/'',1)<>split_part(v_path,''/'',1)
   or not exists(select 1 from storage.objects o where o.bucket_id=''comprobantes_caja'' and o.name=x)) then raise exception ''Revisa los comprobantes adjuntos.''; end if;
  update public.'||r.tb||' set comprobantes_extra=array(select jsonb_array_elements_text(p->''comprobantes_extra'')) where id=v_id;
 end if;';
   if position(' returning id into v_id;' in f)=0 then raise exception 'No se encontró el insert en %', r.fn; end if;
   execute replace(f,' returning id into v_id;',nuevo);
  end if;
 end loop;
 for r in select * from (values ('public.entre_sedes_listar(date,date)'),('public.prestamos_socios_listar()')) v(fn) loop
  f:=pg_get_functiondef(r.fn::regprocedure);
  if position('comprobantes_extra' in f)=0 then
   execute replace(f,'''comprobante_path'',m.comprobante_path,','''comprobante_path'',m.comprobante_path,''comprobantes_extra'',m.comprobantes_extra,');
  end if;
 end loop;
end $m$;
