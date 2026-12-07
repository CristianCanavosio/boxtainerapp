-- PRUEBA DE LAS CARGAS DEL ASISTENTE (migraciones 0053 nota de pedido como borrador y 0054 cargas rápidas). Primero en "Boxtainer prueba".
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

-- ══════════════ PASO 4: CARGAS RÁPIDAS (0054) ══════════════
-- Supervisor: parte diario, faltante y consulta en una obra suya en ejecución. Un vendedor no carga partes ni faltantes.
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'supervisor@example.com'), true);  -- ◀◀
select set_config('prueba.obra', coalesce((select id::text from proyectos where supervisor_id::text = current_setting('prueba.usuario')
  and etapa = 'ejecucion' order by actualizado_en desc limit 1), ''), true);
select set_config('prueba.de_otro', coalesce((select id::text from proyectos where supervisor_id is distinct from current_setting('prueba.usuario')::uuid
  order by creado_en desc limit 1), ''), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare obra text := current_setting('prueba.obra'); d jsonb; prep jsonb; carga jsonb; antes int;
begin
  if obra = '' then raise exception '❌ FALTAN DATOS: el supervisor no tiene ninguna obra en ejecución (en prueba: correr el paso 4 de la base de prueba)'; end if;
  -- parte diario
  select avance into antes from proyectos where id = obra::uuid;
  d := jsonb_build_object('proyecto', obra, 'comentario', 'Parte de prueba del asistente', 'personas', 2, 'horas', 8,
                          'avance', least(antes + 1, 100));
  prep := ia_preparar_parte(d);
  if not coalesce((prep->>'se_puede_cargar')::boolean, false) then raise exception '❌ FALLÓ: preparar parte: %', prep; end if;
  carga := ia_cargar_parte(d, 'ZZZZZZ');
  if coalesce((carga->>'guardado')::boolean, false) then raise exception '❌ AGUJERO: guardó el parte con un código equivocado'; end if;
  carga := ia_cargar_parte(d, prep->>'codigo_confirmacion');
  if not coalesce((carga->>'guardado')::boolean, false) then raise exception '❌ FALLÓ: no guardó el parte: %', carga; end if;
  if (select avance from proyectos where id = obra::uuid) <> least(antes + 1, 100)
     or not exists (select 1 from actualizaciones where proyecto_id = obra::uuid and texto = 'Parte de prueba del asistente' and autor_id = auth.uid()) then
    raise exception '❌ FALLÓ: el parte no quedó guardado o no cambió el avance';
  end if;
  -- faltante
  d := jsonb_build_object('proyecto', obra, 'material', 'Material de prueba del asistente', 'cantidad', '1', 'frena_el_trabajo', true);
  prep := ia_preparar_faltante(d);
  carga := ia_cargar_faltante(d, prep->>'codigo_confirmacion');
  if not exists (select 1 from faltantes where proyecto_id = obra::uuid and material = 'Material de prueba del asistente' and frena) then
    raise exception '❌ FALLÓ: no guardó el faltante: %', carga;
  end if;
  -- consulta al líder
  d := jsonb_build_object('proyecto', obra, 'para', 'lider', 'texto', 'Consulta de prueba del asistente');
  prep := ia_preparar_consulta(d);
  carga := ia_cargar_consulta(d, prep->>'codigo_confirmacion');
  if not exists (select 1 from consultas where proyecto_id = obra::uuid and texto = 'Consulta de prueba del asistente' and para = 'lider') then
    raise exception '❌ FALLÓ: no envió la consulta: %', carga;
  end if;
  -- obra de otro supervisor: no la encuentra
  if current_setting('prueba.de_otro') <> '' then
    prep := ia_preparar_parte(jsonb_build_object('proyecto', current_setting('prueba.de_otro'), 'comentario', 'x', 'personas', 1, 'horas', 1));
    if coalesce((prep->>'se_puede_cargar')::boolean, false) then raise exception '❌ AGUJERO: el supervisor puede cargar partes en una obra que no es suya'; end if;
  end if;
end $$;
rollback;

begin;
select set_config('prueba.obra', coalesce((select id::text from proyectos where etapa = 'ejecucion' order by actualizado_en desc limit 1), ''), true);
select set_config('request.jwt.claims', json_build_object('sub', (select id from perfiles where email = 'ventas@example.com'), 'role', 'authenticated')::text, true);  -- ◀◀
set local role authenticated;
do $$ begin
  perform ia_cargar_parte(jsonb_build_object('proyecto', current_setting('prueba.obra'), 'comentario', 'x', 'personas', 1, 'horas', 1), 'ZZZZZZ');
  -- si el vendedor no ve la obra, no la encuentra (tampoco guarda): está bien
  if exists (select 1 from actualizaciones where texto = 'x' and autor_id = auth.uid()) then
    raise exception '❌ AGUJERO: el vendedor pudo cargar un parte diario';
  end if;
exception when insufficient_privilege then null; end $$;
rollback;

select '✅ Pasaron todas las pruebas de cargas: nota (borrador a nombre del vendedor), parte diario, faltante y consulta; solo con el código del resumen y nadie carga de más' as resultado;
