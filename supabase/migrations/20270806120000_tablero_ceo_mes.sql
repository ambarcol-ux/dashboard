-- Tablero CEO by month (owner's order, 02/12/2026): public.tablero_ceo(p_sede, p_mes) shows a past month closed (sales, contracts,
-- appointments, cash in/out, fixed payments of that month; cash and banks as they were at its last day). The one-argument version keeps
-- working as before. Reversible: drop function public.tablero_ceo(uuid,date).

do $m$
declare f text:=pg_get_functiondef('public.tablero_ceo(uuid)'::regprocedure); n text;
begin
 n:=replace(f,'public.tablero_ceo(p_sede uuid DEFAULT NULL::uuid)','public.tablero_ceo(p_sede uuid, p_mes date)');
 n:=replace(n,'declare hoy date:=(now() at time zone ''America/Bogota'')::date; ini date:=date_trunc(''month'',(now() at time zone ''America/Bogota''))::date;
 ini_ant date:=(date_trunc(''month'',(now() at time zone ''America/Bogota''))-interval ''1 month'')::date;',
 'declare ini date:=date_trunc(''month'',coalesce(p_mes,(now() at time zone ''America/Bogota'')::date))::date;
 hoy date:=least((now() at time zone ''America/Bogota'')::date,(ini+interval ''1 month''-interval ''1 day'')::date);
 ini_ant date:=(ini-interval ''1 month'')::date;');
 n:=replace(n,'::date>=ini','::date between ini and hoy');
 n:=replace(n,'v.fecha>=ini','v.fecha between ini and hoy');
 n:=replace(n,'where m.sede_id=s.id and m.anulado_at is null and d.tipo<>''efectivo''','where m.sede_id=s.id and m.anulado_at is null and d.tipo<>''efectivo'' and m.fecha<=hoy');
 n:=replace(n,'''hoy'',hoy,''mes'',ini,','''hoy'',hoy,''mes'',ini,''cerrado'',hoy<(now() at time zone ''America/Bogota'')::date,');
 if n=f or position('p_mes date' in n)=0 or position('between ini and hoy' in n)=0 or position('m.fecha<=hoy' in n)=0 or position('''cerrado''' in n)=0 then raise exception 'tablero_ceo: no se pudo ajustar'; end if;
 execute n;
end $m$;
grant execute on function public.tablero_ceo(uuid,date) to authenticated;
