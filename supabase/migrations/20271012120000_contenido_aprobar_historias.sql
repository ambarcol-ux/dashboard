-- La líder de cada sede aprueba las historias de su sede (orden del dueño, 01/01/2027). Posts, carruseles y reels siguen siendo de
-- administración. Se ve y se cambia en Configuración › Roles. Reversible: delete from public.roles_permisos where permiso='contenido.aprobar_historias'.
insert into public.permisos(codigo,modulo,accion,descripcion,solo_admin,orden)
values ('contenido.aprobar_historias','Marketing','Aprobar historias de su sede','Aprueba y publica las historias que sube su sede en el Estudio de contenido; posts y reels los aprueba administración',false,
 coalesce((select max(orden) from public.permisos),0)+1)
on conflict (codigo) do nothing;
insert into public.roles_permisos(rol_id,permiso,activo)
select 'asesora_lider','contenido.aprobar_historias',true where exists(select 1 from public.roles where id='asesora_lider')
 and not exists(select 1 from public.roles_permisos x where x.rol_id='asesora_lider' and x.permiso='contenido.aprobar_historias');
-- Acceso dado el 01/01/2027 a asesoras y líderes al Estudio de contenido: que quede activo.
update public.roles_permisos set activo=true where permiso='panel.estudio_contenido' and rol_id in ('asesora','asesora_lider') and not activo;
