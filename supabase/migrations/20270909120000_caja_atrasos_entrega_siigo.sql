-- Sin pedirlo por fuera:
-- 1) «Permitir días atrasados» por sede (Cierres de caja › Cuentas y caja menor): hasta una fecha, la sede registra movimientos de más
--    de 31 días atrás. Reemplaza las excepciones fijas de Villavicencio (15/12) y Bogotá (31/12), que pasan a caja_config.
-- 2) «Entregar sin depósito» por contrato (Depósitos y devoluciones), con depósito pactado en 0 y motivo.
-- 3) «Ya está en Siigo» en Novedades contables: un documento con error que ya existe en Siigo se marca con su número y no se reenvía.
-- Aditivo. Reversión: drop function public.caja_permitir_atrasos(uuid,date,text), private.caja_atrasos(uuid),
--   public.contrato_entrega_sin_deposito(uuid,text), public.novedad_ya_en_siigo(text,text);
--   restaurar la regla de 31 días con las fechas fijas; alter table public.caja_config drop column atrasos_hasta, drop column atrasos_motivo;

alter table public.caja_config add column if not exists atrasos_hasta date, add column if not exists atrasos_motivo text;
update public.caja_config set atrasos_hasta=date '2026-12-31',atrasos_motivo='Poner al día la caja atrasada (orden del dueño)'
 where sede_id='c5a8e454-b89f-417d-9f01-b74253b5a237' and atrasos_hasta is null;

create or replace function private.caja_atrasos(p_sede uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select private.caja_hoy()<=atrasos_hasta from public.caja_config where sede_id=p_sede),false) $$;

do $m$
declare f text:=pg_get_functiondef('private.registrar_movimiento_caja(jsonb)'::regprocedure);
 viejo text:='and not (s=''011a56fd-a1bc-43a7-8bcc-4a7bb5a60457''::uuid and private.caja_hoy()<=date ''2026-12-15'') and not (s=''c5a8e454-b89f-417d-9f01-b74253b5a237''::uuid and private.caja_hoy()<=date ''2026-12-31''))';
 nuevo text:='and not private.caja_atrasos(s))';
begin
 if position('private.caja_atrasos' in f)=0 then
  if position(viejo in f)=0 then raise exception 'registrar_movimiento_caja: no se encontró la regla de 31 días'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;

create or replace function public.caja_permitir_atrasos(p_sede uuid,p_hasta date,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.es_finanzas() then raise exception 'Solo administración o contabilidad.' using errcode='42501'; end if;
 if p_hasta is not null and (p_hasta<private.caja_hoy() or p_hasta>private.caja_hoy()+60) then raise exception 'Elige una fecha entre hoy y los próximos 60 días.'; end if;
 if p_hasta is not null and length(btrim(coalesce(p_motivo,'')))<5 then raise exception 'Escribe el motivo (mínimo 5 caracteres).'; end if;
 update public.caja_config set atrasos_hasta=p_hasta,atrasos_motivo=case when p_hasta is null then null else btrim(p_motivo) end,actualizado_por=auth.uid(),updated_at=now() where sede_id=p_sede;
 if not found then raise exception 'Primero define el inicio de caja de la sede.'; end if;
end $$;

-- caja_inicios también devuelve la excepción vigente.
do $m$
declare f text:=pg_get_functiondef('private.caja_inicios()'::regprocedure);
 viejo text:='''saldo_inicio'',coalesce(k.saldo_inicio,0),';
 nuevo text:='''saldo_inicio'',coalesce(k.saldo_inicio,0),''atrasos_hasta'',k.atrasos_hasta,''atrasos_motivo'',k.atrasos_motivo,';
begin
 if position('atrasos_hasta' in f)=0 then
  if position(viejo in f)=0 then raise exception 'caja_inicios: no se encontró el texto'; end if;
  execute replace(f,viejo,nuevo);
 end if;
end $m$;

create or replace function public.contrato_entrega_sin_deposito(p_contrato uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare c public.contratos;
begin
 if not private.es_finanzas() then raise exception 'Solo administración o contabilidad autoriza entregar sin depósito.' using errcode='42501'; end if;
 if length(btrim(coalesce(p_motivo,'')))<5 then raise exception 'Escribe el motivo (mínimo 5 caracteres).'; end if;
 select * into c from public.contratos where id=p_contrato for update;
 if c.id is null then raise exception 'Contrato no encontrado.'; end if;
 if c.entrega_sin_deposito then raise exception 'Este contrato ya está autorizado para entregar sin depósito.'; end if;
 if coalesce(c.valor_deposito,0)<>0 then raise exception 'Primero deja el depósito en 0 con «Modificar valor».'; end if;
 if coalesce(private.deposito_pagado(c.id),0)>0 then raise exception 'Este contrato tiene depósito pagado: no aplica.'; end if;
 update public.contratos set entrega_sin_deposito=true where id=c.id;
 insert into public.bitacora_contratos(contrato_id,accion,detalle,usuario) values(c.id,'Entrega sin depósito autorizada',btrim(p_motivo),(select coalesce(nombre,email) from public.profiles where id=auth.uid()));
end $$;

create or replace function public.novedad_ya_en_siigo(p_clave text,p_numero text) returns void language plpgsql security definer set search_path='' as $$
declare v_id uuid; d public.siigo_documentos; n text:=upper(btrim(coalesce(p_numero,'')));
begin
 if p_clave not like 'docerr:%' then raise exception 'Solo aplica a documentos con error en Siigo.'; end if;
 v_id:=substr(p_clave,8)::uuid;
 select * into d from public.siigo_documentos where id=v_id for update;
 if d.id is null then raise exception 'Documento no encontrado.'; end if;
 if not (public.es_admin() or private.es_finanzas() or private.lider_contable(d.sede_id)) then raise exception 'Solo administración o contabilidad.' using errcode='42501'; end if;
 if d.estado not in ('error','pendiente') then raise exception 'Este documento ya no está en error.'; end if;
 if n !~ '^[A-Z]{1,4}-\d{1,3}-\d{1,9}$' then raise exception 'Escribe el número como aparece en Siigo, por ejemplo RC-1-246.'; end if;
 update public.siigo_documentos set estado='anulado',siigo_numero=n,
  datos=coalesce(datos,'{}'::jsonb)||jsonb_build_object('resuelto',true,'ya_en_siigo',n,'resuelto_por',auth.uid(),'resuelto_at',now()),
  error=left('Ya estaba en Siigo como '||n||'; no se envía. '||coalesce(error,''),1000),updated_at=now() where id=v_id;
end $$;
