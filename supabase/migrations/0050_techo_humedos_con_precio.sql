-- 0050: el revestimiento de techo de baño y cocina toma el precio del de paredes (pedido de Cristian 4/12/2026, en producción).
-- En el presupuesto 14 apareció "Revestimiento de techo símil mármol (baño/cocina)" sin costo: solo el de paredes tenía
-- equivalencia en Ítems de proyectos. Para cada "Revestimiento <X> (baño/cocina)" que tenga equivalencia, se crea
-- "Revestimiento de techo <x> (baño/cocina)" con la misma composición, si todavía no existe (no pisa nada cargado a mano).
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio.

insert into cot_equivalencias (clave, composicion)
select 'Revestimiento de techo ' || lower(substring(e.clave from '^Revestimiento (.+) \(baño/cocina\)$')) || ' (baño/cocina)', e.composicion
from cot_equivalencias e
where e.clave ~ '^Revestimiento (?!de techo ).+ \(baño/cocina\)$'
  and jsonb_array_length(e.composicion) > 0
on conflict (clave) do nothing;

select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Chequeo: los de techo con su composición
select clave, composicion from cot_equivalencias where clave ~ '\(baño/cocina\)$' order by clave;
