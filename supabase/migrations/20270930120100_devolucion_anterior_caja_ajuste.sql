-- Ajuste: solo pasa a la caja cuando se edita desde «Editar devolución» con el medio elegido (a_caja),
-- y adopta una devolución ya escrita a mano en la caja (mismo contrato y valor) en vez de duplicarla.
do $m$
declare f text:=pg_get_functiondef('private.editar_movimiento_deposito(text,uuid,jsonb)'::regprocedure);
 a1 text:='  if met is not null and n>0 and f>=coalesce(private.caja_inicio(c.sede_id),f) then';
 b1 text:='  if (p_datos->>''a_caja'')=''true'' and met is not null and n>0 and f>=coalesce(private.caja_inicio(c.sede_id),f) then';
 a2 text:='    select * into cm from public.caja_movimientos where origen=''devolucion'' and origen_id=d.id and anulado_at is null limit 1;';
 b2 text:='    select * into cm from public.caja_movimientos where origen=''devolucion'' and origen_id=d.id and anulado_at is null limit 1;
    if cm.id is null then
     select * into cm from public.caja_movimientos where contrato_id=cid and origen is null and tipo=''egreso'' and valor=n and categoria ilike ''devoluci%'' and anulado_at is null order by created_at limit 1;
     if cm.id is not null then update public.caja_movimientos set origen=''devolucion'',origen_id=d.id where id=cm.id; end if;
    end if;';
begin
 if position(a1 in f)=0 or position(a2 in f)=0 then raise exception 'No se encontró el bloque a ajustar'; end if;
 execute replace(replace(f,a1,b1),a2,b2);
end $m$;
