-- 0041: Pulido del cotizador y de la solapa Materiales y costos (pedido de Cristian 30/11).
-- · Ventanas: siguen con el ítem de costo total por m² (MO+MAT: ventana + bastidor y corte). Nuevo: si el cliente
--   quiere solo los huecos, la nota cobra "Aberturas: hueco de ventana por m² (bastidor y corte)" = solo el
--   insumo BASTIDOR Y CORTE DE ABERTURA POR M2 (sin ventana, vidrio ni pedido a la carpintería).
-- · Revestimientos y pintura: los m² por cara salen de la medida del módulo (10' = 40, 20' = 65, 40' = 115 m²,
--   otra medida 4 m² por pie de largo). Eso lo calcula la nota (web/nota.js), no hace falta nada acá.
-- · Muros internos del croquis: cada uno es un "Muro interior" = insumo MURO INTERIOR (TABIQUE), USD 120.
-- · Baño: un ítem nuevo "Baño" = inodoro + vanitory (mueble y grifería) + lavamatic + espejo (arma su desglose con
--   lo que ya tenían esos ítems). Las piezas sueltas siguen para el taller con costo 0. Opcionales aparte:
--   ducha, mampara (ítem nuevo "Sanitario · Mampara") y termotanque (el de Instalaciones).
-- · Insumos: INS-018 pasa a "CHAPA LISA"; "CHAPA TRAPEZOIDAL" pasa a "CHAPA TRAPEZOIDAL ZINCADA".
--   Se desactivan (no se borran): plegados, "otros", instalación eléctrica módulo 20 y 40, y toda pintura que no sea
--   la que se llama solo "PINTURA". En la lista de Insumos los desactivados quedan escondidos.
-- · Recetas de las tipologías del cotizador: la pintura fija por módulo pasa a litros de PINTURA por m²
--   (0,2 l por m² de cada cara, igual que la nota), la eléctrica fija pasa a INSTALACION ELECTRICA POR M2 × m²
--   de la tipología, y plegados y "otros" salen. Respaldo antes de tocar: esquema respaldo_0041.
-- · Company: sin cambios en su receta (como con la mano de obra y lo eléctrico).
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio. Se puede correr más de una vez.
-- Necesita la 0040. Sin tablas temporales (se corre entero en el editor SQL de Supabase).

-- ══════════ Insumos e ítems nuevos ══════════
insert into cot_insumos (codigo, nombre, rubro, unidad, costo_usd, para_vendedor, fuente, costo_actualizado_en) values
  ('INS-MURO', 'MURO INTERIOR (TABIQUE)', 'Estructura', 'UN', 120, false, 'manual', now()),
  ('INS-BAST-M2', 'BASTIDOR Y CORTE DE ABERTURA POR M2', 'Aberturas', 'M2', 30, false, 'manual', now()),
  ('INS-043', 'MAMPARA DE DUCHA', 'Sanitarios', 'UN', 130, false, 'manual', now())
on conflict (codigo) do nothing;

insert into cot_equivalencias (clave, composicion) values
  ('Muro interior', '[{"insumo": "INS-MURO", "factor": 1}]'::jsonb),
  ('Aberturas: hueco de ventana por m² (bastidor y corte)', '[{"insumo": "INS-BAST-M2", "factor": 1}]'::jsonb),
  ('Sanitario · Mampara', '[{"insumo": "INS-043", "factor": 1}]'::jsonb)
on conflict (clave) do nothing;

-- "Baño": suma lo que ya tenían inodoro, mueble (vanitory), bacha (grifería), lavamatic y espejo.
-- Si ya existe (se corrió antes o Cristian lo cambió), no se toca.
insert into cot_equivalencias (clave, composicion)
select 'Baño', coalesce(jsonb_agg(c order by e.clave), '[]'::jsonb)
from cot_equivalencias e, jsonb_array_elements(e.composicion) c
where e.clave in ('Sanitario · Inodoro', 'Sanitario · Mueble', 'Sanitario · Bacha', 'Sanitario · Lavamatic', 'Sanitario · Espejo')
on conflict (clave) do nothing;

-- ══════════ Nombres ══════════
update cot_insumos set nombre = case when nombre = upper(nombre) then 'CHAPA LISA' else 'Chapa lisa' end
where codigo = 'INS-018' and lower(trim(nombre)) <> 'chapa lisa';
update cot_insumos set nombre = case when nombre = upper(nombre) then 'CHAPA TRAPEZOIDAL ZINCADA' else 'Chapa trapezoidal zincada' end
where lower(trim(nombre)) = 'chapa trapezoidal';

