-- 0058: un solo rol "Supervisor Aberturas y Muebles (Utilbox)".
-- Pedido de Cristian 9/12/2026: unificar el supervisor de aberturas con el de muebles.
-- - Las órdenes de trabajo siguen siendo de aberturas o de muebles (el líder las pide por separado),
--   pero las dos las ve, las acepta y las marca la misma persona.
-- - Internamente el rol queda como carp_aluminio (no se puede sacar un valor de un enum sin rehacer
--   la tabla). Los usuarios que tenían carp_madera pasan a carp_aluminio. Si alguno quedara con
--   carp_madera, igual funciona como el rol unificado.
-- - Stock: se mantienen dos listas (aberturas y muebles); el supervisor elige cuál sube.
-- Requiere 0009, 0017, 0019 y 0052. No usa tablas temporales.

-- ══════════════ 1. USUARIOS ══════════════
update perfiles set rol = 'carp_aluminio' where rol::text = 'carp_madera';

-- ══════════════ 2. QUÉ DESTINOS ATIENDE EL USUARIO ══════════════
-- true si el pedido o el stock del destino t es de este usuario
create or replace function es_mi_taller(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case (select rol::text from perfiles where id = auth.uid())
    when 'carp_aluminio' then t in ('aluminio','madera')
    when 'carp_madera'   then t in ('aluminio','madera')
    when 'tecnico_aires' then t = 'aires' end, false)
$$;
revoke all on function es_mi_taller(text) from anon;

-- ══════════════ 3. ÓRDENES DE TRABAJO ══════════════
drop policy if exists pc_ver on pedidos_carpinteria;
create policy pc_ver on pedidos_carpinteria for select using (ve_costos(proyecto_id) or es_mi_taller(taller));
drop policy if exists pc_editar on pedidos_carpinteria;
create policy pc_editar on pedidos_carpinteria for update using (
  (ve_costos(proyecto_id) and mi_rol() <> 'lectura') or es_mi_taller(taller));

create or replace function proteger_pedido_carp() returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- 0058: el Supervisor Aberturas y Muebles responde las órdenes de los dos destinos
  soy_taller boolean := es_mi_taller(old.taller);
  a text := old.estado; b text := new.estado;
begin
  new.actualizado_en := now();
  if new.proyecto_id <> old.proyecto_id or new.taller <> old.taller or new.numero <> old.numero
     or new.creado_por is distinct from old.creado_por or new.creado_en <> old.creado_en
     or new.proyecto_nombre <> old.proyecto_nombre then
    raise exception 'Esos datos del pedido no se cambian' using errcode = 'P0001';
  end if;
  -- el historial lo escribe solo la base
  new.historial := old.historial;

  if soy_taller then
    -- la carpintería responde: no toca lo que pidió la obra
    if new.items <> old.items or new.para_fecha is distinct from old.para_fecha
       or new.entregar_en is distinct from old.entregar_en or new.observaciones is distinct from old.observaciones then
      raise exception 'La carpintería no cambia el pedido: si algo no cierra, rechazalo con el motivo' using errcode = 'P0001';
    end if;
    if a <> b and not (
         (a = 'enviado' and b in ('aceptado','rechazado'))
      or (a = 'aceptado' and b in ('en_fabricacion','listo','rechazado'))
      or (a = 'en_fabricacion' and b = 'listo')) then
      raise exception 'Ese cambio de estado no corresponde' using errcode = 'P0001';
    end if;
    if b = 'aceptado' and new.fecha_compromiso is null then
      raise exception 'Para aceptar poné la fecha en que lo tenés listo' using errcode = 'P0001';
    end if;
    if b = 'rechazado' and coalesce(trim(new.nota_taller),'') = '' then
      raise exception 'Escribí el motivo del rechazo' using errcode = 'P0001';
    end if;
    if new.fecha_compromiso is distinct from old.fecha_compromiso and b not in ('aceptado','en_fabricacion') then
      raise exception 'La fecha se pone al aceptar y se puede correr mientras se fabrica' using errcode = 'P0001';
    end if;
  else
    -- la obra (supervisor, líder, admin)
    if new.fecha_compromiso is distinct from old.fecha_compromiso or new.nota_taller is distinct from old.nota_taller then
      raise exception 'La fecha comprometida y la respuesta las pone la carpintería' using errcode = 'P0001';
    end if;
    if (new.items <> old.items or new.para_fecha is distinct from old.para_fecha
        or new.entregar_en is distinct from old.entregar_en or new.observaciones is distinct from old.observaciones)
       and a not in ('enviado','rechazado') then
      raise exception 'La carpintería ya aceptó el pedido: para cambiarlo, cancelalo y mandá uno nuevo' using errcode = 'P0001';
    end if;
    if a <> b and not (
         (b = 'cancelado' and a in ('enviado','aceptado','en_fabricacion','listo','rechazado'))
      or (b = 'entregado' and a in ('aceptado','en_fabricacion','listo'))
      or (b = 'enviado' and a = 'rechazado')) then
      raise exception 'Ese cambio de estado no corresponde' using errcode = 'P0001';
    end if;
    if b = 'enviado' and a = 'rechazado' then new.fecha_compromiso := null; new.nota_taller := null; end if;
  end if;

  if a <> b then
    new.historial := new.historial || jsonb_build_object('estado', b, 'por', auth.uid(), 'en', now(),
      'nota', case when soy_taller and new.nota_taller is distinct from old.nota_taller then new.nota_taller end);
  elsif new.fecha_compromiso is distinct from old.fecha_compromiso then
    new.historial := new.historial || jsonb_build_object('fecha', new.fecha_compromiso, 'antes', old.fecha_compromiso,
      'por', auth.uid(), 'en', now(), 'nota', case when new.nota_taller is distinct from old.nota_taller then new.nota_taller end);
  end if;
  return new;
