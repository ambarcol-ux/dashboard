-- Quien revisa y paga una cuenta de cobro (contadora o franquiciado de esa sede) puede abrir su PDF firmado y la planilla PILA.
-- Reversible: drop policy cuentas_cobro_archivos_leer on storage.objects.
create or replace function private.cc_archivo_visible(p_name text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.cuentas_cobro k where (k.pdf_path=p_name or k.pila_path=p_name) and private.cc_ve(k.sede_id)); $$;
drop policy if exists cuentas_cobro_archivos_leer on storage.objects;
create policy cuentas_cobro_archivos_leer on storage.objects for select to authenticated
 using (bucket_id='comprobantes_proveedores' and private.cc_archivo_visible(name));
