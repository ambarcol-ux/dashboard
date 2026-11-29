-- Plan Ahorro XV: families whose event is at least 4 months away can enroll (owner's order, 29/11/2026; it was 6). Closer events go
-- through the normal sale (50 % to book or cash discount). Applies to the staff form (plan_ahorro_crear) and to the self-enrollment
-- from the customer's phone (plan_ahorro_inscribir_servidor). The WhatsApp AI offers the plan from 4 months as well.
-- Reversión: re-run this block replacing '4 months'/'4 meses' back with '6 months'/'6 meses'.
do $$
declare f text; d text;
begin
 foreach f in array array['public.plan_ahorro_crear(jsonb)','public.plan_ahorro_inscribir_servidor(jsonb)'] loop
  d:=pg_get_functiondef(f::regprocedure);
  if position('interval ''6 months''' in d)=0 then raise exception 'No encontré la regla de 6 meses en %',f; end if;
  d:=replace(replace(d,'interval ''6 months''','interval ''4 months'''),'al menos 6 meses después de hoy','al menos 4 meses después de hoy');
  execute d;
 end loop;
end $$;
