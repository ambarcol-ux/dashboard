-- Novedades contables already reviewed (owner's order, 01/12/2026): administración or contabilidad can mark as «Revisada», with a note, a
-- novelty that is analysed and needs nothing else (cash difference explained, old deposit or withdrawal settled outside the ERP, value
-- difference reported to the accountant, contract invoiced in the old system). It no longer shows. Cash differences of $1.000 or less
-- (coins) are not novelties. History: private.config_historial().
-- Reversible: drop function public.novedad_marcar_revisada(text,text); drop table public.novedades_revisadas; restore the condition
-- «c.diferencia<>0» and remove the outer filter in public.novedades_contables.

create table if not exists public.novedades_revisadas(
 clave text primary key,
 nota text not null check (length(btrim(nota))>=5),
 revisada_por uuid not null default auth.uid(),
 revisada_at timestamptz not null default now());
alter table public.novedades_revisadas enable row level security;
create policy novedades_revisadas_ver on public.novedades_revisadas for select to authenticated using (public.es_admin() or private.es_finanzas());
create trigger novedades_revisadas_historial after insert or update or delete on public.novedades_revisadas for each row execute function private.config_historial();

create or replace function public.novedad_marcar_revisada(p_clave text, p_nota text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not (public.es_admin() or private.es_finanzas()) then raise exception 'Solo administración o contabilidad marca una novedad como revisada.' using errcode='42501'; end if;
 if split_part(coalesce(p_clave,''),':',1) not in ('dif','depfin','desliq','valfac','sinfac') then raise exception 'Esta novedad se resuelve en su proceso, no se marca a mano.'; end if;
 if length(btrim(coalesce(p_nota,'')))<5 then raise exception 'Escribe qué se revisó (mínimo 5 letras).'; end if;
 insert into public.novedades_revisadas(clave,nota) values(p_clave,btrim(p_nota))
 on conflict (clave) do update set nota=excluded.nota,revisada_por=auth.uid(),revisada_at=now();
end $$;
grant execute on function public.novedad_marcar_revisada(text,text) to authenticated;

do $m$
declare f text:=pg_get_functiondef('public.novedades_contables(uuid)'::regprocedure); n text;
begin
 n:=replace(f,'where c.sede_id=any(sedes) and c.reabierto_at is null and c.diferencia<>0 and c.fecha>=hoy-15','where c.sede_id=any(sedes) and c.reabierto_at is null and abs(c.diferencia)>1000 and c.fecha>=hoy-15');
 n:=replace(n,'return query
 select ''sinfac:''','return query select * from (
 select ''sinfac:''');
 n:=replace(n,'and (x.valor_dif or x.faltan<>'''' or x.cambios<>'''');
end','and (x.valor_dif or x.faltan<>'''' or x.cambios<>'''')
 ) z(c1,c2,c3,c4,c5,c6,c7,c8,c9,c10) where not exists(select 1 from public.novedades_revisadas r where r.clave=z.c1);
end');
 if n=f or position('abs(c.diferencia)>1000' in n)=0 or position('novedades_revisadas' in n)=0 or position('return query select * from (' in n)=0 then raise exception 'novedades_contables: no se pudo ajustar'; end if;
 execute n;
end $m$;

-- Who sees «Marcar revisada» in the panel.
create or replace function public.novedad_puede_revisar() returns boolean language sql stable security definer set search_path='' as $$ select public.es_admin() or private.es_finanzas(); $$;
grant execute on function public.novedad_puede_revisar() to authenticated;
