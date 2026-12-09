-- Cancán como producto de alquiler en inventario (orden del dueño, 09/12/2026).
-- Se registra como un vestido con clasificación «Cancán»; su categoría automática es «Complemento»,
-- que lo deja fuera del catálogo público, aliados, WhatsApp y marketing (lib/catalog-public.ts).
insert into public.clasificaciones_vestido(id, nombre, orden, activo)
select coalesce(max(id),0)+1, 'Cancán', coalesce(max(orden),0)+1, true from public.clasificaciones_vestido
where not exists (select 1 from public.clasificaciones_vestido where nombre='Cancán');

insert into public.categorias_vestido(clasificacion_id, nombre, precio_hasta, orden, activo)
select c.id, 'Complemento', null, 1, true from public.clasificaciones_vestido c
where c.nombre='Cancán' and not exists (select 1 from public.categorias_vestido k where k.clasificacion_id=c.id and k.nombre='Complemento');
