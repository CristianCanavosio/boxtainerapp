-- 0064: Compras, etapa 1 — pedido de compra, presupuestos y orden de compra (OC) en la app.
-- Pedido de Cristian 11/12 y 17/12/2026. Reemplaza el circuito por WhatsApp:
--   1. El pañol pide los insumos en la app (del maestro o a mano), para un proyecto o para stock general.
--   2. Quien va a los proveedores (hoy el mismo pañol / la persona de planta) carga cada presupuesto:
--      proveedor, total en pesos y foto o PDF.
--   3. Administración (rol nuevo "administracion") o el administrador elige un presupuesto y aprueba.
--      Si el total supera el monto del parámetro compras_monto_3_presupuestos ($50.000), se piden
--      3 presupuestos; con menos se puede aprobar escribiendo el motivo. Al aprobar se numera la OC.
-- Roles nuevos: panol (Encargado de pañol) y administracion (Administración: aprueba compras).
-- Esta etapa no mueve stock ni cambia costos: eso viene en las etapas 2 a 4.
-- Se puede correr más de una vez.

-- ══════════════ ROLES NUEVOS ══════════════
-- (en esta migración el rol se compara como texto: un valor nuevo de un enum no se puede usar
--  en la misma transacción en que se crea)
alter type rol_app add value if not exists 'panol';
alter type rol_app add value if not exists 'administracion';

create or replace function pide_compras() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select rol::text from perfiles where id = auth.uid()) in ('admin','administracion','lider','panol'), false)
$$;
create or replace function aprueba_compras() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select rol::text from perfiles where id = auth.uid()) in ('admin','administracion'), false)
$$;

-- Monto (en pesos) desde el que se piden 3 presupuestos (Cristian 17/12: más de $50.000)
insert into cot_parametros (clave, valor, descripcion)
values ('compras_monto_3_presupuestos', 50000, 'Compras: desde este total en pesos se piden 3 presupuestos')
on conflict (clave) do nothing;

-- ══════════════ UNIDAD DE COMPRA (Cristian 17/12) ══════════════
-- El costo se calcula en una unidad (lana de vidrio Isover: m²) pero al proveedor se le pide en otra (rollo).
-- unidad_compra = cómo se pide; compra_factor = cuántas unidades de costo trae una de compra (1 rollo = 18 m²).
-- Lo carga el administrador en Materiales y costos → Insumos. Vacío = se pide en la misma unidad del costo.
alter table cot_insumos add column if not exists unidad_compra text;
alter table cot_insumos add column if not exists compra_factor numeric(14,4);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cot_insumos_compra_factor_pos') then
    alter table cot_insumos add constraint cot_insumos_compra_factor_pos check (compra_factor is null or compra_factor > 0);
  end if;
end $$;

-- ══════════════ PEDIDOS DE COMPRA ══════════════
create sequence if not exists compras_oc_numero;

create table if not exists compras_pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  creado_por uuid not null references perfiles default auth.uid(),
  creado_en timestamptz not null default now(),
  proyecto_id uuid references proyectos on delete set null,   -- vacío = stock general
  proyecto_nombre text,                                        -- copia del nombre (el pañol no ve proyectos)
  necesita_para date,
  nota text,
  estado text not null default 'pedido' check (estado in ('pedido','aprobado','rechazado','anulado')),
  presupuesto_elegido uuid,
  aprobado_por uuid references perfiles,
  aprobado_en timestamptz,
  motivo text,                                                 -- por qué se rechazó o anuló
  oc_numero bigint unique
);

create table if not exists compras_items (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references compras_pedidos on delete cascade,
  insumo_codigo text references cot_insumos on update cascade on delete set null,
  descripcion text not null check (length(trim(descripcion)) > 0),
  cantidad numeric(14,3) not null check (cantidad > 0),
  unidad text,                                                 -- unidad en que se pide (rollo, chapa, u…)
  factor numeric(14,4),                                        -- unidades de costo por cada una pedida (1 rollo = 18 m²)
  unidad_costo text,                                           -- unidad del costo en el maestro (m²)
  orden int not null default 0
);
alter table compras_items add column if not exists factor numeric(14,4);
alter table compras_items add column if not exists unidad_costo text;
create index if not exists compras_items_pedido on compras_items (pedido_id);

