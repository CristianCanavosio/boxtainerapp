-- 0062: insumo "Mobiliario Company" (USD 2.500 c/u) para el Módulo habitable Company (pedido de Cristian 16/12/2026).
-- Agrupa todos los muebles de cocina, baño y habitaciones. La nota del Módulo habitable Company trae el ítem
-- "Mobiliario Company" (1 por unidad); el bajo mesada, la alacena y el mueble del baño siguen en la lista para el
-- taller y la orden de muebles, pero con costo 0. El ítem "Baño" se cobra sin el vanitory (Baño − Sanitario · Mueble),
-- porque el mueble ya está en el Mobiliario Company.
-- Cambio en _cot_calc_nota (copiada de la 0059): si la nota trae "Mobiliario Company", esos muebles sueltos van en 0.
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio.

insert into cot_insumos (codigo, nombre, rubro, unidad, costo_usd, para_vendedor, fuente, costo_actualizado_en)
values ('INS-MOB-COMPANY', 'MOBILIARIO COMPANY', 'Mobiliario', 'C/U', 2500, false, 'manual', now())
on conflict (codigo) do nothing;

insert into cot_equivalencias (clave, composicion)
values ('Mobiliario Company', '[{"insumo": "INS-MOB-COMPANY", "factor": 1}]'::jsonb)
on conflict (clave) do update set composicion = excluded.composicion, actualizado_en = now();

create or replace function _cot_calc_nota(p_lineas jsonb, p_prod text, p_tam text, p_unidades int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  -- 0059 (Cristian 9/12): 20 pies (también los cortados de un 20 DV: 10 pies, garita) usa 'margen_20';
  -- 40 pies (40 DV / 40 HC) y cualquier otro caso usan 'margen_default' (= Margen 40 pies)
  m numeric := coalesce(
    case when coalesce(p_tam, '') ~ '^20' then (select valor from cot_parametros where clave = 'margen_20') end,
    (select valor from cot_parametros where clave = 'margen_default'), 0);
  u int := greatest(1, least(999, coalesce(p_unidades, 1)));
  company boolean := false;   -- 0049: los Company se costean desde la nota, como el resto
  costo numeric := 0; sin int := 0; sin_nom jsonb := '[]'::jsonb;
  det jsonb := '[]'::jsonb; dcost jsonb := '[]'::jsonb;
  r record; c numeric; incl boolean;
  -- instalación eléctrica por m² (todos menos Company): la nota ya la trae, o sale de los m² de la mano de obra
  elec boolean := exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x
    where trim(x->>'clave') in ('Instalación eléctrica', 'Mano de obra general'));
  -- ventanas por m² (0031, todos menos Company): la nota nueva ya trae el ítem; en las guardadas antes,
  -- los m² salen de la medida de cada ventana ("Ventana Módena · 100 × 100" → 1 m² por unidad)
  vent_nueva boolean := exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x where trim(x->>'clave') in ('Aberturas: ventanas por m² (MO+MAT)', 'Ventana Company'));   -- 0051: Company
  -- baño como un solo ítem (0041, todos menos Company): las piezas fijas quedan incluidas, con costo 0
  -- pintura por m² (0042): si la nota trae "Pintura por m²", los tachos ("Pintura") quedan para el taller con costo 0
  pint_m2 boolean := exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x where trim(x->>'clave') = 'Pintura por m²');
  -- 0062 (Cristian 16/12): "Mobiliario Company" agrupa los muebles de cocina, baño y habitaciones del Módulo habitable
  -- Company; los muebles sueltos siguen para el taller y la carpintería, con costo 0
  mob boolean := exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x where trim(x->>'clave') = 'Mobiliario Company');
  bano boolean := not company and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x where trim(x->>'clave') = 'Baño');
