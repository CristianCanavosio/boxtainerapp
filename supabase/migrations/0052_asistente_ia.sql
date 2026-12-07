-- 0052: Asistente de IA (conector MCP), primera versión: SOLO LEE.
-- Funciones ia_* que llama la Edge Function supabase/functions/asistente (ver docs/asistente-ia.md).
--
-- Cómo cuida los permisos:
--   · Todas son SECURITY INVOKER: corren con el usuario que conectó Claude, así que Row Level Security
--     decide qué filas ve, exactamente igual que en la app. Ninguna es SECURITY DEFINER.
--   · Se pueden ejecutar solo con sesión (authenticated). anon y public no.
--   · Plata: el valor de venta solo aparece para administrador y ventas (igual que en la pantalla de la app);
--     costos, márgenes y desvíos en USD solo para el administrador. ia_costeo_proyecto falla con 42501 para
--     cualquier otro rol.
--   · No crea tablas ni cambia ninguna tabla, política ni función que use la app.
--
-- Agrega también la vista ia_semaforo_pedidos (security_invoker), con la misma regla del semáforo que hoy
-- calcula la app en web/pedidos-carp.js (avisoPedido). La app todavía no la usa.
--
-- Se puede correr más de una vez. Para sacarlo: ver "Apagar el asistente" en docs/asistente-ia.md.

-- ══════════════ AYUDANTES ══════════════

-- Fecha de hoy en Argentina
create or replace function _ia_hoy() returns date
language sql stable security invoker set search_path = public as $$
  select (now() at time zone 'America/Argentina/Buenos_Aires')::date
$$;

-- Fecha y hora en Argentina, como texto
create or replace function _ia_ts(t timestamptz) returns text
language sql stable security invoker set search_path = public as $$
  select to_char(t at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD HH24:MI')
$$;

-- Horas como las muestra la app (fmtHoras): "35 min", "5.5 h", "3 días"
create or replace function _ia_fmt_horas(h numeric) returns text
language sql immutable security invoker set search_path = public as $$
  select case when h < 1 then round(h * 60)::text || ' min'
              when h < 48 then trim_scale(round(h, 1))::text || ' h'
              else round(h / 24)::text || ' días' end
$$;

-- Avance esperado según inicio y entrega (calcAvanceEsperado de la app)
create or replace function _ia_avance_esperado(p_inicio date, p_entrega date) returns int
language sql stable security invoker set search_path = public as $$
  select case when p_inicio is null or p_entrega is null then null
              when p_entrega - p_inicio <= 0 then 100
              else greatest(0, least(100, round((_ia_hoy() - p_inicio)::numeric / (p_entrega - p_inicio) * 100)))::int end
$$;

-- ¿Ve el valor de venta? Igual que la app (veoPrecio): administrador y ventas.
create or replace function _ia_ve_precio() returns boolean
language sql stable security invoker set search_path = public as $$
  select coalesce(mi_rol()::text in ('admin','ventas'), false)
$$;

-- ¿Ve plata (costos, márgenes, desvíos en USD)? Solo el administrador.
create or replace function _ia_ve_plata() returns boolean
language sql stable security invoker set search_path = public as $$
  select coalesce(mi_rol()::text = 'admin', false)
$$;

-- Nombre de una persona (perfiles ya está protegido por RLS)
create or replace function _ia_nombre(p_id uuid) returns text
language sql stable security invoker set search_path = public as $$
  select nullif(coalesce(nullif(nombre, ''), email), '') from perfiles where id = p_id
$$;

-- Texto para buscar con ilike (escapa % y _)
create or replace function _ia_patron(p text) returns text
language sql immutable security invoker set search_path = public as $$
  select '%' || replace(replace(replace(trim(p), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;

-- Encuentra UN proyecto por número, nombre o cliente, entre los que el usuario puede ver.
-- pid: el proyecto si hay uno solo. respuesta: si no hay ninguno o hay varios ({"candidatos": [...]}).
-- Si hay una sola coincidencia exacta (número, nombre o cliente idénticos), elige esa.
create or replace function _ia_resolver(p_proyecto text, out pid uuid, out respuesta jsonb)
language plpgsql stable security invoker set search_path = public as $$
declare
  t text := trim(coalesce(p_proyecto, ''));
  ids uuid[];
begin
  if t = '' then
    respuesta := jsonb_build_object('error', 'Falta decir qué proyecto: número, nombre o cliente.');
    return;
  end if;
  if t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into pid from proyectos where id = t::uuid;
    if pid is not null then return; end if;
  end if;
  select array_agg(id) into ids from proyectos
   where lower(coalesce(numero_proyecto, '')) = lower(t) or lower(nombre) = lower(t) or lower(cliente) = lower(t);
  if coalesce(array_length(ids, 1), 0) = 1 then pid := ids[1]; return; end if;
  select array_agg(id) into ids from proyectos
   where numero_proyecto ilike _ia_patron(t) or nombre ilike _ia_patron(t) or cliente ilike _ia_patron(t);
  if coalesce(array_length(ids, 1), 0) = 1 then pid := ids[1]; return; end if;
  if coalesce(array_length(ids, 1), 0) = 0 then
    respuesta := jsonb_build_object('encontrado', false,
      'mensaje', format('No encontré ningún proyecto que coincida con "%s" entre los que podés ver.', t));
    return;
  end if;
  respuesta := jsonb_build_object(
    'mensaje', format('Hay %s proyectos que coinciden con "%s". Preguntale al usuario cuál.', array_length(ids, 1), t),
    'candidatos', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', p.id, 'numero', p.numero_proyecto, 'nombre', p.nombre, 'cliente', p.cliente,
        'etapa', p.etapa, 'estado', p.estado, 'entrega', p.entrega)) order by p.creado_en desc), '[]'::jsonb)
      from (select * from proyectos where id = any(ids) order by creado_en desc limit 20) p));
