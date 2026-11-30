-- 0044: Mano de obra por m² directa (pedido de Cristian 30/11): m² de piso × USD 45.
-- Antes (0029) era el costo del módulo de referencia (MO 40 sin baño, USD 1300) ÷ 29,74 m² ≈ USD 43,71 por m².
-- · Insumo nuevo "MANO DE OBRA POR M2" (USD 45): se cambia en Materiales y costos → Insumos.
-- · "Mano de obra general" (Ítems de proyectos) = ese insumo × 1. Ya no se divide por el módulo de referencia.
-- · La instalación eléctrica queda INCLUIDA en esos USD 45 (decisión de Cristian 30/11): el insumo
--   INSTALACION ELECTRICA POR M2 pasa a USD 0 (sigue en la lista del taller, sin costo).
-- · Company sigue con su mano de obra fija (USD 2000 de su receta). El cotizador por tipología no cambia.
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio. Se puede correr más de una vez.

insert into cot_insumos (codigo, nombre, rubro, unidad, costo_usd, para_vendedor, fuente, costo_actualizado_en)
values ('INS-MO-M2', 'MANO DE OBRA POR M2', 'Mano de Obra', 'M2', 45, false, 'manual', now())
on conflict (codigo) do nothing;

insert into cot_equivalencias (clave, composicion)
values ('Mano de obra general', '[{"insumo": "INS-MO-M2", "factor": 1}]'::jsonb)
on conflict (clave) do update set composicion = excluded.composicion, actualizado_en = now();

-- la eléctrica va dentro de la mano de obra
update cot_insumos set costo_usd = 0, costo_actualizado_en = now(),
  nombre = 'INSTALACION ELECTRICA POR M2 (INCLUIDA EN MANO DE OBRA)'
where codigo = 'INS-ELEC-M2' and (costo_usd is distinct from 0 or nombre !~* 'incluida');

-- Mismo cálculo de siempre, sin la división por el módulo de referencia
create or replace function _cot_costo_item(p_clave text, out costo numeric, out falta boolean)
language plpgsql stable security definer set search_path = public as $$
declare comp jsonb; i cot_insumos;
begin
  falta := false; costo := null;
  select composicion into comp from cot_equivalencias where clave = p_clave and jsonb_array_length(composicion) > 0;
  if comp is not null then
    select sum(x.costo_usd * coalesce((e->>'factor')::numeric, 0)), bool_or(x.costo_usd is null or x.codigo is null)
      into costo, falta
    from jsonb_array_elements(comp) e left join cot_insumos x on x.codigo = e->>'insumo';
    if falta then costo := null; end if;
    return;
  end if;
  select * into i from cot_insumos
    where activo and (codigo = trim(p_clave) or lower(trim(nombre)) = lower(trim(p_clave)))
    order by (codigo = trim(p_clave)) desc, codigo limit 1;
  if found then
    costo := i.costo_usd; falta := i.costo_usd is null; return;
  end if;
  select nullif(l.costo, 0) into costo from lista_costos l where l.clave = p_clave;
end $$;
revoke all on function _cot_costo_item(text) from public, anon, authenticated;

select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Para revisar: mano de obra 45 por m² y eléctrica 0
select (_cot_costo_item('Mano de obra general')).costo as mano_de_obra_por_m2,
       (_cot_costo_item('Instalación eléctrica')).costo as electrica_por_m2;
