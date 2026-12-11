-- 0061: asignación automática al confirmar (pedido de Cristian 11/12/2026).
-- Cuando una orden de compra llega a "Por asignar" (la mandó ventas, la aprobó el administrador, pasó por
-- arquitectura o la cargó el líder), la base la asigna sola, sin que el líder toque nada:
--   · Supervisor: Company → el Supervisor Company; el resto → el otro supervisor. Si hay varios de ese tipo,
--     el que tuvo el último proyecto asignado. Si el proyecto ya tenía supervisor, ese.
--   · Fechas: inicio hoy; entrega la que puso el vendedor en la nota (si no hay, hoy + 5 días Company / 15 el resto).
--   · Posición en planta (solo a medida): la primera libre. Si están todas ocupadas, queda sin posición.
--   · Órdenes de trabajo de aberturas, muebles y aires: salen solas con lo que dice la nota
--     (la app guarda esa lista en proyectos.ordenes_auto cada vez que se guarda la nota).
--   · Pasa a ejecución y queda en el recorrido "Asignación automática a …".
-- No se asigna sola (queda en Por asignar, como hasta hoy) si: la nota tiene un cambio que el cliente todavía
-- no aprobó, tiene algo "a confirmar con el cliente", no hay supervisor de ese tipo, o algo falla.
-- Además: cada Company que pasa a ejecución recibe un N° de proyecto por defecto (el siguiente correlativo,
-- editable), y los Company que ya están en ejecución sin número reciben uno.
-- Se puede volver a correr sin problema.

-- ══════════════ 1. ÓRDENES QUE SUGIERE LA NOTA ══════════════
-- {"aluminio":[{desc,medida,cant,unidad}], "madera":[…], "aires":[…]} — la arma la app al guardar la nota
alter table proyectos add column if not exists ordenes_auto jsonb;

-- ══════════════ 2. QUÉ PUEDE CAMBIAR CADA ROL ══════════════
-- Igual que en la 0056, más: la asignación automática puede poner supervisor, fechas y posición.
create or replace function proteger_campos() returns trigger language plpgsql as $$
declare
  r rol_app := mi_rol();
  -- columnas que cada rol puede cambiar (actualizado_en lo pone la base)
  libres_sup text[] := array['avance','estado','posicion','numero_proyecto','actualizado_en'];
  libres_arq text[] := array['etapa','nota_arquitectura','plano_verificado_por','plano_verificado_en','actualizado_en'];
  -- 0056: el Supervisor Company con su nota en Ventas
  sup_nota boolean := r = 'supervisor' and old.etapa = 'ventas' and old.creado_por = auth.uid() and es_sup_company();
begin
  new.actualizado_en := now();
  if r in ('admin','lider') then return new; end if;
  -- 0061: la asignación automática (función _asignar_auto) pone supervisor, fechas y posición
  if current_setting('app.asignando', true) = '1' then return new; end if;
  if new.supervisor_id is distinct from old.supervisor_id or new.inicio is distinct from old.inicio
     or new.stock_verificado_por is distinct from old.stock_verificado_por then
    raise exception 'Solo el líder de operaciones asigna supervisor, fechas y stock' using errcode = 'P0001';
  end if;
  if sup_nota then
    if new.valor_venta is distinct from old.valor_venta or new.vendedor_id is distinct from old.vendedor_id then
      raise exception 'El valor de venta y el vendedor los carga el administrador' using errcode = 'P0001';
    end if;
  elsif r = 'supervisor' then
    if (to_jsonb(new) - libres_sup) is distinct from (to_jsonb(old) - libres_sup) then
      raise exception 'El supervisor solo actualiza avance y estado' using errcode = 'P0001';
    end if;
    if new.numero_proyecto is distinct from old.numero_proyecto
       and not coalesce((select company from perfiles where id = auth.uid()), false) then
      raise exception 'Solo el Supervisor Company carga el número de proyecto' using errcode = 'P0001';
    end if;
  elsif r = 'ventas' then
    if new.numero_proyecto is distinct from old.numero_proyecto then
      raise exception 'El número de proyecto lo carga el Supervisor Company' using errcode = 'P0001';
    end if;
  end if;
  if r = 'ventas' or sup_nota then
    if new.etapa not in ('ventas','arquitectura','asignacion') or new.avance <> old.avance or new.estado <> old.estado then
      raise exception 'Ventas solo edita el pedido y lo envía a arquitectura o al líder' using errcode = 'P0001';
    end if;
    if new.etapa in ('arquitectura','asignacion') and old.etapa = 'ventas' and not (
         (nullif(new.ficha->>'largo','')::numeric) > 0 and (nullif(new.ficha->>'ancho','')::numeric) > 0
         and (nullif(new.ficha->>'alto','')::numeric) > 0
         and coalesce(new.ficha->>'puerta','') <> '' and coalesce(new.ficha->>'elec','') <> ''
         and coalesce(new.ficha->>'sani','') <> '' and coalesce((new.ficha->>'confirmada')::boolean, false)) then
      raise exception 'Falta completar la ficha técnica' using errcode = 'P0001';
    end if;
  elsif r = 'arquitectura' then
    if (to_jsonb(new) - libres_arq) is distinct from (to_jsonb(old) - libres_arq) then
      raise exception 'Arquitectura solo carga plano y nota' using errcode = 'P0001';
    end if;
    if new.etapa not in ('ventas','arquitectura','asignacion') then
      raise exception 'Arquitectura solo envía el proyecto al líder o lo devuelve a ventas' using errcode = 'P0001';
    end if;
    if new.etapa = 'asignacion' and new.plano_verificado_por is null then
      raise exception 'Hay que verificar el plano contra la ficha' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;