end $$;

-- Costo unitario de un ítem (misma regla que _cot_costo_item de la 0028, pero SECURITY INVOKER:
-- las tablas de costos tienen RLS, así que a cualquiera que no sea admin le devuelve vacío).
create or replace function _ia_costo_unitario(p_clave text) returns numeric
language plpgsql stable security invoker set search_path = public as $$
declare comp jsonb; c numeric; falta boolean;
begin
  select composicion into comp from cot_equivalencias where clave = p_clave and jsonb_array_length(composicion) > 0;
  if comp is not null then
    select sum(x.costo_usd * coalesce((e->>'factor')::numeric, 0)), bool_or(x.costo_usd is null or x.codigo is null)
      into c, falta
    from jsonb_array_elements(comp) e left join cot_insumos x on x.codigo = e->>'insumo';
    return case when falta then null else c end;
  end if;
  select costo_usd into c from cot_insumos
   where activo and (codigo = trim(p_clave) or lower(trim(nombre)) = lower(trim(p_clave)))
   order by (codigo = trim(p_clave)) desc, codigo limit 1;
  if found then return c; end if;
  select nullif(l.costo, 0) into c from lista_costos l where l.clave = p_clave;
  return c;
end $$;

-- ══════════════ SEMÁFORO DE PEDIDOS A PROVEEDORES ══════════════
-- Misma regla que avisoPedido() en web/pedidos-carp.js:
--   enviado sin respuesta: más de 4 h amarillo, más de 24 h rojo (desde que se creó el pedido)
--   rechazado: rojo
--   aceptado / en fabricación: fecha comprometida vencida → rojo; la carpintería lo tiene después de
--     la fecha que necesita la obra → amarillo; vence en 2 días o menos → amarillo
--   listo: verde (coordinar retiro; en aires, revisar la colocación)
-- security_invoker: cada uno ve solo los pedidos que ya ve en la app.
create or replace view ia_semaforo_pedidos with (security_invoker = true) as
select pc.id, pc.numero, pc.proyecto_id, pc.taller, pc.proyecto_nombre, pc.estado,
       pc.para_fecha, pc.fecha_compromiso, pc.entregar_en, pc.observaciones, pc.nota_taller, pc.items,
       pc.creado_por, pc.creado_en, pc.actualizado_en,
       t.horas_sin_respuesta, t.dias_al_compromiso,
       case
         when pc.estado = 'enviado' and t.horas > 24 then 'rojo'
         when pc.estado = 'enviado' and t.horas > 4 then 'amarillo'
         when pc.estado = 'rechazado' then 'rojo'
         when pc.estado in ('aceptado','en_fabricacion') and t.dias < 0 then 'rojo'
         when pc.estado in ('aceptado','en_fabricacion') and pc.para_fecha is not null and pc.fecha_compromiso > pc.para_fecha then 'amarillo'
         when pc.estado in ('aceptado','en_fabricacion') and t.dias <= 2 then 'amarillo'
         when pc.estado = 'listo' then 'verde'
       end as semaforo,
       case
         when pc.estado = 'enviado' and t.horas > 24 then
           'Sin respuesta de ' || t.quien || ' hace ' || _ia_fmt_horas(t.horas)
         when pc.estado = 'enviado' and t.horas > 4 then 'Sin respuesta hace ' || _ia_fmt_horas(t.horas)
         when pc.estado = 'rechazado' then 'Rechazado: ' || coalesce(nullif(pc.nota_taller, ''), 'sin motivo')
         when pc.estado in ('aceptado','en_fabricacion') and t.dias < 0 then
           'Atrasado: tenía que estar el ' || to_char(pc.fecha_compromiso, 'DD/MM/YYYY')
         when pc.estado in ('aceptado','en_fabricacion') and pc.para_fecha is not null and pc.fecha_compromiso > pc.para_fecha then
           case when pc.taller = 'aires' then 'Los técnicos colocan' else 'Utilbox lo tiene' end
           || ' el ' || to_char(pc.fecha_compromiso, 'DD/MM/YYYY') || ', la obra lo necesita el ' || to_char(pc.para_fecha, 'DD/MM/YYYY')
         when pc.estado in ('aceptado','en_fabricacion') and t.dias <= 2 then
           case when t.dias = 0 then 'Vence hoy' else 'Vence en ' || t.dias || ' día' || case when t.dias > 1 then 's' else '' end end
         when pc.estado = 'listo' then
           case when pc.taller = 'aires' then 'Colocado: revisalo en la obra' else 'Listo: coordinar retiro o entrega' end
       end as motivo
from pedidos_carpinteria pc
cross join lateral (
  select extract(epoch from (now() - pc.creado_en)) / 3600 as horas,
         case when pc.estado = 'enviado' then round((extract(epoch from (now() - pc.creado_en)) / 3600)::numeric, 1) end as horas_sin_respuesta,
         pc.fecha_compromiso - _ia_hoy() as dias,
         pc.fecha_compromiso - _ia_hoy() as dias_al_compromiso,
         case pc.taller when 'aluminio' then 'Utilbox (aberturas)' when 'madera' then 'Utilbox (muebles)'
                        when 'aires' then 'los técnicos de aire acondicionado' else 'el taller' end as quien
) t;

