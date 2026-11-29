-- Ciudad de la clienta (owner's order, 29/11/2026): to know which towns the people who book and rent come from, and aim the ads there.
-- · The WhatsApp AI saves it on the chat when the customer says it; the first visit booked from that phone copies it
--   (same trigger as the temperature) and the advisor can confirm it in Primeras visitas.
-- · The contract keeps its own city (form field); if it is empty it takes the city of the customer's latest visit or chat.
-- Reversión: drop trigger contratos_ciudad on public.contratos; drop function private.contratos_ciudad();
--   drop function public.registrar_ciudad_primera_cita(uuid,text); drop function private.registrar_ciudad_primera_cita(uuid,text);
--   re-run 20270713120000_temperatura_prospecto.sql (function private.primeras_citas_temperatura);
--   alter table public.whatsapp_conversaciones drop column ciudad; alter table public.primeras_citas drop column ciudad;
--   alter table public.contratos drop column ciudad;
alter table public.whatsapp_conversaciones add column if not exists ciudad text;
alter table public.primeras_citas add column if not exists ciudad text;
alter table public.contratos add column if not exists ciudad text;

create or replace function private.primeras_citas_temperatura() returns trigger language plpgsql security definer set search_path='' as $$
declare t text; m text; ci text; tel text:=right(regexp_replace(coalesce(new.telefono,''),'\D','','g'),10);
begin
 if new.temperatura is null and length(tel)=10 then
  select w.temperatura, w.temperatura_motivo into t, m from public.whatsapp_conversaciones w
   where right(regexp_replace(coalesce(w.telefono,''),'\D','','g'),10)=tel and w.temperatura is not null and w.temperatura_at>now()-interval '30 days'
   order by w.temperatura_at desc limit 1;
  new.temperatura:=t; new.temperatura_motivo:=m;
 end if;
 if nullif(btrim(coalesce(new.ciudad,'')),'') is null and length(tel)=10 then
  select w.ciudad into ci from public.whatsapp_conversaciones w
   where right(regexp_replace(coalesce(w.telefono,''),'\D','','g'),10)=tel and nullif(btrim(coalesce(w.ciudad,'')),'') is not null
   order by w.ultimo_at desc nulls last limit 1;
  new.ciudad:=ci;
 end if;
 return new;
end $$;

create or replace function private.contratos_ciudad() returns trigger language plpgsql security definer set search_path='' as $$
declare ci text; tel text:=right(regexp_replace(coalesce(new.cliente_whatsapp,''),'\D','','g'),10);
begin
 if nullif(btrim(coalesce(new.ciudad,'')),'') is null and length(tel)=10 then
  select pc.ciudad into ci from public.primeras_citas pc
   where right(regexp_replace(coalesce(pc.telefono,''),'\D','','g'),10)=tel and nullif(btrim(coalesce(pc.ciudad,'')),'') is not null
   order by pc.created_at desc limit 1;
  if ci is null then
   select w.ciudad into ci from public.whatsapp_conversaciones w
    where right(regexp_replace(coalesce(w.telefono,''),'\D','','g'),10)=tel and nullif(btrim(coalesce(w.ciudad,'')),'') is not null
    order by w.ultimo_at desc nulls last limit 1;
  end if;
  new.ciudad:=ci;
 end if;
 return new;
end $$;
create or replace trigger contratos_ciudad before insert on public.contratos for each row execute function private.contratos_ciudad();

create or replace function private.registrar_ciudad_primera_cita(p_id uuid, p_ciudad text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.primeras_citas; v text:=initcap(btrim(coalesce(p_ciudad,'')));
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 select * into c from public.primeras_citas where id=p_id for update;
 if not found or not private.acceso_primera_cita(c.sede_id,c.modalidad) then raise exception 'Cita no disponible.'; end if;
 if v='' or length(v)>60 then raise exception 'Escribe la ciudad o municipio de la clienta.'; end if;
 if v is not distinct from c.ciudad then return; end if;
 update public.primeras_citas set ciudad=v,updated_at=clock_timestamp() where id=c.id;
 insert into public.primeras_citas_historial(cita_id,usuario_id,accion,detalle) values(c.id,auth.uid(),'Ciudad de la clienta',format('Ciudad: %s → %s',coalesce(c.ciudad,'—'),v));
end $$;
create or replace function public.registrar_ciudad_primera_cita(p_id uuid, p_ciudad text) returns void
language sql set search_path='' as $$ select private.registrar_ciudad_primera_cita(p_id,p_ciudad); $$;
revoke all on function private.registrar_ciudad_primera_cita(uuid,text), public.registrar_ciudad_primera_cita(uuid,text) from public, anon;
grant execute on function private.registrar_ciudad_primera_cita(uuid,text), public.registrar_ciudad_primera_cita(uuid,text) to authenticated;
