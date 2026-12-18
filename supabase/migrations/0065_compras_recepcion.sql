-- 0065: Compras, etapa 2 — recepción contra la OC y archivos para Flexxus.
-- Pedido de Cristian 17/12/2026: "que la gente de planta solo use la app".
--   1. Llega el proveedor: el pañol abre la OC en la app, toca Recibir, pone cuánto llegó de cada insumo,
--      el N° de remito y le saca una foto. Puede recibir en partes (la OC queda "Recibida en parte").
--   2. Si llega algo sin OC (pasa hoy), el pañol lo registra igual ("Recibí algo sin OC") y Administración
--      lo regulariza emitiendo la OC con el total de la factura.
--   3. Administración baja desde la app la OC (.xls, hoja DETALLES, igual al modelo "OrdenCompra (43).xls" que
--      pasó Cristian el 18/12) y el remito en el formato que importa Flexxus
--      (el mismo que arma hoy la planilla "Asistente de compras"), con el código de Flexxus de cada insumo.
-- No mueve stock ni costos de la app (etapa 4). Requiere la 0064. Se puede correr más de una vez.

-- ══════════════ ESTADOS NUEVOS DEL PEDIDO ══════════════
alter table compras_pedidos drop constraint if exists compras_pedidos_estado_check;
alter table compras_pedidos add constraint compras_pedidos_estado_check
  check (estado in ('pedido','aprobado','parcial','recibido','rechazado','anulado'));
alter table compras_pedidos add column if not exists sin_oc boolean not null default false;  -- llegó sin OC
alter table compras_pedidos add column if not exists proveedor text;                         -- proveedor de lo recibido sin OC

-- Código de Flexxus y precio unitario de cada renglón (los completa Administración para el archivo de Flexxus)
alter table compras_items add column if not exists codigo_flexxus text;
alter table compras_items add column if not exists precio_unit numeric(16,4);
alter table compras_items add column if not exists bonif_pct numeric(6,2);                  -- % de bonificación del proveedor

-- ══════════════ RECEPCIONES ══════════════
create table if not exists compras_recepciones (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references compras_pedidos on delete cascade,
  remito text,                                                 -- N° de remito del proveedor
  archivo text,                                                -- foto del remito (depósito 'compras')
  nota text,
  recibido_por uuid not null references perfiles default auth.uid(),
  recibido_en timestamptz not null default now(),
  exportado_en timestamptz,                                    -- cuándo Administración bajó el remito para Flexxus
  exportado_por uuid references perfiles
);
create index if not exists compras_recep_pedido on compras_recepciones (pedido_id);

create table if not exists compras_recepcion_items (
  id uuid primary key default gen_random_uuid(),
  recepcion_id uuid not null references compras_recepciones on delete cascade,
  item_id uuid not null references compras_items on delete cascade,
  cantidad numeric(14,3) not null check (cantidad > 0)
);
create index if not exists compras_recep_items_rec on compras_recepcion_items (recepcion_id);

alter table compras_recepciones enable row level security;
alter table compras_recepcion_items enable row level security;
drop policy if exists crc_ver on compras_recepciones;
create policy crc_ver on compras_recepciones for select using (pide_compras() or mi_rol()::text = 'lectura');
drop policy if exists cri_ver on compras_recepcion_items;
create policy cri_ver on compras_recepcion_items for select using (pide_compras() or mi_rol()::text = 'lectura');
-- (se escriben solo con las funciones de abajo)

-- Los insumos para elegir ahora traen el código de Flexxus (no es un costo)
drop function if exists compras_insumos();
create function compras_insumos() returns table (codigo text, nombre text, rubro text, unidad text,
  unidad_compra text, compra_factor numeric, codigo_externo text)
language sql stable security definer set search_path = public as $$
  select i.codigo, i.nombre, i.rubro, i.unidad, i.unidad_compra, i.compra_factor, i.codigo_externo from cot_insumos i
  where pide_compras() and i.activo order by i.nombre
$$;