-- ══════════════ 1. ¿QUIÉN SOY? ══════════════
create or replace function ia_quien_soy() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare pf perfiles; r text;
begin
  select * into pf from perfiles where id = auth.uid();
  if pf.id is null then
    return jsonb_build_object('error', 'No hay un usuario de la app conectado.');
  end if;
  r := pf.rol::text;
  return jsonb_strip_nulls(jsonb_build_object(
    'nombre', pf.nombre, 'email', pf.email, 'rol', r,
    'rol_nombre', case r
      when 'admin' then 'Administrador' when 'lider' then 'Líder de operaciones'
      when 'supervisor' then case when pf.company then 'Supervisor Company' else 'Supervisor' end
      when 'ventas' then 'Ventas' when 'lider_ventas' then 'Líder de ventas' when 'arquitectura' then 'Arquitectura'
      when 'lectura' then 'Solo lectura' when 'carp_aluminio' then 'Supervisor Aberturas (Utilbox)'
      when 'carp_madera' then 'Supervisor Muebles (Utilbox)' when 'tecnico_aires' then 'Técnico de aire acondicionado'
      when 'pendiente' then 'Sin rol asignado' else r end,
    'empresa', pf.empresa,
    'company', case when pf.company then true end,
    'hoy', _ia_hoy(),
    'que_ve', case r
      when 'admin' then 'Todo, incluida la plata: valor de venta, costos, costeo, márgenes, presupuesto de obra y desvíos en USD.'
      when 'lider' then 'Todos los proyectos, partes, materiales, faltantes, consultas y pedidos a proveedores. Sin plata.'
      when 'supervisor' then 'Solo los proyectos que tiene asignados: partes, materiales, faltantes, consultas y pedidos de esos proyectos. Sin plata.'
      when 'ventas' then 'Los proyectos que cargó o vende (con su valor de venta) y sus contactos del CRM. Sin costos.'
      when 'lider_ventas' then 'Todo el CRM de ventas (todos los vendedores). No ve proyectos de operaciones.'
      when 'arquitectura' then 'Los proyectos en arquitectura y los que pasaron por sus manos. Sin plata.'
      when 'lectura' then 'Todos los proyectos, sin plata.'
      when 'carp_aluminio' then 'Solo las órdenes de aberturas que le mandaron. No ve el resto del proyecto ni precios.'
      when 'carp_madera' then 'Solo las órdenes de muebles que le mandaron. No ve el resto del proyecto ni precios.'
      when 'tecnico_aires' then 'Solo los pedidos de colocación de aires que le mandaron. No ve el resto del proyecto ni precios.'
      else 'Nada: un administrador tiene que asignarle un rol en la app.' end));
end $$;

-- ══════════════ 2. RESUMEN OPERATIVO ══════════════
create or replace function ia_resumen_operativo() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  hoy date := _ia_hoy();
  res jsonb;
begin
  with p as (select * from proyectos),
  atrasadas as (
    select p.*, _ia_avance_esperado(p.inicio, p.entrega) as esperado from p
    where p.etapa = 'ejecucion' and p.estado not in ('finalizado','presupuesto')
      and (p.entrega < hoy or coalesce(_ia_avance_esperado(p.inicio, p.entrega), 0) - p.avance > 25)),
  falt as (select f.*, p.nombre as proy from faltantes f join p on p.id = f.proyecto_id where f.resuelto_en is null),
  cons as (select c.*, p.nombre as proy, extract(epoch from (now() - c.creado_en)) / 3600 as horas
           from consultas c join p on p.id = c.proyecto_id where c.respuesta is null),
  ped as (select * from ia_semaforo_pedidos where estado in ('enviado','aceptado','en_fabricacion','listo','rechazado')),
  mats as (select m.proyecto_id from materiales_proyecto m join p on p.id = m.proyecto_id
           where m.cant_usada is not null and (m.cant_usada > m.cant_plan or (p.estado = 'finalizado' and m.cant_usada <> m.cant_plan))
           group by m.proyecto_id),
  ult as (select distinct on (v.proyecto_id) v.proyecto_id, v.tipo from nota_versiones v
          order by v.proyecto_id, v.version desc),
  cambios as (select p.* from p join ult on ult.proyecto_id = p.id where ult.tipo = 'cambio')
  select jsonb_build_object(
    'hoy', hoy,
    'proyectos_por_etapa', (select jsonb_build_object(
        'ventas', count(*) filter (where etapa = 'ventas'),
        'arquitectura', count(*) filter (where etapa = 'arquitectura'),
        'por_asignar', count(*) filter (where etapa = 'asignacion'),
        'en_curso', count(*) filter (where etapa = 'ejecucion' and estado = 'en-curso'),
        'pausados', count(*) filter (where etapa = 'ejecucion' and estado = 'pausado'),
        'finalizados', count(*) filter (where estado = 'finalizado'),
        'total', count(*)) from p),
    'personas_en_obra', (select coalesce(sum(personas), 0) from p where etapa = 'ejecucion' and estado = 'en-curso'),
    'obras_atrasadas', jsonb_build_object('cantidad', (select count(*) from atrasadas),
      'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_strip_nulls(jsonb_build_object('proyecto', a.nombre, 'cliente', a.cliente, 'supervisor', _ia_nombre(a.supervisor_id),
          'entrega', a.entrega, 'avance', a.avance, 'avance_esperado', a.esperado,
          'motivo', case when a.entrega < hoy then 'Entrega vencida hace ' || (hoy - a.entrega) || ' días'
                         else 'Avance ' || a.avance || '% y debería ir por ' || a.esperado || '%' end)) x
        from atrasadas a order by a.entrega nulls last limit 10) s)),
    'entregas_proximos_7_dias', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('proyecto', nombre, 'cliente', cliente, 'entrega', entrega, 'dias', entrega - hoy, 'avance', avance) x
        from p where etapa = 'ejecucion' and estado = 'en-curso' and entrega is not null and entrega - hoy between 0 and 7
        order by entrega limit 10) s),
    'faltantes_abiertos', jsonb_build_object('cantidad', (select count(*) from falt),
      'frenan_el_trabajo', (select count(*) from falt where frena),
      'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_strip_nulls(jsonb_build_object('proyecto', f.proy, 'material', f.material, 'cantidad', f.cantidad,
          'para', f.para_fecha, 'frena', f.frena, 'cargo', _ia_nombre(f.autor_id),
          'hace', _ia_fmt_horas((extract(epoch from (now() - f.creado_en)) / 3600)::numeric))) x
        from falt f order by f.frena desc, f.creado_en limit 10) s)),
    'consultas_sin_responder', jsonb_build_object('cantidad', (select count(*) from cons),
      'rojas_mas_de_24h', (select count(*) from cons where horas > 24),
      'amarillas_mas_de_4h', (select count(*) from cons where horas > 4 and horas <= 24),
      'para_mi_area', (select count(*) from cons where cons.para::text = mi_rol()::text
                         or (mi_rol()::text in ('admin','lider') and cons.para = 'lider'))),
    'pedidos_a_proveedores', jsonb_build_object(
      'abiertos', (select count(*) from ped),
      'rojos', (select count(*) from ped where semaforo = 'rojo'),
      'amarillos', (select count(*) from ped where semaforo = 'amarillo'),
      'listos_para_retirar', (select count(*) from ped where semaforo = 'verde'),
      'alertas', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('numero', numero, 'proveedor', taller, 'proyecto', proyecto_nombre, 'semaforo', semaforo, 'motivo', motivo) x
        from ped where semaforo in ('rojo','amarillo') order by semaforo desc, creado_en limit 10) s)),
    'proyectos_con_desvio_de_materiales', (select count(*) from mats),
    'cambios_de_nota_esperando_al_cliente', jsonb_build_object('cantidad', (select count(*) from cambios),
      'lista', (select coalesce(jsonb_agg(jsonb_build_object('proyecto', nombre, 'cliente', cliente)), '[]'::jsonb)
                from (select * from cambios limit 10) c)),
    'crm', case when exists (select 1 from oportunidades) then jsonb_build_object(
        'contactos_abiertos', (select count(*) from oportunidades where etapa in ('precalificado','calificado','presupuesto','acuerdo')),
        'seguimientos_vencidos', (select count(*) from tareas_crm where hecha_en is null and vence < hoy),
        'seguimientos_de_hoy', (select count(*) from tareas_crm where hecha_en is null and vence = hoy)) end
  ) into res;
  return jsonb_strip_nulls(res);