-- ¿Es una pieza fija del baño? (mismo criterio que esPiezaBano en web/maestro.js)
create or replace function _cot_es_pieza_bano(p text) returns boolean
language sql immutable set search_path = public as $$
  select trim(coalesce(p, '')) in ('Sanitario · Inodoro', 'Sanitario · Bacha', 'Sanitario · Mueble', 'Sanitario · Lavamatic', 'Sanitario · Espejo')
$$;

-- ¿Es algo que se sacó del maestro? (mismo criterio que esRetirado en web/maestro.js)
create or replace function _cot_es_retirado(p text) returns boolean
language sql immutable set search_path = public as $$
  select lower(trim(coalesce(p, ''))) ~ '^(plegados?|otros?|pintura (exterior|interior) m[oó]dulo|instalaci[oó]n el[eé]ctrica m[oó]dulo)([^a-z]|$)'
$$;

-- ══════════ Sacar del maestro y pasar las recetas de tipologías a m² ══════════
create schema if not exists respaldo_0041;
revoke all on schema respaldo_0041 from public, anon, authenticated;

do $$
declare
  pint text; n int; uni text; f_m2 numeric;
begin
  -- respaldo de las recetas de tipologías y de los insumos (solo la primera vez)
  if to_regclass('respaldo_0041.cot_recetas') is null then
    create table respaldo_0041.cot_recetas as select * from cot_recetas;
    create table respaldo_0041.cot_insumos as select * from cot_insumos;
    create table respaldo_0041.cot_equivalencias as select * from cot_equivalencias;
  end if;

  -- la pintura que queda: la que se llama solo "Pintura"; si no hay, la del litro (INS-054)
  select codigo into pint from cot_insumos where lower(trim(nombre)) = 'pintura' order by activo desc, codigo limit 1;
  if pint is null and exists (select 1 from cot_insumos where codigo = 'INS-054') then
    pint := 'INS-054';
    update cot_insumos set nombre = case when nombre = upper(nombre) then 'PINTURA' else 'Pintura' end where codigo = pint;
  end if;
  -- cuánto de esa pintura va por m² de cara: 0,2 l (20 l rinden 100 m², el mismo supuesto de la nota)
  select lower(coalesce(unidad, '')) into uni from cot_insumos where codigo = pint;
  f_m2 := case when uni ~ '^m' then 1 when uni ~ 'tacho|balde' then 0.01 else 0.2 end;
  if pint is not null then
    update cot_insumos set activo = true where codigo = pint;
    -- el ítem "Pintura" de la nota (tacho de 20 l) usa esa pintura
    insert into cot_equivalencias (clave, composicion)
      values ('Pintura', jsonb_build_array(jsonb_build_object('insumo', pint, 'factor', f_m2 * 100)))
      on conflict (clave) do update set composicion = excluded.composicion, actualizado_en = now()
      where not (cot_equivalencias.composicion @> jsonb_build_array(jsonb_build_object('insumo', pint)));
  end if;

  -- recetas de tipologías (Company no): pintura fija por módulo → pintura por m² de cara
  if pint is not null then
    insert into cot_recetas (tipologia, insumo, cant)
    select r.tipologia, pint,
           sum(f_m2 * case coalesce(t.pies, 20) when 10 then 40 when 20 then 65 when 40 then 115 else 4 * t.pies end)
    from cot_recetas r join cot_insumos i on i.codigo = r.insumo join cot_tipologias t on t.codigo = r.tipologia
    where i.nombre ~* '^\s*pintura\s+(exterior|interior)' and r.cant > 0 and t.nombre !~* 'company'
    group by r.tipologia
    on conflict (tipologia, insumo) do update set cant = cot_recetas.cant + excluded.cant;
  end if;
  -- eléctrica fija por módulo → instalación eléctrica por m² × m² de la tipología
  if exists (select 1 from cot_insumos where codigo = 'INS-ELEC-M2') then
    insert into cot_recetas (tipologia, insumo, cant)
    select distinct r.tipologia, 'INS-ELEC-M2', t.m2
    from cot_recetas r join cot_insumos i on i.codigo = r.insumo join cot_tipologias t on t.codigo = r.tipologia
    where i.nombre ~* '^\s*instalaci[oó]n\s+el[eé]ctrica\s+m[oó]dulo' and r.cant > 0 and t.m2 > 0 and t.nombre !~* 'company'
    on conflict (tipologia, insumo) do nothing;
  end if;
  -- lo que sale de las recetas (Company conserva las suyas)
  delete from cot_recetas r using cot_insumos i, cot_tipologias t
  where i.codigo = r.insumo and t.codigo = r.tipologia and t.nombre !~* 'company'
    and (i.nombre ~* '^\s*pintura\s+(exterior|interior)' or i.nombre ~* '^\s*instalaci[oó]n\s+el[eé]ctrica\s+m[oó]dulo'
         or i.nombre ~* '^\s*plegados?\M' or i.nombre ~* '^\s*otros?\s*$');

  -- desactivar en el maestro (no se borran: Company y las recetas de obra los pueden seguir usando)
  update cot_insumos set activo = false
  where activo and (
        nombre ~* '^\s*plegados?\M'
     or nombre ~* '^\s*otros?\s*$'
     or nombre ~* '^\s*instalaci[oó]n\s+el[eé]ctrica\s+m[oó]dulo'
     or (nombre ~* '^\s*pintura' and codigo is distinct from pint));
  get diagnostics n = row_count;
  raise notice 'Insumos desactivados: %', n;

  -- el ítem "Otros" deja de estar en Ítems de proyectos
  delete from cot_equivalencias where lower(trim(clave)) in ('otro', 'otros');
