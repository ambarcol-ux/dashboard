-- Kit de piezas del vestido (orden del dueño, 29/12/2026): se entregaba sin mangas, moño, guantes o collar y llegaban reclamos.
-- vestidos.piezas: null = aún sin revisar; [] = no lleva piezas sueltas; [{nombre,valor}] = piezas con su valor de reposición.
-- entregas_bitacora.piezas_entregadas: lo que la asesora verificó al entregar (y la clienta firma en el acta).
-- contratos.piezas_faltantes: lo que no volvió en la devolución (se descuenta del depósito). Reversible: drop de las columnas.
alter table public.vestidos add column if not exists piezas jsonb;
alter table public.vestidos drop constraint if exists vestidos_piezas_check;
alter table public.vestidos add constraint vestidos_piezas_check check (piezas is null or jsonb_typeof(piezas)='array');
alter table public.entregas_bitacora add column if not exists piezas_entregadas jsonb;
alter table public.contratos add column if not exists piezas_faltantes jsonb;