end $$;

-- ══════════════ 3. BUSCAR PROYECTOS ══════════════
create or replace function ia_buscar_proyectos(p_texto text default null, p_etapa text default null, p_empresa text default null,
                                               p_supervisor text default null, p_limite int default 25) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_etapa text; v_estado text;
  lim int := greatest(1, least(100, coalesce(p_limite, 25)));
  e text := lower(trim(coalesce(p_etapa, '')));
  res jsonb;
begin
  e := translate(e, 'áéíóú', 'aeiou');
  if e <> '' then
    case
      when e = 'ventas' then v_etapa := 'ventas';
      when e = 'arquitectura' then v_etapa := 'arquitectura';
      when e in ('asignacion','planificacion','por asignar','por_asignar') then v_etapa := 'asignacion';
      when e in ('ejecucion','en obra','obra') then v_etapa := 'ejecucion';
      when e in ('en-curso','en curso','en_curso') then v_etapa := 'ejecucion'; v_estado := 'en-curso';
      when e in ('pausado','pausados') then v_estado := 'pausado';
      when e in ('finalizado','finalizados','terminado','terminados') then v_estado := 'finalizado';
      else
        return jsonb_build_object('error', 'Etapa desconocida. Usar: ventas, arquitectura, asignacion (por asignar), ejecucion, en curso, pausado o finalizado.');
    end case;
  end if;
  with f as (
    select p.* from proyectos p
    where (coalesce(trim(p_texto), '') = '' or p.numero_proyecto ilike _ia_patron(p_texto)
           or p.nombre ilike _ia_patron(p_texto) or p.cliente ilike _ia_patron(p_texto))
      and (v_etapa is null or p.etapa::text = v_etapa)
      and (v_estado is null or p.estado::text = v_estado)
      and (coalesce(trim(p_empresa), '') = '' or p.empresa ilike _ia_patron(p_empresa))
      and (coalesce(trim(p_supervisor), '') = '' or exists (
             select 1 from perfiles s where s.id = p.supervisor_id and s.nombre ilike _ia_patron(p_supervisor)))
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'mostrando', least(lim, (select count(*) from f)),
    'proyectos', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object(
        'id', f.id, 'numero', f.numero_proyecto, 'nombre', f.nombre, 'cliente', f.cliente,
        'producto', coalesce(nullif(f.ficha->>'prod', ''), f.tipo), 'etapa', f.etapa, 'estado', f.estado,
        'avance', f.avance, 'empresa', f.empresa, 'supervisor', _ia_nombre(f.supervisor_id),
        'vendedor', coalesce(_ia_nombre(f.vendedor_id), f.vendedor), 'inicio', f.inicio, 'entrega', f.entrega,
        'valor_venta', case when _ia_ve_precio() then f.valor_venta end)) x
      from f order by f.actualizado_en desc limit lim) s)
  ) into res;
  return res;