-- La posición en planta: igual que en la 0021, más la asignación automática
create or replace function proteger_posicion() returns trigger language plpgsql as $$
begin
  if current_setting('app.asignando', true) = '1' then return new; end if;  -- 0061
  if new.posicion is distinct from old.posicion and not es_op()
     and not (new.posicion is null and new.estado = 'pausado') then
    raise exception 'Solo el líder de operaciones asigna la posición en planta' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ══════════════ 3. N° DE PROYECTO DE LOS COMPANY ══════════════
-- El siguiente correlativo: el número más alto que ya se cargó (los dígitos del final) + 1
create or replace function _siguiente_numero_company() returns text
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(610061);
  return (coalesce((select max((substring(numero_proyecto from '(\d{1,12})\s*$'))::bigint)
                    from proyectos where numero_proyecto ~ '\d\s*$'), 0) + 1)::text;
end $$;
revoke all on function _siguiente_numero_company() from public, anon, authenticated;

create or replace function _es_company(f jsonb) returns boolean language sql immutable as $$
  select coalesce(f->>'prod', '') ~ 'Company$'
$$;

-- Al pasar a ejecución (sola o a mano), un Company sin número recibe el siguiente. Después se puede cambiar.
-- Empieza con "zz" para correr después de los controles de permisos.
create or replace function numerar_company() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'ejecucion' and (tg_op = 'INSERT' or old.etapa is distinct from 'ejecucion')
     and coalesce(trim(new.numero_proyecto), '') = '' and _es_company(new.ficha) then
    new.numero_proyecto := _siguiente_numero_company();
  end if;
  return new;
end $$;
revoke all on function numerar_company() from public, anon, authenticated;
drop trigger if exists zz_numerar_company on proyectos;
create trigger zz_numerar_company before insert or update of etapa on proyectos
  for each row execute function numerar_company();

-- ══════════════ 4. ASIGNACIÓN AUTOMÁTICA ══════════════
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
  -- posición en planta: solo los proyectos a medida, la primera libre
  if not comp and to_regclass('public.posiciones_planta') is not null then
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
    posicion = case when comp then posicion else v_pos end,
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

-- Dispara la asignación cuando el proyecto llega a "Por asignar". Si algo falla, no frena a quien lo mandó:
-- el proyecto queda en Por asignar y lo asigna el líder.
create or replace function asignar_al_llegar() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'asignacion' and (tg_op = 'INSERT' or old.etapa is distinct from 'asignacion') then
    begin
      perform _asignar_auto(new.id);
    exception when others then
      raise warning 'Asignación automática de % no se hizo: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke all on function asignar_al_llegar() from public, anon, authenticated;
drop trigger if exists zz_asignar_al_llegar on proyectos;
create trigger zz_asignar_al_llegar after insert or update of etapa on proyectos
  for each row execute function asignar_al_llegar();

-- Si la asignación ya anotó el paso a "Por asignar", no se anota dos veces (la aprobación del administrador
-- y la app lo anotan después): se guarda solo el detalle en el que ya está.
create or replace function recorrido_sin_repetir() returns trigger language plpgsql security definer set search_path = public as $$
declare a recorrido; e recorrido;
begin
  if new.a_etapa <> 'asignacion' then return new; end if;
  select * into e from recorrido where proyecto_id = new.proyecto_id order by id desc limit 1;
  if e.id is null or e.a_etapa <> 'ejecucion' or coalesce(e.detalle, '') not like 'Asignación automática%'
     or e.creado_en < now() - interval '10 minutes' then
    return new;
  end if;
  select * into a from recorrido where proyecto_id = new.proyecto_id and id < e.id order by id desc limit 1;
  if a.id is null or a.a_etapa <> 'asignacion' then return new; end if;
  if new.detalle is not null and a.detalle is null then update recorrido set detalle = new.detalle where id = a.id; end if;
  return null;
end $$;
revoke all on function recorrido_sin_repetir() from public, anon, authenticated;
drop trigger if exists recorrido_sin_repetir on recorrido;
create trigger recorrido_sin_repetir before insert on recorrido for each row execute function recorrido_sin_repetir();

-- ══════════════ 5. LOS COMPANY QUE YA ESTÁN EN EJECUCIÓN SIN NÚMERO ══════════════
do $$
declare x record;
begin
  perform set_config('app.asignando', '1', true);
  for x in select id from proyectos
           where etapa = 'ejecucion' and coalesce(trim(numero_proyecto), '') = '' and _es_company(ficha)
           order by inicio nulls last, creado_en loop
    update proyectos set numero_proyecto = _siguiente_numero_company() where id = x.id;
  end loop;
  perform set_config('app.asignando', '', true);
end $$;

-- Comprobación: debe dar true
select to_regprocedure('public._asignar_auto(uuid)') is not null
   and exists (select 1 from information_schema.columns where table_schema='public' and table_name='proyectos' and column_name='ordenes_auto')
   and exists (select 1 from pg_trigger where tgname = 'zz_asignar_al_llegar') as migracion_0061_ok;
