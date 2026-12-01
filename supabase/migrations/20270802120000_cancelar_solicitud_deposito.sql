-- A deposit-return request is not cancelled to hide a return already made or a retention (owner's order, 01/12/2026). Cancelling with a
-- reason like «ya se devolvió», «se realizó el pago» or «transferido» is refused: the request is completed with its proof (Tomar → Registrar
-- pago). A reason about damage, discount or retention is accepted only after a new active request for the same contract carries that
-- discount and its reason; otherwise the deposit stays «en custodia» forever and no «Ingreso por daños» reaches Siigo.
-- Reversible: restore private.gestionar_deposito from pg_get_functiondef before this migration (remove the two checks added below).

do $m$
declare f text:=pg_get_functiondef('private.gestionar_deposito(text,jsonb)'::regprocedure); n text;
begin
 n:=replace(f,'   update public.solicitudes_depositos set estado=''cancelado'' where id=oid;','   if lower(p_datos->>''motivo'') ~ ''(ya se|ya fue|ya le|se realiz|se hizo|se efectu).{0,25}(devol|devuel|pag|transfer|consign)|devuelt|pagad[oa]|transferid|consignad'' then
    raise exception ''Si el depósito ya se devolvió, no canceles: toma la solicitud y registra el pago con su fecha y comprobante. Así el depósito queda devuelto en el ERP y en Siigo.'';
   end if;
   if lower(p_datos->>''motivo'') ~ ''(dañ|danad|descuent|descont|reten|cobr|multa)'' and not exists(select 1 from public.solicitudes_depositos x where x.contrato_id=s.contrato_id and x.id<>oid and x.estado in (''pendiente'',''en_proceso'',''pagado'',''devuelto'') and x.created_at>s.created_at and x.descuento>0) then
    raise exception ''Si se descuenta o retiene el depósito, no canceles sin registrarlo: primero crea una nueva solicitud de devolución con el descuento y su motivo (puede ser devolver $0 y descontar todo); luego cancela esta.'';
   end if;
   update public.solicitudes_depositos set estado=''cancelado'' where id=oid;');
 if n=f or position('ya se devolvió, no canceles' in n)=0 then raise exception 'gestionar_deposito: no se pudo ajustar'; end if;
 execute n;
end $m$;