begin
  for r in
    with rec_todas as (
      select _cot_clave_actual(clave) as clave, sum(cant) as cant, tam from recetas_tipologia
      where tipologia = p_prod and (tam = '' or tam = coalesce(p_tam, ''))
      group by 1, tam),
    nota0 as (
      select _cot_clave_actual(x->>'clave') as clave, sum(greatest(0, coalesce((x->>'cant')::numeric, 0))) as cant
      from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x
      where coalesce(trim(x->>'clave'), '') <> '' and (x->>'cant') ~ '^-?[0-9]+([.][0-9]+)?$'
      group by 1),
    vent_viejas as (   -- presupuestos guardados antes de la 0031 (no Company): m² y DVH desde la medida de cada ventana
      select clave, cant, _cot_medida_ventana(clave) * cant as m2
      from nota0
      where not company and not vent_nueva and _cot_es_ventana(clave) and _cot_medida_ventana(clave) is not null),
    nota as (   -- presupuestos guardados antes de la 0030: la instalación eléctrica sale de los m² de la mano de obra
      select clave, cant from nota0 where (elec or clave <> 'Instalación eléctrica')   -- Company: no se suma
        and not (company and clave in ('Aberturas: ventanas por m² (MO+MAT)', 'Aberturas: adicional vidrio DVH por m²',
                                       'Aberturas: hueco de ventana por m² (bastidor y corte)'))   -- Company: ventanas de su receta
      union all
      select 'Aberturas: ventanas por m² (MO+MAT)', sum(m2) from vent_viejas having sum(m2) > 0
      union all
      select 'Aberturas: adicional vidrio DVH por m²', sum(m2) from vent_viejas where clave ~* '^ventana dvh' having sum(m2) > 0
      union all
      select 'Instalación eléctrica', cant from nota0
      where elec and clave = 'Mano de obra general' and not exists (select 1 from nota0 where clave = 'Instalación eléctrica')),
    rec as (   -- la del tamaño manda sobre la de "cualquier tamaño"
      select distinct on (clave) clave, cant * u as cant from rec_todas
      -- con mano de obra por m² en la nota, la de la receta no se suma (regla de tres para todos)
      -- (menos en los Company: mantienen la mano de obra fija de su receta)
      -- 0048 (Cristian 1/12): los USD 80 por m² son TODA la mano de obra del taller, así que tampoco suman
      -- las colocaciones (bastidor, corte de chapa y colocación de aberturas…) ni la instalación eléctrica de la receta
      where company or not (clave ~* '(mano de obra|colocar|colocaci[oó]n|instalaci[oó]n el[eé]ctrica)'
                            and exists (select 1 from nota where nota.clave = 'Mano de obra general'))
      order by clave, (tam = '') ),
    todo as (
      select clave, cant from nota
      where not exists (select 1 from rec where rec.clave = nota.clave)
        and (not company or not exists (select 1 from rec) or
             clave ~ '^(Contenedor |Corte de contenedor|Flete$|Comisión de venta$|Amortización de planta)')
      union all select clave, cant from rec)
    select t.clave, t.cant from todo t
    where t.cant > 0 and t.clave !~* '^armado de '   -- sin costos de armado: van dentro de la mano de obra por m² (0032)
    order by t.clave
  loop
    -- tomas, luces, tablero, disyuntor, térmicas, cables… quedan incluidos en la instalación eléctrica por m²
    -- (siguen en la lista de materiales para el taller, pero con costo 0)
    incl := elec and r.clave <> 'Instalación eléctrica' and _cot_es_electrico(r.clave);
    -- cada ventana suelta queda incluida en el costo por m² (MO+MAT): sigue para el taller, con costo 0
    incl := incl or (not company and _cot_es_ventana(r.clave) and r.clave <> 'Ventana Company'   -- 0051
                     and (vent_nueva or _cot_medida_ventana(r.clave) is not null));
    -- 0041: las piezas fijas del baño van dentro del ítem "Baño"; lo que se sacó del maestro (plegados, "otros",
    -- eléctrica y pintura fijas por módulo) no suma si sigue en una receta de obra. Company: sin cambios.
    incl := incl or (bano and _cot_es_pieza_bano(r.clave)) or (not company and _cot_es_retirado(r.clave))
                 or (pint_m2 and r.clave = 'Pintura')
                 or (mob and r.clave in ('Cocina · Bajo mesada', 'Cocina · Alacena', 'Sanitario · Mueble'));   -- 0062
    c := case when incl then 0 else (_cot_costo_item(r.clave)).costo end;
    -- 0062: con Mobiliario Company el vanitory ya va ahí, así que el "Baño" se cobra sin el mueble (Cristian 16/12)
    if mob and r.clave = 'Baño' and c is not null then
      c := greatest(0, c - coalesce((_cot_costo_item('Sanitario · Mueble')).costo, 0));
    end if;
    det := det || jsonb_build_object('nombre', r.clave, 'cant', round(r.cant, 2));
    if c is null then sin := sin + 1; sin_nom := sin_nom || to_jsonb(r.clave);
    else costo := costo + r.cant * c; end if;
    dcost := dcost || jsonb_build_object('clave', r.clave, 'cant', round(r.cant, 2), 'costo', round(c, 2));
  end loop;
  return jsonb_build_object(
    'unidades', u, 'costo_total', round(costo, 2), 'margen', m,
    'precio_total', round(costo * (1 + m)), 'detalle', det, 'detalle_costo', dcost,
    'sin_costo', sin, 'sin_costo_nombres', sin_nom,
    'iva', coalesce((select valor from cot_parametros where clave = 'iva'), 0),
    'tipo_cambio', (select valor from cot_parametros where clave = 'tipo_cambio'),
    'validez_dias', coalesce((select valor from cot_parametros where clave = 'validez_dias'), 7)::int);
end $$;
revoke all on function _cot_calc_nota(jsonb, text, text, int) from public, anon, authenticated;
revoke all on function _cot_calc_nota(jsonb, text, text, int) from public, anon, authenticated;

select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Chequeo: el Baño de los Company queda en (baño − vanitory)
select (_cot_costo_item('Baño')).costo as bano, (_cot_costo_item('Sanitario · Mueble')).costo as vanitory,
       (_cot_costo_item('Baño')).costo - coalesce((_cot_costo_item('Sanitario · Mueble')).costo, 0) as bano_company;

-- Chequeo: el insumo y su equivalencia
select i.codigo, i.nombre, i.costo_usd, e.clave from cot_insumos i join cot_equivalencias e on e.composicion @> '[{"insumo": "INS-MOB-COMPANY"}]'::jsonb
where i.codigo = 'INS-MOB-COMPANY';
