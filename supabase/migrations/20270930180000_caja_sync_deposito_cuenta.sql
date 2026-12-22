-- Editing a deposit movement from cash to transfer kept the petty-cash account, and the cash register refused it («La cuenta elegida no
-- corresponde a un pago por transferencia»). The petty-cash account is now dropped and the movement's account (or the deposits account) is used.
-- Reversible: run the same replace with the two texts swapped.
do $m$
declare f text:=pg_get_functiondef('private.caja_sync_deposito()'::regprocedure);
 a text:='coalesce(x.cuenta_id,new.cuenta_id,private.caja_cuenta_deposito(c.sede_id))';
 b text:='coalesce(case when x.medio=''Efectivo'' then null else x.cuenta_id end,new.cuenta_id,private.caja_cuenta_deposito(c.sede_id))';
begin
 if position(b in f)>0 then return; end if;
 if position(a in f)=0 then raise exception 'No se encontró la cuenta del movimiento'; end if;
 execute replace(f,a,b);
end $m$;
