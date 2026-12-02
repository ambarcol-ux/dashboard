-- Videos of the user manual (owner's order, 02/12/2026): each manual module (manuales page module id) can have one or more videos
-- (Google Drive links) that play inside the page. Administración adds, edits, orders or hides them from the ERP; everyone signed in sees
-- the active ones. History: private.config_historial(). Reversible: drop table public.manual_videos.

create table if not exists public.manual_videos(
 id uuid primary key default gen_random_uuid(),
 modulo text not null,
 titulo text not null check (length(btrim(titulo))>=3),
 url text not null check (url ~* '^https://'),
 orden int not null default 0,
 activo boolean not null default true,
 creado_por uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index if not exists manual_videos_modulo on public.manual_videos(modulo,orden);
alter table public.manual_videos enable row level security;
create policy manual_videos_ver on public.manual_videos for select to authenticated using (activo or public.es_admin());
create policy manual_videos_admin_insert on public.manual_videos for insert to authenticated with check (public.es_admin());
create policy manual_videos_admin_update on public.manual_videos for update to authenticated using (public.es_admin()) with check (public.es_admin());
create trigger manual_videos_historial after insert or update or delete on public.manual_videos for each row execute function private.config_historial();

insert into public.manual_videos(modulo,titulo,url,orden) values
 ('arreglos','A · Vestido devuelto que va a lavandería','https://drive.google.com/file/d/1dwQA40HpnZnNoARJ7X-IedsQAUw07VAQ/view',1),
 ('arreglos','B · Ajuste o arreglo con costurera o sastre','https://drive.google.com/file/d/1pVXGR8LHOHbtmug5008F7Gg-Vb4jYnqF/view',2),
 ('arreglos','C · Pagarle al proveedor','https://drive.google.com/file/d/10wey70dyY3azNv9EMk-66AXHOHo1gQgy/view',3),
 ('arreglos','D · Lavado o arreglo hecho en la tienda','https://drive.google.com/file/d/1g1khjUETOZ5NANhtktHrXy5tdsX9XHBJ/view',4),
 ('arreglos','E · Pagarle el día a la persona por día','https://drive.google.com/file/d/1BtmUZ2zmWQHDOGFpvlYmUufdB-3aF-kf/view',5);
