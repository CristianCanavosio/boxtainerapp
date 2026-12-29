-- 0064: la venta de contenedor marítimo tal cual no ocupa posición en planta (pedido de Cristian 29/12/2026).
-- Desde los dos caminos de la nota (PR #130), "Venta de contenedor marítimo" es el contenedor tal como está en stock,
-- sin modificaciones (como mucho, pintado). La asignación automática (0061) le daba la primera posición libre P1–P8
-- y la bloqueaba para un proyecto a medida. Ahora:
--   · _asignar_auto no le da posición (el supervisor y las fechas se ponen igual que antes).
--   · Los que ya están en ejecución con una posición la liberan.
-- Una nota de antes de los dos caminos (sin "camino") cuenta como venta de contenedor si es un "Contenedor" sin espacios,
-- ventanas ni puertas nuevas (la misma regla que caminoDe en web/nota.js).
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.

create or replace function _es_venta_contenedor(f jsonb) returns boolean language sql immutable as $$
  select case
    when coalesce(f->>'camino', '') <> '' then f->>'camino' = 'contenedor'
    else coalesce(f->>'prod', '') = 'Contenedor'
      and (jsonb_typeof(f->'espacios') is distinct from 'array' or jsonb_array_length(f->'espacios') = 0)
      and (jsonb_typeof(f->'ventanas') is distinct from 'array' or jsonb_array_length(f->'ventanas') = 0)
      and not (jsonb_typeof(f->'puertas') = 'array' and exists (
        select 1 from jsonb_array_elements(f->'puertas') x where coalesce(x->>'tipo', '') <> ''))
  end
$$;

create or replace function _asignar_auto(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  p proyectos; comp boolean; v_sup uuid; v_nom text; v_ini date; v_ent date; v_pos text; v_quien uuid;
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  t text; it jsonb; ult text;
begin
  select * into p from proyectos where id = p_id for update;
  if not found or p.etapa <> 'asignacion' then return false; end if;
  -- solo notas de pedido nuevas (las fichas viejas no dicen el producto)
  if coalesce(p.ficha->>'v', '') <> '2' or coalesce((p.ficha->>'borrador')::boolean, false) then return false; end if;
  -- cambio sin aprobar por el cliente o algo "a confirmar": lo resuelve el líder como siempre
  if nota_pendiente(p_id) then return false; end if;
  if coalesce(p.ficha->>'pExtP', '') = 'true' or coalesce(p.ficha->>'puertaP', '') = 'true' then return false; end if;

  comp := _es_company(p.ficha);
  -- supervisor: el que ya tenía, o uno del tipo (Company / a medida); con varios, el del último proyecto asignado
  select pf.id, pf.nombre into v_sup, v_nom from perfiles pf
  where pf.rol = 'supervisor' and pf.id = p.supervisor_id;
  if v_sup is null then
    select pf.id, pf.nombre into v_sup, v_nom from perfiles pf
    where pf.rol = 'supervisor' and pf.company = comp
    order by (select max(x.inicio) from proyectos x where x.supervisor_id = pf.id and x.id <> p_id) desc nulls last, pf.nombre
    limit 1;
  end if;
  if v_sup is null then return false; end if;

  v_ini := greatest(coalesce(p.inicio, hoy), hoy);
  v_ent := coalesce(p.entrega,
    case when coalesce(p.ficha->>'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$' then (p.ficha->>'fecha')::date end,
    hoy + case when comp then 5 else 15 end);
  -- posición en planta: solo los proyectos a medida, la primera libre. La venta de contenedor marítimo tal cual no
  -- se trabaja en la planta: no ocupa posición (0064)
  if not comp and not _es_venta_contenedor(p.ficha) and to_regclass('public.posiciones_planta') is not null then
    select pp.codigo into v_pos from posiciones_planta pp
    where pp.activa and not exists (select 1 from proyectos x where x.posicion = pp.codigo and x.etapa = 'ejecucion'
                                      and x.estado not in ('pausado','finalizado') and x.id <> p_id)
    order by pp.orden, pp.codigo limit 1;
  end if;

  -- recorrido: si el paso a "Por asignar" todavía no quedó anotado (la aprobación del administrador lo anota
  -- después), se anota acá para que quede antes que la asignación
  select a_etapa::text into ult from recorrido where proyecto_id = p_id order by id desc limit 1;
  if ult is distinct from 'asignacion' then
    insert into recorrido (proyecto_id, a_etapa, autor_id) values (p_id, 'asignacion', auth.uid());
  end if;

  perform set_config('app.asignando', '1', true);
  update proyectos set supervisor_id = v_sup, inicio = v_ini, entrega = v_ent,
    posicion = case when comp or _es_venta_contenedor(p.ficha) then posicion else v_pos end,
    etapa = 'ejecucion', estado = 'en-curso'
  where id = p_id;
  perform set_config('app.asignando', '', true);
  insert into recorrido (proyecto_id, a_etapa, detalle, autor_id)
  values (p_id, 'ejecucion', 'Asignación automática a ' || coalesce(nullif(v_nom, ''), 'supervisor'), auth.uid());

  -- órdenes de trabajo: las que sugiere la nota y todavía no se generaron
  v_quien := coalesce(auth.uid(), v_sup);
  if jsonb_typeof(p.ordenes_auto) = 'object' then
    for t, it in select key, value from jsonb_each(p.ordenes_auto) loop
      continue when t not in ('aluminio','madera','aires') or jsonb_typeof(it) <> 'array' or jsonb_array_length(it) = 0;
      continue when exists (select 1 from pedidos_carpinteria x where x.proyecto_id = p_id and x.taller = t and x.estado <> 'cancelado');
      insert into pedidos_carpinteria (proyecto_id, taller, creado_por, items, para_fecha, entregar_en, observaciones)
      values (p_id, t, v_quien, it, v_ini, p.deposito,
              'Generada automáticamente al confirmar el proyecto, con lo que dice la nota de pedido.');
    end loop;
  end if;
  return true;
end $$;
revoke all on function _asignar_auto(uuid) from public, anon, authenticated;

-- Los que ya están en ejecución con posición la liberan
do $$
begin
  perform set_config('app.asignando', '1', true);
  update proyectos set posicion = null
  where posicion is not null and etapa = 'ejecucion' and coalesce(ficha->>'v', '') = '2' and _es_venta_contenedor(ficha);
  perform set_config('app.asignando', '', true);
end $$;

-- Comprobación: debe dar true
select to_regprocedure('public._es_venta_contenedor(jsonb)') is not null
   and position('_es_venta_contenedor' in pg_get_functiondef('public._asignar_auto(uuid)'::regprocedure)) > 0
   and not exists (select 1 from proyectos where posicion is not null and etapa = 'ejecucion'
                   and coalesce(ficha->>'v', '') = '2' and _es_venta_contenedor(ficha)) as migracion_0064_ok;
