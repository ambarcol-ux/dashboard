-- Gastos con varios comprobantes (orden del dueño, 10/12/2026). Aditivo: el primero sigue en comprobante_path.
alter table public.gastos add column if not exists comprobantes_extra text[] not null default '{}';

do $m$
declare f text:=pg_get_functiondef('public.gastos_registrar(jsonb)'::regprocedure);
 viejo constant text:=' returning id into v_id;';
 nuevo constant text:=' returning id into v_id;
 -- Extra receipts: same folder as the first one, already uploaded, at most 9.
 if jsonb_typeof(p->''comprobantes_extra'')=''array'' and jsonb_array_length(p->''comprobantes_extra'')>0 then
  if jsonb_array_length(p->''comprobantes_extra'')>9 then raise exception ''Máximo 10 comprobantes por gasto.''; end if;
  if exists(select 1 from jsonb_array_elements_text(p->''comprobantes_extra'') x where split_part(x,''/'',1)<>split_part(v_path,''/'',1)
   or not exists(select 1 from storage.objects o where o.bucket_id=''comprobantes_caja'' and o.name=x)) then raise exception ''Revisa los comprobantes adjuntos.''; end if;
  update public.gastos set comprobantes_extra=array(select jsonb_array_elements_text(p->''comprobantes_extra'')) where id=v_id;
 end if;';
begin
 if position('comprobantes_extra' in f)=0 then
  if position(viejo in f)=0 then raise exception 'No se encontró el insert de gastos'; end if;
  execute replace(f,viejo,nuevo);
 end if;
 f:=pg_get_functiondef('public.gastos_listar(date,date)'::regprocedure);
 if position('comprobantes_extra' in f)=0 then
  execute replace(f,'''comprobante_path'',g.comprobante_path,','''comprobante_path'',g.comprobante_path,''comprobantes_extra'',g.comprobantes_extra,');
 end if;
end $m$;