create table if not exists compras_presupuestos (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references compras_pedidos on delete cascade,
  proveedor text not null check (length(trim(proveedor)) > 0),
  total_ars numeric(16,2) not null check (total_ars >= 0),
  entrega text,                                                -- plazo o fecha de entrega que dio el proveedor
  nota text,
  archivo text,                                                -- ruta en el depósito 'compras'
  cargado_por uuid not null references perfiles default auth.uid(),
  creado_en timestamptz not null default now()
);
create index if not exists compras_presup_pedido on compras_presupuestos (pedido_id);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'compras_pedidos_elegido_fk') then
    alter table compras_pedidos add constraint compras_pedidos_elegido_fk
      foreign key (presupuesto_elegido) references compras_presupuestos on delete set null;
  end if;
end $$;

-- ══════════════ PERMISOS ══════════════
alter table compras_pedidos enable row level security;
alter table compras_items enable row level security;
alter table compras_presupuestos enable row level security;

-- Ver: todos los que piden o aprueban compras (y solo lectura)
drop policy if exists cp_ver on compras_pedidos;
create policy cp_ver on compras_pedidos for select using (pide_compras() or mi_rol()::text = 'lectura');
drop policy if exists cp_crear on compras_pedidos;
create policy cp_crear on compras_pedidos for insert
  with check (pide_compras() and creado_por = auth.uid() and estado = 'pedido' and oc_numero is null and aprobado_por is null);
-- Editar a mano solo mientras está pedido (nota, fecha); aprobar/rechazar va por funciones
drop policy if exists cp_editar on compras_pedidos;
create policy cp_editar on compras_pedidos for update
  using (estado = 'pedido' and (creado_por = auth.uid() or aprueba_compras()))
  with check (estado in ('pedido','anulado') and oc_numero is null and aprobado_por is null);

drop policy if exists ci_ver on compras_items;
create policy ci_ver on compras_items for select using (pide_compras() or mi_rol()::text = 'lectura');
drop policy if exists ci_escribir on compras_items;
create policy ci_escribir on compras_items for all
  using (exists (select 1 from compras_pedidos p where p.id = pedido_id and p.estado = 'pedido'
                 and (p.creado_por = auth.uid() or aprueba_compras())))
  with check (exists (select 1 from compras_pedidos p where p.id = pedido_id and p.estado = 'pedido'
                 and (p.creado_por = auth.uid() or aprueba_compras())));

drop policy if exists cpr_ver on compras_presupuestos;
create policy cpr_ver on compras_presupuestos for select using (pide_compras() or mi_rol()::text = 'lectura');
drop policy if exists cpr_crear on compras_presupuestos;
create policy cpr_crear on compras_presupuestos for insert
  with check (pide_compras() and cargado_por = auth.uid()
              and exists (select 1 from compras_pedidos p where p.id = pedido_id and p.estado = 'pedido'));
drop policy if exists cpr_borrar on compras_presupuestos;
create policy cpr_borrar on compras_presupuestos for delete
  using ((cargado_por = auth.uid() or aprueba_compras())
         and exists (select 1 from compras_pedidos p where p.id = pedido_id and p.estado = 'pedido'));

-- ══════════════ INSUMOS Y PROYECTOS PARA ELEGIR (sin costos) ══════════════
-- El pañol no lee cot_insumos (tiene costos) ni proyectos: estas funciones le dan solo lo necesario.
drop function if exists compras_insumos();
create function compras_insumos() returns table (codigo text, nombre text, rubro text, unidad text,
  unidad_compra text, compra_factor numeric)
language sql stable security definer set search_path = public as $$
  select i.codigo, i.nombre, i.rubro, i.unidad, i.unidad_compra, i.compra_factor from cot_insumos i
  where pide_compras() and i.activo order by i.nombre
