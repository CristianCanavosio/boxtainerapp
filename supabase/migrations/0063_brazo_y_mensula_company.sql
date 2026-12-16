-- 0063: en los productos Company (pedido de Cristian 16/12/2026) la nota suma
--   · "Brazo hidráulico y antipánico" (USD 200) por cada puerta exterior;
--   · "Ménsula de aire acondicionado" (USD 100) por cada aire con equipo.
-- Solo crea los dos insumos y sus equivalencias; _cot_calc_nota no cambia.
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio.

insert into cot_insumos (codigo, nombre, rubro, unidad, costo_usd, para_vendedor, fuente, costo_actualizado_en) values
  ('INS-BRAZO-ANTIPANICO', 'BRAZO HIDRAULICO Y ANTIPANICO', 'Aberturas', 'C/U', 200, false, 'manual', now()),
  ('INS-MENSULA-AA', 'MENSULA DE AIRE ACONDICIONADO', 'Instalaciones', 'C/U', 100, false, 'manual', now())
on conflict (codigo) do nothing;

insert into cot_equivalencias (clave, composicion) values
  ('Brazo hidráulico y antipánico', '[{"insumo": "INS-BRAZO-ANTIPANICO", "factor": 1}]'::jsonb),
  ('Ménsula de aire acondicionado', '[{"insumo": "INS-MENSULA-AA", "factor": 1}]'::jsonb)
on conflict (clave) do update set composicion = excluded.composicion, actualizado_en = now();

select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Chequeo: los dos ítems con su precio (200 y 100)
select 'Brazo hidráulico y antipánico' as item, (_cot_costo_item('Brazo hidráulico y antipánico')).costo
union all select 'Ménsula de aire acondicionado', (_cot_costo_item('Ménsula de aire acondicionado')).costo;
