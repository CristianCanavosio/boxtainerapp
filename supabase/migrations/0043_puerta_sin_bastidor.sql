-- 0043: La puerta exterior se cobra sin bastidor (decisión de Cristian 30/11): el precio de la puerta ya lo incluye.
-- Antes cada ítem "Puerta exterior · …" sumaba la puerta + el BASTIDOR DE PUERTA (o de puerta ventana).
-- Ahora queda solo la puerta. Los insumos de bastidor no se borran (las ventanas usan BASTIDOR Y CORTE POR M2, que no cambia).
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio. Se puede correr más de una vez.

update cot_equivalencias e
set composicion = (select jsonb_agg(c) from jsonb_array_elements(e.composicion) c
                   where not exists (select 1 from cot_insumos i where i.codigo = c->>'insumo' and i.nombre ~* 'bastidor')),
    actualizado_en = now()
where e.clave ~* '^puerta exterior'
  and exists (select 1 from jsonb_array_elements(e.composicion) c join cot_insumos i on i.codigo = c->>'insumo' where i.nombre ~* 'bastidor')
  and exists (select 1 from jsonb_array_elements(e.composicion) c join cot_insumos i on i.codigo = c->>'insumo' where i.nombre !~* 'bastidor');

select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Para revisar: cada puerta exterior y su costo
select e.clave, string_agg(i.nombre || ' USD ' || coalesce(round(i.costo_usd, 2)::text, '?'), ' + ') as lleva
from cot_equivalencias e, jsonb_array_elements(e.composicion) c left join cot_insumos i on i.codigo = c->>'insumo'
where e.clave ~* '^puerta exterior'
group by e.clave order by e.clave;