end $$;

-- ══════════ Cálculo de la nota (el de la 0034 + baño, hueco de ventana y lo que se sacó) ══════════
create or replace function _cot_calc_nota(p_lineas jsonb, p_prod text, p_tam text, p_unidades int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  m numeric := coalesce((select valor from cot_parametros where clave = 'margen_default'), 0);
  u int := greatest(1, least(999, coalesce(p_unidades, 1)));
  company boolean := coalesce(p_prod, '') ~ 'Company$';
  costo numeric := 0; sin int := 0; sin_nom jsonb := '[]'::jsonb;
  det jsonb := '[]'::jsonb; dcost jsonb := '[]'::jsonb;
  r record; c numeric; incl boolean;
  -- instalación eléctrica por m² (todos menos Company): la nota ya la trae, o sale de los m² de la mano de obra
  elec boolean := not (coalesce(p_prod, '') ~ 'Company$') and exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x
    where trim(x->>'clave') in ('Instalación eléctrica', 'Mano de obra general'));
  -- ventanas por m² (0031, todos menos Company): la nota nueva ya trae el ítem; en las guardadas antes,
  -- los m² salen de la medida de cada ventana ("Ventana Módena · 100 × 100" → 1 m² por unidad)
  vent_nueva boolean := exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_lineas) = 'array' then p_lineas else '[]'::jsonb end) x where trim(x->>'clave') = 'Aberturas: ventanas por m² (MO+MAT)');
  -- baño como un solo ítem (0041, todos menos Company): las piezas fijas quedan incluidas, con costo 0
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
      where company or not (clave ~* '^mano de obra' and exists (select 1 from nota where nota.clave = 'Mano de obra general'))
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
    incl := incl or (not company and _cot_es_ventana(r.clave)
                     and (vent_nueva or _cot_medida_ventana(r.clave) is not null));
    -- 0041: las piezas fijas del baño van dentro del ítem "Baño"; lo que se sacó del maestro (plegados, "otros",
    -- eléctrica y pintura fijas por módulo) no suma si sigue en una receta de obra. Company: sin cambios.
    incl := incl or (bano and _cot_es_pieza_bano(r.clave)) or (not company and _cot_es_retirado(r.clave));
    c := case when incl then 0 else (_cot_costo_item(r.clave)).costo end;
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

-- Los presupuestos abiertos quedan al día (los aceptados no cambian)
select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Para revisar: qué quedó desactivado, los nombres nuevos y el desglose del baño
select 'desactivado' as que, codigo, nombre, costo_usd from cot_insumos
  where not activo and codigo not in (select codigo from respaldo_0041.cot_insumos where not activo)
union all
select 'nombre', codigo, nombre, costo_usd from cot_insumos where codigo = 'INS-018' or nombre ~* 'trapezoidal' or lower(trim(nombre)) = 'pintura'
union all
select 'ítem: ' || e.clave, x.codigo, x.nombre, round(x.costo_usd * (c->>'factor')::numeric, 2)
from cot_equivalencias e, jsonb_array_elements(e.composicion) c left join cot_insumos x on x.codigo = c->>'insumo'
where e.clave in ('Baño', 'Muro interior', 'Aberturas: hueco de ventana por m² (bastidor y corte)', 'Sanitario · Mampara')
order by 1, 2;
