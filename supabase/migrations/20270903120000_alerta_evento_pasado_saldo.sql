-- Inicio › «Contratos con datos por revisar»: evento ya pasado con saldo pendiente (pago o entrega sin registrar).
-- Reversión: volver a aplicar la definición anterior de private.alertas_inicio_sede (sin el caso «Evento pasado con saldo»).
do $m$
declare f text:=pg_get_functiondef('private.alertas_inicio_sede(uuid)'::regprocedure);
 ancla text:=$a$then 'Depósito marcado como pagado sin entrada a caja: confirma con administración la fecha y el medio del pago'
      end problema$a$;
 nuevo text:=$n$then 'Depósito marcado como pagado sin entrada a caja: confirma con administración la fecha y el medio del pago'
       when c.fecha_evento<hoy and coalesce(c.saldo,0)>0 and lower(coalesce(c.estado,'')) not in ('cancelado','anulado','borrador','rechazado') then 'Evento pasado con saldo pendiente: registra el pago que falta y la entrega del vestido, o avisa a administración si la clienta quedó debiendo'
      end problema$n$;
begin
 if position('Evento pasado con saldo pendiente' in f)>0 then return; end if;
 if position(ancla in f)=0 then raise exception 'No se encontró el punto de inserción'; end if;
 execute replace(f,ancla,nuevo);
end $m$;
