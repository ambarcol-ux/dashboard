-- Medidas, ajustes y prueba final (orden del dueño, 29/12/2026).
-- 1) Cláusula SÉPTIMA nueva (los contratos firmados conservan su copia en contratos_copia_firmada).
-- 2) Ficha de medidas por contrato: medidas del vestido y de la clienta; la clienta acepta, pide corrección o rechaza (con firma).
--    Tabla propia: contrato_medidas es del flujo de aliados y no se toca. Lectura y escritura con la misma visibilidad del contrato (RLS).
-- 3) Conformidad que la clienta firma al recibir el vestido (entregas_bitacora.conformidad).
-- Reversible: drop table public.contrato_ficha_medidas; alter table public.entregas_bitacora drop column conformidad; restaurar la SÉPTIMA anterior.
update public.plantillas_contratos set titulo='SÉPTIMA. Medidas, ajustes y prueba final:',contenido=
'<ol class="list-decimal pl-6 space-y-2"><li>Las medidas se toman en la <strong>cita de medidas</strong>, la más cercana al evento, porque la prenda sigue en alquiler hasta esa fecha. Ese día se registran las medidas de la prenda y las de <strong>LA QUINCEAÑERA</strong>. <strong>EL CONTRATANTE/ARRENDATARIO</strong> las revisa y las acepta, las corrige o las rechaza. Los ajustes solo se realizan sobre medidas aceptadas por <strong>EL CONTRATANTE/ARRENDATARIO</strong>, quien responde por la información suministrada.</li><li>Los ajustes se realizan según esas medidas. Los arreglos no están incluidos en el precio del alquiler cuando se obtiene un descuento o promoción.</li><li>La <strong>cita de prueba final es obligatoria</strong> para <strong>EL CONTRATANTE/ARRENDATARIO</strong> y <strong>LA QUINCEAÑERA</strong>. Si no asisten ni la reprograman antes de la entrega, aceptan el ajuste realizado según las medidas aceptadas y <strong>asumen el riesgo</strong> de cualquier diferencia; <strong>AMBAR COUTURE</strong> no responde por ajustes que no pudieron verificarse por la inasistencia, y la cita se tendrá por utilizada.</li><li>En la entrega, <strong>EL CONTRATANTE/ARRENDATARIO</strong> revisa la prenda y el ajuste y firma su conformidad. Si el ajuste no corresponde a las medidas aceptadas, <strong>AMBAR COUTURE</strong> lo corrige sin costo, según la disponibilidad de tiempo antes del evento.</li><li>Lo anterior no limita la garantía legal prevista en la Ley 1480 de 2011.</li></ol>'
where numero_orden=7 and titulo like 'SÉPTIMA%';

create table if not exists public.contrato_ficha_medidas(
 contrato_id uuid primary key references public.contratos(id) on delete cascade,
 token uuid not null unique default gen_random_uuid(),
 vestido jsonb not null default '{}'::jsonb,
 clienta jsonb not null default '{}'::jsonb,
 notas text,
 estado text not null default 'Por aceptar' check (estado in ('Por aceptar','Aceptada','Corrección','Rechazada')),
 decision_nota text,
 firma text,
 nombre_firma text,
 decision_at timestamptz,
 whatsapp_at timestamptz,
 registrado_por uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
alter table public.contrato_ficha_medidas enable row level security;
-- Same visibility as the contract: the subquery runs under the caller's RLS on contratos.
create policy ficha_medidas_ver on public.contrato_ficha_medidas for select to authenticated using (exists(select 1 from public.contratos c where c.id=contrato_id));
create policy ficha_medidas_crear on public.contrato_ficha_medidas for insert to authenticated with check (exists(select 1 from public.contratos c where c.id=contrato_id));
create policy ficha_medidas_editar on public.contrato_ficha_medidas for update to authenticated using (exists(select 1 from public.contratos c where c.id=contrato_id));
create trigger ficha_medidas_historial after insert or update on public.contrato_ficha_medidas for each row execute function private.config_historial();

-- Staff save: any change of the measurements asks the customer again.
create or replace function private.ficha_medidas_reabrir() returns trigger language plpgsql set search_path='' as $$
begin
 new.updated_at:=now();
 if tg_op='UPDATE' and (new.vestido is distinct from old.vestido or new.clienta is distinct from old.clienta or new.notas is distinct from old.notas) then
  new.estado:='Por aceptar';new.firma:=null;new.nombre_firma:=null;new.decision_at:=null;new.whatsapp_at:=null;
 end if;
 return new;
end $$;
create trigger ficha_medidas_reabrir before update on public.contrato_ficha_medidas for each row execute function private.ficha_medidas_reabrir();

alter table public.entregas_bitacora add column if not exists conformidad text;
