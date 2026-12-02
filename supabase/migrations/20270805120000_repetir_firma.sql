-- Repeat a bad customer signature (owner's order, 02/12/2026): administración, or the store's líder/franquiciado in pilot stores
-- (siigo_param «repetir_firma»), sends a signed contract back to signing with a mandatory reason. Nothing is deleted: the old signed copy
-- stays in contratos_copia_firmada marked «reemplazada» and in config_historial, and the reason goes to bitacora_contratos. Only a contract
-- still «firmado» or «Pagado Totalmente» (not delivered or closed) can be re-signed.
-- Reversible: drop function public.repetir_firma(uuid,text) and private.repetir_firma(uuid,text); drop trigger
-- contratos_copia_firmada_historial; drop columns contratos_copia_firmada.reemplazada_at / reemplazada_motivo.

alter table public.contratos_copia_firmada add column if not exists reemplazada_at timestamptz, add column if not exists reemplazada_motivo text;
create trigger contratos_copia_firmada_historial after insert or update or delete on public.contratos_copia_firmada for each row execute function private.config_historial();

create or replace function private.repetir_firma(p_contrato uuid, p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.contratos; quien text; roles text[]:=coalesce(private.roles_usuario(auth.uid()),'{}');
begin
 select * into c from public.contratos where id=p_contrato for update;
 if c.id is null then raise exception 'Contrato no encontrado.'; end if;
 if not (public.es_admin() or (coalesce(private.siigo_param(c.sede_id)->>'repetir_firma','')='true' and c.sede_id=any(coalesce(private.sedes_usuario(auth.uid()),'{}'))
   and ('asesora_lider'=any(roles) or 'franquiciado'=any(roles)))) then
  raise exception 'Repetir una firma lo autoriza administración (o la líder de la sede donde está activo).' using errcode='42501'; end if;
 if length(btrim(coalesce(p_motivo,'')))<5 then raise exception 'Escribe el motivo (mínimo 5 letras).'; end if;
 if c.fecha_firma_cliente is null and lower(coalesce(c.estado,''))<>'firmado' then raise exception 'Este contrato aún no está firmado: envía el enlace de firma normal.'; end if;
 if lower(coalesce(c.estado,'')) not in ('firmado','pagado totalmente') then raise exception 'Solo se repite la firma de un contrato firmado que aún no se ha entregado ni cerrado (estado: %).',c.estado; end if;
 select coalesce(nombre,email) into quien from public.profiles where id=auth.uid();
 update public.contratos_copia_firmada set reemplazada_at=now(),reemplazada_motivo=btrim(p_motivo) where contrato_id=c.id and reemplazada_at is null;
 insert into public.bitacora_contratos(contrato_id,accion,detalle,usuario)
 values(c.id,'Firma para repetir',jsonb_build_object('motivo',btrim(p_motivo),'firma_anterior',c.fecha_firma_cliente,'estado_anterior',c.estado)::text,coalesce(quien,'Administración'));
 update public.contratos set estado='borrador',firma_base64=null,fecha_firma_cliente=null where id=c.id;
end $$;

create or replace function public.repetir_firma(p_contrato uuid, p_motivo text) returns void
language sql security definer set search_path='' as $$ select private.repetir_firma(p_contrato,p_motivo); $$;
revoke execute on function public.repetir_firma(uuid,text) from public, anon;
grant execute on function public.repetir_firma(uuid,text) to authenticated;