end $$;

-- ══════════════ 4. VER UN PROYECTO ══════════════
create or replace function ia_ver_proyecto(p_proyecto text) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; p proyectos; hoy date := _ia_hoy();
begin
  r := _ia_resolver(p_proyecto);
  if r.pid is null then return r.respuesta; end if;
  select * into p from proyectos where id = r.pid;
  return jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'numero', p.numero_proyecto, 'nombre', p.nombre, 'cliente', p.cliente,
    'producto', coalesce(nullif(p.ficha->>'prod', ''), p.tipo), 'tamano', nullif(p.ficha->>'tam', ''),
    'unidades', p.ficha->'unidades', 'tipo_de_nota', nullif(p.ficha->>'sol', ''),
    'etapa', p.etapa, 'estado', p.estado, 'avance', p.avance,
    'avance_esperado', case when p.etapa = 'ejecucion' then _ia_avance_esperado(p.inicio, p.entrega) end,
    'empresa', p.empresa, 'vendedor', coalesce(_ia_nombre(p.vendedor_id), p.vendedor),
    'supervisor', _ia_nombre(p.supervisor_id), 'inicio', p.inicio, 'entrega', p.entrega,
    'dias_para_entrega', p.entrega - hoy, 'prioridad', p.prioridad, 'deposito', p.deposito,
    'posicion_en_planta', p.posicion, 'personas', p.personas, 'observaciones', nullif(p.observaciones, ''),
    'nota_de_arquitectura', nullif(p.nota_arquitectura, ''), 'aprobacion_orden_de_compra', p.aprob_oc,
    'valor_venta', case when _ia_ve_precio() then p.valor_venta end,
    'nota_de_pedido', (select jsonb_build_object('version', max(v.version), 'versiones', count(*),
        'cambio_esperando_al_cliente', coalesce((array_agg(v.tipo order by v.version desc))[1] = 'cambio', false))
      from nota_versiones v where v.proyecto_id = p.id having count(*) > 0),
    'planos', (select count(*) from planos where proyecto_id = p.id),
    'ultimo_parte', (select jsonb_strip_nulls(jsonb_build_object('fecha', _ia_ts(a.creado_en), 'avance', a.avance, 'estado', a.estado,
        'texto', a.texto, 'personas', a.personas, 'horas', a.horas, 'horas_extras', a.horas_extras,
        'fotos', coalesce(cardinality(a.fotos), 0), 'cargo', _ia_nombre(a.autor_id)))
      from actualizaciones a where a.proyecto_id = p.id order by a.creado_en desc limit 1),
    'faltantes_abiertos', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('material', f.material, 'cantidad', f.cantidad,
        'para', f.para_fecha, 'frena', f.frena, 'cargo', _ia_nombre(f.autor_id), 'desde', _ia_ts(f.creado_en))) order by f.creado_en), '[]'::jsonb)
      from faltantes f where f.proyecto_id = p.id and f.resuelto_en is null),
    'consultas_abiertas', (select coalesce(jsonb_agg(jsonb_build_object('para', c.para, 'texto', c.texto, 'es_error', c.es_error,
        'de', _ia_nombre(c.de_id), 'hace', _ia_fmt_horas((extract(epoch from (now() - c.creado_en)) / 3600)::numeric)) order by c.creado_en), '[]'::jsonb)
      from consultas c where c.proyecto_id = p.id and c.respuesta is null),
    'pedidos_a_proveedores', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('numero', s.numero, 'proveedor', s.taller,
        'estado', s.estado, 'para', s.para_fecha, 'compromiso', s.fecha_compromiso, 'semaforo', s.semaforo, 'motivo', s.motivo)) order by s.creado_en), '[]'::jsonb)
      from ia_semaforo_pedidos s where s.proyecto_id = p.id and s.estado <> 'cancelado'),
    'materiales', (select jsonb_build_object('items', count(*), 'con_uso_cargado', count(*) filter (where m.cant_usada is not null),
        'desviados', count(*) filter (where m.cant_usada is not null and (m.cant_usada > m.cant_plan or (p.estado = 'finalizado' and m.cant_usada <> m.cant_plan))),
        'sin_validar_stock', count(*) filter (where m.stock is null and not m.extra),
        'en_falta', count(*) filter (where m.stock = 'falta'))
      from materiales_proyecto m where m.proyecto_id = p.id having count(*) > 0)
  ));
end $$;

-- ══════════════ 5. PARTES DIARIOS ══════════════
create or replace function ia_partes_diarios(p_proyecto text default null, p_desde date default null, p_hasta date default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pid uuid; d date; h date; res jsonb;
begin
  if coalesce(trim(p_proyecto), '') <> '' then
    r := _ia_resolver(p_proyecto);
    if r.pid is null then return r.respuesta; end if;
    pid := r.pid;
  end if;
  h := coalesce(p_hasta, _ia_hoy());
  d := coalesce(p_desde, h - 7);
  with a as (
    select a.*, p.nombre as proy, p.cliente from actualizaciones a join proyectos p on p.id = a.proyecto_id
    where (pid is null or a.proyecto_id = pid)
      and (a.creado_en at time zone 'America/Argentina/Buenos_Aires')::date between d and h)
  select jsonb_build_object('desde', d, 'hasta', h, 'total', (select count(*) from a),
    'partes', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object('fecha', _ia_ts(a.creado_en), 'proyecto', a.proy, 'cliente', a.cliente,
        'avance', a.avance, 'estado', a.estado, 'texto', a.texto, 'personas', a.personas, 'horas', a.horas,
        'horas_extras', a.horas_extras, 'fotos', coalesce(cardinality(a.fotos), 0), 'cargo', _ia_nombre(a.autor_id))) x
      from a order by a.creado_en desc limit 200) s)) into res;
  return res;