end $$;

-- Planos y nota de los proyectos donde tiene una orden (de aberturas o de muebles)
create or replace function taller_ve_proyecto(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from pedidos_carpinteria where proyecto_id = pid and es_mi_taller(taller) and estado <> 'cancelado')
$$;

-- ══════════════ 4. STOCK DE UTILBOX ══════════════
drop policy if exists st_ver on stock_taller;
create policy st_ver on stock_taller for select using (es_mi_taller(taller) or es_op() or mi_rol() = 'lectura');

-- Ahora dice qué stock reemplaza: 'aluminio' (aberturas) o 'madera' (muebles)
drop function if exists cargar_stock_taller(jsonb);
create or replace function cargar_stock_taller(filas jsonb, p_taller text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  -- 0058
  if p_taller is null or p_taller not in ('aluminio','madera') or not es_mi_taller(p_taller) then
    raise exception 'Solo el supervisor de aberturas y muebles carga el stock de Utilbox' using errcode = 'P0001';
  end if;
  if jsonb_typeof(filas) <> 'array' or jsonb_array_length(filas) = 0 then
    raise exception 'La planilla no tiene filas' using errcode = 'P0001';
  end if;
  delete from stock_taller where taller = p_taller;
  insert into stock_taller (taller, codigo, descripcion, cantidad, unidad)
  select p_taller, nullif(trim(f->>'codigo'),''), trim(f->>'descripcion'),
         coalesce(nullif(f->>'cantidad','')::numeric, 0), nullif(trim(f->>'unidad'),'')
  from jsonb_array_elements(filas) f
  where coalesce(trim(f->>'descripcion'),'') <> '';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function cargar_stock_taller(jsonb, text) from anon;

-- ══════════════ 5. ASISTENTE: NOMBRE DEL ROL ══════════════
create or replace function ia_quien_soy() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare pf perfiles; r text;
begin
  -- 0058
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
      when 'lectura' then 'Solo lectura' when 'carp_aluminio' then 'Supervisor Aberturas y Muebles (Utilbox)'
      when 'carp_madera' then 'Supervisor Aberturas y Muebles (Utilbox)' when 'tecnico_aires' then 'Técnico de aire acondicionado'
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
      when 'carp_aluminio' then 'Solo las órdenes de aberturas y de muebles que le mandaron. No ve el resto del proyecto ni precios.'
      when 'carp_madera' then 'Solo las órdenes de aberturas y de muebles que le mandaron. No ve el resto del proyecto ni precios.'
      when 'tecnico_aires' then 'Solo los pedidos de colocación de aires que le mandaron. No ve el resto del proyecto ni precios.'
      else 'Nada: un administrador tiene que asignarle un rol en la app.' end));
end $$;

-- Comprobación: debe devolver corrida_0058 = true y quedan_carp_madera = 0
select to_regprocedure('public.es_mi_taller(text)') is not null
   and to_regprocedure('public.cargar_stock_taller(jsonb,text)') is not null
   and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'pedidos_carpinteria'
               and policyname = 'pc_ver' and qual like '%es_mi_taller%') as corrida_0058,
       (select count(*) from perfiles where rol::text = 'carp_madera') as quedan_carp_madera;
