-- PRUEBA DE LAS CARGAS DEL ASISTENTE (migración 0053: nota de pedido como borrador). Primero en "Boxtainer prueba".
-- Pegar TODO en el SQL Editor y tocar Run. No deja nada guardado: cada bloque termina en ROLLBACK.
-- Si todo está bien, el resultado es una sola fila "✅ Pasaron todas las pruebas de cargas".
-- Si algo falla se corta con "❌ ...". "❌ AGUJERO" = alguien pudo cargar algo que no debía: frenar y avisar.
-- En la base real, cambiar los correos marcados con ◀◀ por usuarios reales de cada rol.

-- ══════════════ PASO 1: VENDEDOR carga una nota ══════════════
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'ventas@example.com'), true);  -- ◀◀
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  datos jsonb := '{"cliente":"Cliente de prueba del asistente","telefono":"351 000","correo":"cliente@ejemplo.com",
                   "direccion":"Córdoba","producto":"Oficina","tamano":"20 DV","unidades":1,
                   "detalle":"Oficina con baño y dos ventanas"}';
  prep jsonb; carga jsonb; pid uuid; p proyectos;
begin
  prep := ia_preparar_nota(datos);
  if not coalesce((prep->>'se_puede_cargar')::boolean, false) then raise exception '❌ FALLÓ: preparar no dejó cargar: %', prep; end if;
  if exists (select 1 from proyectos where cliente = 'Cliente de prueba del asistente') then
    raise exception '❌ FALLÓ: preparar guardó algo (no debía)';
  end if;
  -- con un código que no corresponde no guarda
  carga := ia_cargar_nota(datos, 'ZZZZZZ');
  if coalesce((carga->>'guardada')::boolean, false) then raise exception '❌ AGUJERO: guardó con un código equivocado'; end if;
  -- si cambian los datos después del resumen, tampoco
  carga := ia_cargar_nota(datos || '{"unidades":5}', prep->>'codigo_confirmacion');
  if coalesce((carga->>'guardada')::boolean, false) then raise exception '❌ AGUJERO: guardó datos distintos a los del resumen'; end if;
  -- con el sí del usuario (mismo código y mismos datos) guarda
  carga := ia_cargar_nota(datos, prep->>'codigo_confirmacion');
  if not coalesce((carga->>'guardada')::boolean, false) then raise exception '❌ FALLÓ: no guardó con el código correcto: %', carga; end if;
  pid := (carga->>'id')::uuid;
  select * into p from proyectos where id = pid;
  if p.id is null then raise exception '❌ FALLÓ: el vendedor no ve la nota que cargó'; end if;
  if p.etapa <> 'ventas' or p.creado_por <> auth.uid() or p.vendedor_id is distinct from auth.uid() or (p.ficha->>'v') <> '2' then
    raise exception '❌ FALLÓ: la nota no quedó como borrador en ventas a su nombre (etapa %, ficha v %)', p.etapa, p.ficha->>'v';
  end if;
  if not exists (select 1 from ia_cargas where proyecto_id = pid and usuario_id = auth.uid()) then
    raise exception '❌ FALLÓ: no quedó registrada en ia_cargas';
  end if;
  -- repetir el pedido no la duplica
  carga := ia_cargar_nota(datos, prep->>'codigo_confirmacion');
  if coalesce((carga->>'guardada')::boolean, false) then raise exception '❌ FALLÓ: cargó la misma nota dos veces'; end if;
end $$;
rollback;

-- ══════════════ PASO 2: roles que NO cargan notas ══════════════
-- supervisor, carpintería, lectura y líder de ventas: preparar y cargar tienen que dar "sin permiso"
begin;
set local role authenticated;
do $$
declare u record; datos jsonb := '{"cliente":"X","producto":"Oficina","tamano":"20 DV"}';
begin
  for u in select id, rol from perfiles where email in ('supervisor@example.com', 'aluminio@example.com',  -- ◀◀
                                                        'lectura@example.com', 'liderventas@example.com') loop
    perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated')::text, true);
    begin
      perform ia_cargar_nota(datos, 'ZZZZZZ');
      raise exception '❌ AGUJERO: el rol % pudo usar cargar_nota', u.rol;
    exception when insufficient_privilege then null; end;
    begin
      perform ia_preparar_nota(datos);
      raise exception '❌ AGUJERO: el rol % pudo usar preparar_nota', u.rol;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
rollback;

-- ══════════════ PASO 3: SIN SESIÓN (anon) ══════════════
begin;
set local role anon;
do $$ begin
  perform ia_cargar_nota('{}'::jsonb, 'x');
  raise exception '❌ AGUJERO: alguien sin sesión pudo cargar';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform 1 from ia_cargas limit 1;
  raise exception '❌ AGUJERO: alguien sin sesión ve el registro de cargas';
exception when insufficient_privilege then null; end $$;
rollback;

select '✅ Pasaron todas las pruebas de cargas: el vendedor carga solo con el código del resumen, queda borrador a su nombre, y los demás roles no pueden' as resultado;
