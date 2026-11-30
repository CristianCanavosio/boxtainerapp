-- 0047: QR del proyecto para la planta (pedido de Cristian 30/11).
-- Cuando un presupuesto o una orden de compra queda aprobada (por el administrador, o el proyecto ya
-- pasó de ventas al líder de operaciones), el administrador o el líder imprimen un QR que se pega en el
-- módulo. Cualquier persona en la planta lo escanea con el celular, SIN cuenta, y ve el detalle del
-- proyecto: la nota de pedido, los dibujos, la etapa, el supervisor y la entrega.
-- Seguridad:
--   · El QR lleva un código al azar de 64 caracteres (no se puede adivinar). Sin ese código no se ve nada.
--   · La página pública solo llama a qr_ver_proyecto, que devuelve una lista cerrada de campos:
--     NUNCA valor de venta, precios, costos, márgenes ni comisiones (la tabla proyectos sigue cerrada a
--     usuarios sin cuenta). De la nota se sacan además el teléfono, el correo, el CUIT y la ubicación del
--     cliente, y cualquier dato con nombre de precio o costo.
--   · Si un QR impreso se pierde, el administrador o el líder generan uno nuevo y el viejo deja de andar.
-- Sin tablas temporales. Se puede correr más de una vez. Requiere 0033.

alter table proyectos add column if not exists qr_token text;
alter table proyectos add column if not exists qr_creado_en timestamptz;
create unique index if not exists proyectos_qr_token on proyectos (qr_token) where qr_token is not null;

-- ¿El proyecto ya está aprobado como para tener QR?
--   · su orden de compra fue aprobada por el administrador, o
--   · ya salió de ventas (lo tomó arquitectura o el líder de operaciones), o
--   · su presupuesto fue aprobado por el administrador.
create or replace function qr_proyecto_aprobado(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from proyectos p where p.id = p_id and (p.aprob_oc = 'aprobada' or p.etapa <> 'ventas'))
      or exists (select 1 from cotizaciones c where c.proyecto_id = p_id and c.aprobacion = 'aprobada')
$$;
revoke all on function qr_proyecto_aprobado(uuid) from public, anon;
grant execute on function qr_proyecto_aprobado(uuid) to authenticated;

-- Devuelve el código del QR (lo crea la primera vez). p_nuevo = true lo cambia: el QR viejo deja de andar.
-- Solo el administrador o el líder de operaciones, y solo con el proyecto aprobado.
create or replace function qr_del_proyecto(p_id uuid, p_nuevo boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if coalesce((select rol::text from perfiles where id = auth.uid()), '') not in ('admin', 'lider') then
    raise exception 'Solo el administrador o el líder de operaciones generan el QR' using errcode = 'P0001';
  end if;
  select qr_token into t from proyectos where id = p_id for update;
  if not found then raise exception 'No encontré ese proyecto' using errcode = 'P0001'; end if;
  if not qr_proyecto_aprobado(p_id) then
    raise exception 'El QR se genera cuando el presupuesto o la orden de compra están aprobados' using errcode = 'P0001';
  end if;
  if t is null or p_nuevo then
    -- 2 uuid v4 al azar = 244 bits: imposible de adivinar
    t := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update proyectos set qr_token = t, qr_creado_en = now() where id = p_id;
  end if;
  return t;
end $$;
revoke all on function qr_del_proyecto(uuid, boolean) from public, anon;
grant execute on function qr_del_proyecto(uuid, boolean) to authenticated;

-- Lo que ve quien escanea el QR. Lista cerrada de campos: nada de plata.
create or replace function qr_ver_proyecto(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p proyectos; f jsonb; k text; res jsonb;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into p from proyectos where qr_token = p_token;
  if not found then return null; end if;
  -- la nota sin datos de contacto del cliente ni nada que se llame precio, costo, valor, etc.
  f := coalesce(p.ficha, '{}'::jsonb) - array['tel', 'mail', 'cuit', 'maps', 'mapsOk', 'archivos'];
  for k in select jsonb_object_keys(f) loop
    if k ~* '(precio|costo|valor|importe|monto|margen|comision|descuento)' then f := f - k; end if;
  end loop;
  res := jsonb_build_object(
    'nombre', p.nombre,
    'cliente', p.cliente,
    'empresa', p.empresa,
    'tipo', p.tipo,
    'etapa', p.etapa,
    'estado', p.estado,
    'avance', p.avance,
    'inicio', p.inicio,
    'entrega', p.entrega,
    'deposito', p.deposito,
    'posicion', p.posicion,
    'numero_proyecto', p.numero_proyecto,
    'supervisor', (select nombre from perfiles where id = p.supervisor_id),
    'plano_verificado', p.plano_verificado_en is not null,
    -- de los planos van solo los nombres y los enlaces externos (los archivos de la app piden usuario)
    'planos', coalesce((select jsonb_agg(jsonb_build_object('nombre', pl.nombre, 'enlace', pl.enlace) order by pl.creado_en)
                        from planos pl where pl.proyecto_id = p.id), '[]'::jsonb),
    'ficha', f);
  return res;
end $$;
revoke all on function qr_ver_proyecto(text) from public;
grant execute on function qr_ver_proyecto(text) to anon, authenticated;

-- Comprobación: debe devolver corrida_0047 = true
select exists (select 1 from information_schema.columns where table_name = 'proyectos' and column_name = 'qr_token')
   and to_regprocedure('public.qr_ver_proyecto(text)') is not null as corrida_0047;