end $$;

-- ══════════════ 6. DESVÍOS DE MATERIALES ══════════════
-- Mientras la obra sigue cuenta solo lo que se pasó de lo planificado; al finalizar compara todo (como la app).
create or replace function ia_desvios_materiales(p_proyecto text default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pid uuid; plata boolean := _ia_ve_plata(); res jsonb;
begin
  if coalesce(trim(p_proyecto), '') <> '' then
    r := _ia_resolver(p_proyecto);
    if r.pid is null then return r.respuesta; end if;
    pid := r.pid;
  end if;
  with it as (
    select m.*, p.nombre as proy, p.estado = 'finalizado' as cerrado, m.cant_usada - m.cant_plan as d
    from materiales_proyecto m join proyectos p on p.id = m.proyecto_id
    where (pid is null or m.proyecto_id = pid)),
  dv as (
    select it.*, case when plata then _ia_costo_unitario(it.clave) end as costo_u from it
    where it.cant_usada is not null and (it.d > 0 or (it.cerrado and it.d <> 0))),
  por as (
    select it.proyecto_id, it.proy, bool_or(it.cerrado) as cerrado, count(*) as items,
           count(*) filter (where it.cant_usada is not null) as cargados
    from it group by it.proyecto_id, it.proy)
  select jsonb_build_object(
    'nota', 'Mientras la obra sigue, el desvío marca solo lo que se pasó de lo planificado; al finalizar compara todo.',
    'proyectos', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object('proyecto', por.proy, 'finalizado', por.cerrado,
        'items', por.items, 'con_uso_cargado', por.cargados,
        'desvio_usd_total', case when plata then (select round(sum(dv.d * dv.costo_u), 2) from dv where dv.proyecto_id = por.proyecto_id) end,
        'items_sin_precio', case when plata then (select count(*) from dv where dv.proyecto_id = por.proyecto_id and dv.costo_u is null) end,
        'desvios', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'material', dv.clave || case when dv.det <> '' then ' · ' || dv.det else '' end, 'unidad', dv.unidad,
            'planificado', dv.cant_plan, 'usado', dv.cant_usada, 'desvio', dv.d,
            'desvio_pct', case when dv.cant_plan > 0 then round(dv.d / dv.cant_plan * 100) end,
            'no_previsto', case when dv.extra then true end,
            'desvio_usd', case when plata then round(dv.d * dv.costo_u, 2) end)) order by dv.d desc), '[]'::jsonb)
          from dv where dv.proyecto_id = por.proyecto_id))) x
      from por
      where pid is not null or exists (select 1 from dv where dv.proyecto_id = por.proyecto_id)
      order by por.proy limit 30) s)) into res;
  return res;
end $$;

-- ══════════════ 7. PEDIDOS A PROVEEDORES ══════════════
create or replace function ia_pedidos_proveedores(p_proveedor text default null, p_solo_alertas boolean default false) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare t text := lower(trim(coalesce(p_proveedor, ''))); res jsonb;
begin
  t := case when t in ('aire','aires','aire acondicionado') then 'aires'
            when t in ('aluminio','aberturas') then 'aluminio'
            when t in ('madera','muebles') then 'madera'
            when t = '' then null else t end;
  if t is not null and t not in ('aluminio','madera','aires') then
    return jsonb_build_object('error', 'Proveedor desconocido. Usar: aluminio, madera o aire.');
  end if;
  with s as (
    select * from ia_semaforo_pedidos
    where estado in ('enviado','aceptado','en_fabricacion','listo','rechazado')
      and (t is null or taller = t)
      and (not coalesce(p_solo_alertas, false) or semaforo in ('rojo','amarillo')))
  select jsonb_build_object(
    'nota', 'Pedidos abiertos (no incluye recibidos ni cancelados). Semáforo: más de 4 h sin respuesta amarillo, más de 24 h rojo, fecha de la carpintería posterior a la de la obra, fecha vencida o por vencer, listo para retirar.',
    'total', (select count(*) from s),
    'pedidos', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object('numero', s.numero,
        'proveedor', case s.taller when 'aluminio' then 'Aberturas (Utilbox)' when 'madera' then 'Muebles (Utilbox)' when 'aires' then 'Aire acondicionado' else s.taller end,
        'proyecto', s.proyecto_nombre, 'estado', s.estado, 'pedido_el', _ia_ts(s.creado_en), 'pidio', _ia_nombre(s.creado_por),
        'la_obra_lo_necesita', s.para_fecha, 'fecha_comprometida', s.fecha_compromiso, 'entregar_en', s.entregar_en,
        'items', jsonb_array_length(s.items), 'respuesta_del_proveedor', nullif(s.nota_taller, ''),
        'semaforo', s.semaforo, 'motivo', s.motivo)) x
      from s order by case s.semaforo when 'rojo' then 0 when 'amarillo' then 1 when 'verde' then 2 else 3 end, s.creado_en
      limit 100) q)) into res;
  return res;
end $$;