-- ══════════════ RECIBIR CONTRA LA OC ══════════════
-- p_items: [{"item": uuid, "cantidad": n}] (solo lo que llegó). Se puede recibir más de lo pedido (queda a la vista).
create or replace function compras_recibir(p_pedido uuid, p_remito text, p_archivo text, p_nota text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  ped compras_pedidos;
  rid uuid;
  x jsonb;
  falta boolean;
begin
  if not pide_compras() then raise exception 'No tenés permiso para recibir compras'; end if;
  select * into ped from compras_pedidos where id = p_pedido for update;
  if not found then raise exception 'No se encontró la OC'; end if;
  if ped.estado not in ('aprobado','parcial') then raise exception 'Solo se recibe una OC aprobada que no esté completa'; end if;
  if coalesce(trim(p_remito), '') = '' and coalesce(p_archivo, '') = '' then
    raise exception 'Poné el N° de remito o sacale una foto';
  end if;
  if jsonb_typeof(p_items) <> 'array' or not exists (select 1 from jsonb_array_elements(p_items) e where (e->>'cantidad')::numeric > 0) then
    raise exception 'Poné cuánto llegó de al menos un insumo';
  end if;
  insert into compras_recepciones (pedido_id, remito, archivo, nota)
  values (p_pedido, nullif(trim(p_remito), ''), nullif(p_archivo, ''), nullif(trim(p_nota), '')) returning id into rid;
  for x in select * from jsonb_array_elements(p_items) loop
    if coalesce((x->>'cantidad')::numeric, 0) > 0 then
      if not exists (select 1 from compras_items where id = (x->>'item')::uuid and pedido_id = p_pedido) then
        raise exception 'Hay un insumo que no es de esta OC';
      end if;
      insert into compras_recepcion_items (recepcion_id, item_id, cantidad) values (rid, (x->>'item')::uuid, (x->>'cantidad')::numeric);
    end if;
  end loop;
  select exists (
    select 1 from compras_items i
    where i.pedido_id = p_pedido
      and i.cantidad > coalesce((select sum(ri.cantidad) from compras_recepcion_items ri where ri.item_id = i.id), 0)
  ) into falta;
  update compras_pedidos set estado = case when falta then 'parcial' else 'recibido' end where id = p_pedido;
  return rid;
end $$;

-- Cerrar una OC recibida en parte cuando el resto no va a llegar
create or replace function compras_cerrar_recepcion(p_pedido uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not aprueba_compras() then raise exception 'Solo Administración o el administrador cierran una OC'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Falta el motivo'; end if;
  update compras_pedidos set estado = 'recibido',
    motivo = concat_ws(' · ', motivo, 'Cerrada sin recibir todo: ' || trim(p_motivo))
  where id = p_pedido and estado = 'parcial';
  if not found then raise exception 'La OC no está recibida en parte'; end if;
end $$;

-- ══════════════ RECIBIR ALGO QUE LLEGÓ SIN OC ══════════════
-- p_items: [{"insumo_codigo": text|null, "descripcion": text, "cantidad": n, "unidad": text}]
create or replace function compras_recibir_sin_oc(p_proveedor text, p_remito text, p_archivo text, p_nota text,
  p_proyecto uuid, p_proyecto_nombre text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
  rid uuid;
  x jsonb;
  iid uuid;
  n int := 0;
begin
  if not pide_compras() then raise exception 'No tenés permiso para recibir compras'; end if;
  if coalesce(trim(p_proveedor), '') = '' then raise exception 'Falta el proveedor'; end if;
  if coalesce(trim(p_remito), '') = '' and coalesce(p_archivo, '') = '' then
    raise exception 'Poné el N° de remito o sacale una foto';
  end if;
  insert into compras_pedidos (creado_por, proyecto_id, proyecto_nombre, nota, estado, sin_oc, proveedor)
  values (auth.uid(), p_proyecto, nullif(trim(p_proyecto_nombre), ''), nullif(trim(p_nota), ''), 'recibido', true, trim(p_proveedor))
  returning id into pid;
  insert into compras_recepciones (pedido_id, remito, archivo, nota)
  values (pid, nullif(trim(p_remito), ''), nullif(p_archivo, ''), nullif(trim(p_nota), '')) returning id into rid;
  for x in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if coalesce((x->>'cantidad')::numeric, 0) > 0 and coalesce(trim(x->>'descripcion'), '') <> '' then
      insert into compras_items (pedido_id, insumo_codigo, descripcion, cantidad, unidad, orden,
        codigo_flexxus)
      values (pid, nullif(x->>'insumo_codigo', ''), trim(x->>'descripcion'), (x->>'cantidad')::numeric,
        nullif(trim(x->>'unidad'), ''), n,
        (select codigo_externo from cot_insumos where codigo = nullif(x->>'insumo_codigo', '')))
      returning id into iid;
      insert into compras_recepcion_items (recepcion_id, item_id, cantidad) values (rid, iid, (x->>'cantidad')::numeric);
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'Agregá al menos un insumo con cantidad'; end if;
  return pid;
end $$;

-- Administración regulariza lo recibido sin OC: carga el total (factura o presupuesto) y se numera la OC
create or replace function compras_regularizar(p_pedido uuid, p_total numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  ped compras_pedidos;
  prid uuid;
  n bigint;
begin
  if not aprueba_compras() then raise exception 'Solo Administración o el administrador emiten la OC'; end if;
  select * into ped from compras_pedidos where id = p_pedido for update;
  if not found or not ped.sin_oc then raise exception 'No es una compra recibida sin OC'; end if;
  if ped.oc_numero is not null then raise exception 'Ya tiene la OC N° %', ped.oc_numero; end if;
  if p_total is null or p_total < 0 then raise exception 'Falta el total'; end if;
  insert into compras_presupuestos (pedido_id, proveedor, total_ars, nota)
  values (p_pedido, ped.proveedor, p_total, 'Regularizada: llegó sin OC') returning id into prid;
  n := nextval('compras_oc_numero');
  update compras_pedidos set presupuesto_elegido = prid, aprobado_por = auth.uid(), aprobado_en = now(), oc_numero = n,
    motivo = 'Llegó sin OC; regularizada por Administración'
  where id = p_pedido;
  return n;
end $$;

-- ══════════════ DATOS PARA FLEXXUS ══════════════
-- Administración completa el código de Flexxus y el precio unitario de cada renglón.
-- Si el insumo del maestro todavía no tiene código de Flexxus, le queda guardado para las próximas compras.
drop function if exists compras_item_flexxus(uuid, text, numeric);
create or replace function compras_item_flexxus(p_item uuid, p_codigo text, p_precio numeric, p_bonif numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  it compras_items;
begin
  if not aprueba_compras() then raise exception 'Solo Administración o el administrador'; end if;
  if p_bonif is not null and (p_bonif < 0 or p_bonif > 100) then raise exception 'La bonificación va de 0 a 100 %%'; end if;
  update compras_items set codigo_flexxus = nullif(trim(p_codigo), ''), precio_unit = p_precio, bonif_pct = p_bonif
  where id = p_item returning * into it;
  if not found then raise exception 'No se encontró el renglón'; end if;
  if it.insumo_codigo is not null and nullif(trim(p_codigo), '') is not null then
    update cot_insumos set codigo_externo = trim(p_codigo)
    where codigo = it.insumo_codigo and codigo_externo is null
      and not exists (select 1 from cot_insumos o where o.codigo_externo = trim(p_codigo));
  end if;
end $$;

create or replace function compras_marcar_exportado(p_recepciones uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not aprueba_compras() then raise exception 'Solo Administración o el administrador'; end if;
  update compras_recepciones set exportado_en = now(), exportado_por = auth.uid()
  where id = any(p_recepciones) and exportado_en is null;
end $$;

revoke all on function compras_recibir(uuid, text, text, text, jsonb) from public, anon;
revoke all on function compras_cerrar_recepcion(uuid, text) from public, anon;
revoke all on function compras_recibir_sin_oc(text, text, text, text, uuid, text, jsonb) from public, anon;
revoke all on function compras_regularizar(uuid, numeric) from public, anon;
revoke all on function compras_item_flexxus(uuid, text, numeric, numeric) from public, anon;
revoke all on function compras_marcar_exportado(uuid[]) from public, anon;
grant execute on function compras_recibir(uuid, text, text, text, jsonb) to authenticated;
grant execute on function compras_cerrar_recepcion(uuid, text) to authenticated;
grant execute on function compras_recibir_sin_oc(text, text, text, text, uuid, text, jsonb) to authenticated;
grant execute on function compras_regularizar(uuid, numeric) to authenticated;
grant execute on function compras_item_flexxus(uuid, text, numeric, numeric) to authenticated;
grant execute on function compras_marcar_exportado(uuid[]) to authenticated;

-- ══════════════ AVISO EN VIVO ══════════════
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['compras_recepciones','compras_recepcion_items'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
        execute format('alter publication supabase_realtime add table %I', t);
      end if;
    end loop;
  end if;
end $$;