$$;
create or replace function compras_proyectos() returns table (id uuid, nombre text, cliente text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre, p.cliente from proyectos p
  where pide_compras() and p.etapa in ('asignacion','ejecucion') and p.estado <> 'finalizado'
  order by p.nombre
$$;

create or replace function compras_monto_3_presupuestos() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select valor from cot_parametros where clave = 'compras_monto_3_presupuestos'), 50000)
$$;

-- ══════════════ APROBAR Y RECHAZAR ══════════════
-- Juliana (Administración, 14/12): pedir 3 presupuestos "está complicado" porque todo es para ya.
-- Por eso la regla no frena del todo: con menos de 3 se puede aprobar escribiendo el motivo (queda en el pedido).
drop function if exists compras_aprobar(uuid, uuid);
create or replace function compras_aprobar(p_pedido uuid, p_presupuesto uuid, p_motivo text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  ped compras_pedidos;
  pre compras_presupuestos;
  minimo numeric := coalesce((select valor from cot_parametros where clave = 'compras_monto_3_presupuestos'), 50000);
  cant int;
  n bigint;
begin
  if not aprueba_compras() then raise exception 'Solo Administración o el administrador aprueban compras'; end if;
  select * into ped from compras_pedidos where id = p_pedido for update;
  if not found then raise exception 'No se encontró el pedido'; end if;
  if ped.estado <> 'pedido' then raise exception 'El pedido ya no está pendiente'; end if;
  select * into pre from compras_presupuestos where id = p_presupuesto and pedido_id = p_pedido;
  if not found then raise exception 'Ese presupuesto no es de este pedido'; end if;
  select count(*) into cant from compras_presupuestos where pedido_id = p_pedido;
  if pre.total_ars > minimo and cant < 3 and coalesce(trim(p_motivo), '') = '' then
    raise exception 'Compras de más de $% necesitan 3 presupuestos (hay %) o el motivo para aprobar con menos', replace(to_char(minimo, 'FM999,999,999'), ',', '.'), cant;
  end if;
  n := nextval('compras_oc_numero');
  update compras_pedidos set estado = 'aprobado', presupuesto_elegido = p_presupuesto,
    aprobado_por = auth.uid(), aprobado_en = now(), oc_numero = n,
    motivo = case when pre.total_ars > minimo and cant < 3 then 'Aprobado con ' || cant || ' presupuesto' || case when cant = 1 then '' else 's' end || ': ' || trim(p_motivo) end
  where id = p_pedido;
  return n;
end $$;

create or replace function compras_rechazar(p_pedido uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not aprueba_compras() then raise exception 'Solo Administración o el administrador rechazan compras'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Falta el motivo'; end if;
  update compras_pedidos set estado = 'rechazado', motivo = trim(p_motivo), aprobado_por = auth.uid(), aprobado_en = now()
  where id = p_pedido and estado = 'pedido';
  if not found then raise exception 'El pedido ya no está pendiente'; end if;
end $$;

revoke all on function compras_aprobar(uuid, uuid, text) from public, anon;
revoke all on function compras_rechazar(uuid, text) from public, anon;
grant execute on function compras_aprobar(uuid, uuid, text) to authenticated;
grant execute on function compras_rechazar(uuid, text) to authenticated;

-- ══════════════ FOTOS Y PDF DE LOS PRESUPUESTOS ══════════════
insert into storage.buckets (id, name, public, file_size_limit)
values ('compras', 'compras', false, 26214400) on conflict (id) do nothing;
drop policy if exists compras_arch_ver on storage.objects;
create policy compras_arch_ver on storage.objects for select
  using (bucket_id = 'compras' and (pide_compras() or mi_rol()::text = 'lectura'));
drop policy if exists compras_arch_subir on storage.objects;
create policy compras_arch_subir on storage.objects for insert
  with check (bucket_id = 'compras' and pide_compras());
drop policy if exists compras_arch_borrar on storage.objects;
create policy compras_arch_borrar on storage.objects for delete
  using (bucket_id = 'compras' and aprueba_compras());

-- ══════════════ AVISO EN VIVO ══════════════
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['compras_pedidos','compras_items','compras_presupuestos'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
        execute format('alter publication supabase_realtime add table %I', t);
      end if;
    end loop;
  end if;
end $$;