-- ══════════════ 8. FALTANTES, ERRORES Y CONSULTAS ══════════════
create or replace function ia_faltantes_y_consultas(p_proyecto text default null, p_solo_abiertos boolean default true) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pid uuid; abiertos boolean := coalesce(p_solo_abiertos, true); res jsonb;
begin
  if coalesce(trim(p_proyecto), '') <> '' then
    r := _ia_resolver(p_proyecto);
    if r.pid is null then return r.respuesta; end if;
    pid := r.pid;
  end if;
  with todo as (
    select 'faltante' as tipo, p.nombre as proyecto,
           f.material || coalesce(' · ' || nullif(f.cantidad, ''), '') || coalesce(' · para ' || f.para_fecha, '') as texto,
           f.frena, f.autor_id as cargo, 'Líder de operaciones' as le_toca, f.creado_en,
           f.resuelto_en as cerrado_en, null::text as respuesta
    from faltantes f join proyectos p on p.id = f.proyecto_id
    where (pid is null or f.proyecto_id = pid) and (not abiertos or f.resuelto_en is null)
    union all
    select case when c.es_error then 'error reportado' else 'consulta' end, p.nombre, c.texto,
           null, c.de_id,
           case c.para when 'ventas' then 'Ventas' when 'arquitectura' then 'Arquitectura' when 'lider' then 'Líder de operaciones' else c.para::text end,
           c.creado_en, c.respondida_en, c.respuesta
    from consultas c join proyectos p on p.id = c.proyecto_id
    where (pid is null or c.proyecto_id = pid) and (not abiertos or c.respuesta is null)
    union all
    -- incidencias: no tienen "cerrada"; con solo abiertos se muestran las de los últimos 30 días
    select 'incidencia', p.nombre, i.tipo || ': ' || i.descripcion, i.frena, i.autor_id,
           case i.origen when 'ventas' then 'Ventas' when 'arquitectura' then 'Arquitectura' when 'lider' then 'Líder de operaciones' end,
           i.creado_en, null, null
    from incidencias i join proyectos p on p.id = i.proyecto_id
    where (pid is null or i.proyecto_id = pid) and (not abiertos or i.creado_en > now() - interval '30 days'))
  select jsonb_build_object('total', (select count(*) from todo),
    'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object('tipo', t.tipo, 'proyecto', t.proyecto, 'texto', t.texto,
        'frena_el_trabajo', case when t.frena then true end, 'cargo', _ia_nombre(t.cargo), 'le_toca', t.le_toca,
        'desde', _ia_ts(t.creado_en),
        'dias_abierto', case when t.cerrado_en is null then (_ia_hoy() - (t.creado_en at time zone 'America/Argentina/Buenos_Aires')::date) end,
        'semaforo', case when t.tipo in ('consulta','error reportado') and t.cerrado_en is null then
            case when now() - t.creado_en > interval '24 hours' then 'rojo' when now() - t.creado_en > interval '4 hours' then 'amarillo' else 'verde' end end,
        'cerrado', _ia_ts(t.cerrado_en), 'respuesta', t.respuesta)) x
      from todo t order by t.frena is true desc, t.creado_en limit 100) s)) into res;
  return res;
end $$;

-- ══════════════ 9. EMBUDO DE VENTAS (CRM) ══════════════
create or replace function ia_embudo_ventas(p_etapa text default null, p_vendedor text default null, p_solo_seguimientos boolean default false) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  hoy date := _ia_hoy();
  e text := lower(replace(replace(translate(trim(coalesce(p_etapa, '')), 'áéíóú', 'aeiou'), '-', ''), ' ', ''));
  todo_crm boolean := ve_todo_crm();
  res jsonb;
begin
  if not (todo_crm or es_vendedor()) then
    return jsonb_build_object('mensaje', 'Tu rol no usa el CRM de ventas.');
  end if;
  e := case e when '' then null when 'acuerdomutuo' then 'acuerdo' when 'nocalificado' then 'no_calificado' else e end;
  if e is not null and e not in ('precalificado','calificado','presupuesto','acuerdo','ganado','perdido','no_calificado') then
    return jsonb_build_object('error', 'Etapa desconocida. Usar: Pre-calificado, Calificado, Presupuesto, Acuerdo mutuo, Ganado, Perdido o No calificado.');
  end if;
  with o as (
    select o.* from oportunidades o
    where (e is null or o.etapa = e)
      and (coalesce(trim(p_vendedor), '') = '' or exists (
             select 1 from perfiles v where v.id = o.vendedor_id and v.nombre ilike _ia_patron(p_vendedor)))),
  seg as (
    select t.*, o.cliente, o.etapa, o.vendedor_id from tareas_crm t join o on o.id = t.oportunidad_id
    where t.hecha_en is null and t.vence <= hoy)
  select jsonb_build_object(
    'hoy', hoy,
    'seguimientos_vencidos_o_de_hoy', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object('cliente', s.cliente, 'etapa', s.etapa, 'que', s.tipo, 'texto', s.texto,
        'vence', s.vence, 'vencido_hace_dias', case when s.vence < hoy then hoy - s.vence end,
        'vendedor', _ia_nombre(s.vendedor_id))) x
      from seg s order by s.vence limit 100) q),
    'por_etapa', case when not coalesce(p_solo_seguimientos, false) then (select coalesce(jsonb_object_agg(etapa, n), '{}'::jsonb) from (
      select etapa, jsonb_strip_nulls(jsonb_build_object('contactos', count(*), 'importe_usd', sum(precio_cliente))) n from o group by etapa) q) end,
    'contactos', case when not coalesce(p_solo_seguimientos, false) then (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_strip_nulls(jsonb_build_object('numero', o.numero, 'cliente', o.cliente, 'etapa', o.etapa, 'producto', o.producto,
        'unidades', o.unidades, 'empresa', o.empresa, 'vendedor', _ia_nombre(o.vendedor_id), 'telefono', o.telefono, 'origen', o.origen,
        'precio_cliente', o.precio_cliente, 'cierre_estimado', o.cierre_estimado,
        'dias_en_la_etapa', hoy - (o.etapa_en at time zone 'America/Argentina/Buenos_Aires')::date,
        'motivo', o.motivo, 'comision', case when todo_crm then o.comision end,
        'ultimo_presupuesto', (select jsonb_strip_nulls(jsonb_build_object('numero', c.numero, 'tipologia', c.tipologia_nombre,
            'estado', c.estado, 'precio_final_usd', c.precio_final, 'enviado', _ia_ts(c.enviada_en)))
          from cotizaciones c where c.oportunidad_id = o.id order by c.creado_en desc limit 1),
        'proximo_seguimiento', (select jsonb_build_object('vence', t.vence, 'que', t.tipo, 'texto', t.texto)
          from tareas_crm t where t.oportunidad_id = o.id and t.hecha_en is null order by t.vence limit 1))) x
      from o order by o.actualizado_en desc limit 50) q) end
  ) into res;
  return jsonb_strip_nulls(res);
