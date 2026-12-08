-- 0056: el Supervisor Company también carga notas de pedido (pedido de Cristian 8/12/2026).
-- Para la base, el Supervisor Company es un usuario con rol 'supervisor' y perfiles.company = true (0019).
-- Hasta ahora solo ventas, el líder y el admin podían crear proyectos. Con esta migración el Supervisor Company:
--   · crea la nota en Ventas (como un vendedor) y la ve aunque todavía no se la asignen;
--   · la edita mientras está en Ventas, sube el croquis del cliente y la manda a arquitectura o al líder;
--   · con la aprobación del administrador prendida, su orden de compra espera al admin igual que la de ventas;
--   · la puede borrar mientras está en Ventas;
--   · no carga plata (valor de venta) ni vendedor, ni se asigna a sí mismo: eso sigue siendo del líder y del admin.
-- Un supervisor que no es Company queda igual que antes. Ventas, líder, admin y arquitectura, igual que antes.
-- Necesita la 0019 (perfiles.company), la 0033 (aprobación del admin) y la 0035. Se puede correr más de una vez.
-- Sin esta migración la app no deja guardar la nota del Supervisor Company ("No tenés permiso para guardar esto").

-- ══════════════ ¿SOY SUPERVISOR COMPANY? ══════════════
create or replace function es_sup_company() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and rol = 'supervisor' and company)
$$;
revoke all on function es_sup_company() from public, anon;
grant execute on function es_sup_company() to authenticated;

-- ══════════════ QUIÉN VE QUÉ PROYECTO ══════════════
-- Igual que en la 0023, más: el Supervisor Company ve las notas que cargó él.
create or replace function puede_ver(p proyectos) returns boolean language sql stable as $$
  select case mi_rol()
    when 'admin' then true when 'lider' then true when 'lectura' then true
    when 'supervisor' then p.supervisor_id = auth.uid() or (p.creado_por = auth.uid() and es_sup_company())
    when 'ventas' then p.creado_por = auth.uid() or p.vendedor_id = auth.uid()
    when 'arquitectura' then p.etapa = 'arquitectura'
         or exists (select 1 from planos pl where pl.proyecto_id = p.id and pl.autor_id = auth.uid())
         or exists (select 1 from recorrido r where r.proyecto_id = p.id and r.autor_id = auth.uid())
    else false end
$$;

-- ══════════════ CREAR, EDITAR Y BORRAR ══════════════
drop policy if exists proy_crear on proyectos;
create policy proy_crear on proyectos for insert with check (
  creado_por = auth.uid() and (
    mi_rol() in ('admin','lider','ventas')
    -- el Supervisor Company: en Ventas, sin supervisor ni valor de venta (eso lo pone el líder o el admin)
    or (es_sup_company() and etapa = 'ventas' and supervisor_id is null and valor_venta is null)));

drop policy if exists proy_editar on proyectos;
create policy proy_editar on proyectos for update using (
  es_op()
  or (mi_rol() = 'ventas' and etapa = 'ventas' and creado_por = auth.uid())
  or (mi_rol() = 'arquitectura' and etapa = 'arquitectura')
  or (mi_rol() = 'supervisor' and supervisor_id = auth.uid() and etapa = 'ejecucion')
  or (es_sup_company() and etapa = 'ventas' and creado_por = auth.uid()))
  with check (
  es_op()
  or (mi_rol() = 'ventas' and creado_por = auth.uid() and etapa in ('ventas','arquitectura','asignacion'))
  or (mi_rol() = 'arquitectura' and etapa in ('ventas','arquitectura','asignacion'))
  or (mi_rol() = 'supervisor' and supervisor_id = auth.uid() and etapa = 'ejecucion')
  or (es_sup_company() and creado_por = auth.uid() and etapa in ('ventas','arquitectura','asignacion')));

drop policy if exists proy_borrar on proyectos;
create policy proy_borrar on proyectos for delete using (
  es_op()
  or (mi_rol() = 'ventas' and etapa = 'ventas' and creado_por = auth.uid())
  or (es_sup_company() and etapa = 'ventas' and creado_por = auth.uid()));

-- ══════════════ CROQUIS DEL CLIENTE ══════════════
-- Igual que en la 0003, más el Supervisor Company (solo en proyectos que ve).
drop policy if exists planos_cargar on planos;
create policy planos_cargar on planos for insert
  with check ((mi_rol() in ('arquitectura','admin','lider','ventas') or es_sup_company())
              and puede_ver_id(proyecto_id) and autor_id = auth.uid());

drop policy if exists planos_arch_subir on storage.objects;
create policy planos_arch_subir on storage.objects for insert
  with check (bucket_id = 'planos' and (mi_rol() in ('arquitectura','admin','lider','ventas') or es_sup_company())
              and puede_ver_id(((storage.foldername(name))[1])::uuid));

-- ══════════════ QUÉ PUEDE CAMBIAR CADA ROL ══════════════
-- Igual que en la 0035, más: el Supervisor Company, en la nota que cargó y mientras está en Ventas,
-- tiene las mismas reglas que ventas, sin valor de venta ni vendedor.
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

-- ══════════════ APROBACIÓN DEL ADMINISTRADOR ══════════════
-- Igual que en la 0033, más: el Supervisor Company pide la aprobación de la orden de compra que cargó.
create or replace function oc_pedir_aprobacion(p_id uuid, p_destino etapa_proy) returns boolean
language plpgsql security definer set search_path = public as $$
declare p proyectos; r text := (select rol::text from perfiles where id = auth.uid());
begin
  -- 0056
  select * into p from proyectos where id = p_id for update;
  if not found or not (r in ('admin','lider') or (r = 'ventas' and (p.creado_por = auth.uid() or p.vendedor_id = auth.uid()))
                       or (es_sup_company() and p.creado_por = auth.uid())) then
    raise exception 'No encontré esa nota de pedido' using errcode = 'P0001';
  end if;
  if p_destino not in ('arquitectura','asignacion') then raise exception 'Destino inválido' using errcode = 'P0001'; end if;
  if not aprobacion_admin_activa() or r = 'admin' or not _es_oc(p.ficha) or p.etapa <> 'ventas' or p.aprob_oc = 'aprobada' then
    return false;
  end if;
  perform set_config('app.aprobando', '1', true);
  update proyectos set aprob_oc = 'pendiente', aprob_oc_destino = p_destino, aprob_oc_pedida_en = now(),
    aprob_oc_por = null, aprob_oc_en = null,
    aprob_oc_comentario = case when p.aprob_oc = 'devuelta' then aprob_oc_comentario end
  where id = p_id;
  perform set_config('app.aprobando', '', true);
  return true;
end $$;
revoke all on function oc_pedir_aprobacion(uuid, etapa_proy) from public, anon;
grant execute on function oc_pedir_aprobacion(uuid, etapa_proy) to authenticated;

-- Comprobación: debe devolver corrida_0056 = true
select to_regprocedure('public.es_sup_company()') is not null
   and pg_get_functiondef('public.oc_pedir_aprobacion(uuid,etapa_proy)'::regprocedure) like '%-- 0056%' as corrida_0056;
