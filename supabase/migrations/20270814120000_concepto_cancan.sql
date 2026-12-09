-- Servicios sin vestido (orden del dueño 09/12/2026): alquiler de cancán como adicional del contrato, junto a la lavandería que ya existe.
-- Reversible: update public.conceptos_contrato set activo=false where nombre='Alquiler de cancán';
insert into public.conceptos_contrato(codigo,nombre,tipo,orden)
select coalesce(max(codigo),0)+1,'Alquiler de cancán','accesorio',25 from public.conceptos_contrato
where not exists(select 1 from public.conceptos_contrato where lower(nombre)='alquiler de cancán');
