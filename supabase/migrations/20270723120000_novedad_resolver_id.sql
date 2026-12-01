-- «Ya lo hice en Siigo» failed with «column reference "id" is ambiguous»: the variable had the same name as the column. Same behavior,
-- variable renamed. Reversible: re-create the previous body (variable «id»).
create or replace function public.novedad_resolver(p_clave text) returns void language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not (public.es_admin() or private.es_finanzas() or (p_clave like 'doc:%' and private.lider_contable((select x.sede_id from public.siigo_documentos x where x.id::text=substr(p_clave,5))))) then raise exception 'Solo administración o contabilidad marca esta novedad como resuelta.' using errcode='42501'; end if;
 if p_clave not like 'doc:%' then raise exception 'Esta novedad se resuelve en su proceso, no se marca a mano.'; end if;
 v_id:=substr(p_clave,5)::uuid;
 update public.siigo_documentos set datos=datos||jsonb_build_object('resuelto',true,'resuelto_por',auth.uid(),'resuelto_at',now()),updated_at=now() where siigo_documentos.id=v_id;
end $$;