end $$;

-- ══════════════ 10. COSTEO DE UN PROYECTO (solo administrador) ══════════════
create or replace function ia_costeo_proyecto(p_proyecto text) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; p proyectos; c costeos; pres presupuestos; real_total numeric; mat jsonb;
begin
  if not _ia_ve_plata() then
    raise exception 'Solo el administrador ve costos y márgenes' using errcode = '42501';
  end if;
  r := _ia_resolver(p_proyecto);
  if r.pid is null then return r.respuesta; end if;
  select * into p from proyectos where id = r.pid;
  select * into c from costeos where proyecto_id = p.id;
  select * into pres from presupuestos where proyecto_id = p.id;
  select sum(importe) into real_total from costos where proyecto_id = p.id;
  mat := ia_desvios_materiales(p.id::text)->'proyectos'->0;
  return jsonb_strip_nulls(jsonb_build_object(
    'proyecto', p.nombre, 'cliente', p.cliente, 'etapa', p.etapa, 'estado', p.estado, 'avance', p.avance,
    'valor_venta_usd', p.valor_venta,
    'costo_total_usd', round(c.total, 2),
    'costo_calculado_el', _ia_ts(c.actualizado_en),
    'nota_costo', case when c.total is null then 'Todavía no hay costeo guardado: se guarda solo cuando el administrador abre el proyecto en la app.'
                       else 'Es el costeo que guardó la app la última vez que el administrador abrió el proyecto (nota de pedido × maestro de insumos).' end,
    'margen_usd', case when p.valor_venta is not null and c.total is not null then round(p.valor_venta - c.total, 2) end,
    'margen_pct', case when p.valor_venta > 0 and c.total is not null then round((p.valor_venta - c.total) / p.valor_venta * 100, 1) end,
    'presupuesto_de_obra_usd', case when pres.proyecto_id is not null then jsonb_build_object(
        'materiales', pres.materiales, 'mano_de_obra', pres.mano_obra, 'terceros', pres.terceros, 'otros', pres.otros,
        'total', coalesce(pres.materiales, 0) + coalesce(pres.mano_obra, 0) + coalesce(pres.terceros, 0) + coalesce(pres.otros, 0)) end,
    'gasto_real_usd', (select jsonb_build_object(
        'materiales', coalesce(sum(importe) filter (where rubro = 'mat'), 0),
        'mano_de_obra', coalesce(sum(importe) filter (where rubro = 'mo'), 0),
        'terceros', coalesce(sum(importe) filter (where rubro = 'ter'), 0),
        'otros', coalesce(sum(importe) filter (where rubro = 'otr'), 0),
        'total', coalesce(sum(importe), 0)) from costos where proyecto_id = p.id),
    'gasto_real_vs_presupuesto_pct', case when coalesce(pres.materiales, 0) + coalesce(pres.mano_obra, 0) + coalesce(pres.terceros, 0) + coalesce(pres.otros, 0) > 0
        then round(coalesce(real_total, 0) / (coalesce(pres.materiales, 0) + coalesce(pres.mano_obra, 0) + coalesce(pres.terceros, 0) + coalesce(pres.otros, 0)) * 100, 1) end,
    'desvio_materiales_usd', mat->'desvio_usd_total',
    'materiales_desviados_sin_precio', mat->'items_sin_precio'
  ));
end $$;

-- ══════════════ PERMISOS ══════════════
-- Solo usuarios con sesión. Sacamos el permiso que Supabase da por defecto a anon y public.
do $$
declare f text;
begin
  foreach f in array array[
    '_ia_hoy()', '_ia_ts(timestamptz)', '_ia_fmt_horas(numeric)', '_ia_avance_esperado(date,date)',
    '_ia_ve_precio()', '_ia_ve_plata()', '_ia_nombre(uuid)', '_ia_patron(text)', '_ia_resolver(text)',
    '_ia_costo_unitario(text)',
    'ia_quien_soy()', 'ia_resumen_operativo()', 'ia_buscar_proyectos(text,text,text,text,int)',
    'ia_ver_proyecto(text)', 'ia_partes_diarios(text,date,date)', 'ia_desvios_materiales(text)',
    'ia_pedidos_proveedores(text,boolean)', 'ia_faltantes_y_consultas(text,boolean)',
    'ia_embudo_ventas(text,text,boolean)', 'ia_costeo_proyecto(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on ia_semaforo_pedidos from public, anon;
grant select on ia_semaforo_pedidos to authenticated;

-- Comprobación: debe devolver 10 funciones ia_*, todas con security_definer = false
select p.proname as funcion, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'ia\_%'
order by 1;
