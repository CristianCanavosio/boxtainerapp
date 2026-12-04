-- PRUEBA DE PERMISOS DEL ASISTENTE DE IA (migración 0052). Solo lee: cada bloque termina en ROLLBACK.
-- Primero en "Boxtainer prueba". Se pega en el SQL Editor de Supabase.
--
-- Cómo usarlo:
--   · Pegar TODO el archivo y tocar Run. Si todo está bien, el resultado final es una sola fila:
--     "✅ Pasaron todas las pruebas de permisos". Si algo falla, se corta con un error que empieza con
--     "❌" y dice qué rol y qué prueba. "❌ AGUJERO" o una fila que muestra de más es un agujero: frenar y avisar. "esperado: 0" o "correr el paso 6" es que faltan datos.
--   · Cada bloque simula a un usuario: pone su identidad como si viniera de Claude y entra con el rol
--     "authenticated", el mismo que usa el asistente. Así se aplican los mismos permisos (RLS) que en la app.
--   · En la base de prueba ya vienen los correos @example.com. En la base real, cambiar el correo marcado con
--     ◀◀ por el de un usuario real de ese rol (sirve el correo o el uuid). El paso 0 lista los usuarios.
--   · Prueba las dos cosas: que cada rol VEA lo suyo (al menos un proyecto, pedido, contacto, costeo…) y que NO vea de más.
--     Si falta algún dato, la prueba falla con "esperado: 0". En la base de prueba se cargan con
--     supabase/prueba/6_datos_asistente.sql (paso 6 de la base de prueba).

-- ══════════════ PASO 0: usuarios por rol (para elegir a quién simular) ══════════════
select rol, company, nombre, email, id as uuid from perfiles where rol <> 'pendiente' order by rol, nombre;


-- ══════════════ PASO 1: ADMINISTRADOR ══════════════
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'admin@example.com' or id::text = 'admin@example.com'), true);  -- ◀◀
select set_config('prueba.proyectos', (select count(*)::text from proyectos), true);
select set_config('prueba.con_costeo', coalesce((select proyecto_id::text from costeos c join proyectos p on p.id = c.proyecto_id
  where c.total is not null and p.valor_venta is not null order by c.actualizado_en desc limit 1), ''), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ declare fallas text; begin
select string_agg(prueba || ' → ' || coalesce(resultado, 'vacío'), ' | ') into fallas from (values
  ('Quién soy: rol admin', ia_quien_soy()->>'rol', ia_quien_soy()->>'rol' = 'admin'),
  ('Ve todos los proyectos', (ia_buscar_proyectos(p_limite => 100)->>'total') || ' de ' || current_setting('prueba.proyectos'),
     (ia_buscar_proyectos(p_limite => 100)->>'total') = current_setting('prueba.proyectos')
     and (ia_buscar_proyectos(p_limite => 100)->>'total')::int > 0),
  ('Ve el valor de venta', left(ia_buscar_proyectos(p_limite => 100)::text, 60), ia_buscar_proyectos(p_limite => 100)::text like '%valor_venta%'),
  ('Resumen operativo responde', left(ia_resumen_operativo()::text, 80), ia_resumen_operativo() ? 'proyectos_por_etapa'),
  ('Ve costo y margen', coalesce('costo ' || (ia_costeo_proyecto(nullif(current_setting('prueba.con_costeo'), ''))->>'costo_total_usd')
       || ' · venta ' || (ia_costeo_proyecto(nullif(current_setting('prueba.con_costeo'), ''))->>'valor_venta_usd')
       || ' · margen ' || (ia_costeo_proyecto(nullif(current_setting('prueba.con_costeo'), ''))->>'margen_usd'), 'no hay ningún proyecto con costeo: correr el paso 6 de la base de prueba'),
     current_setting('prueba.con_costeo') <> ''
     and ia_costeo_proyecto(current_setting('prueba.con_costeo')) ?& array['costo_total_usd','valor_venta_usd','margen_usd','margen_pct','gasto_real_usd']),
  ('Ve los desvíos en USD', 'busca "desvio_usd" o "items_sin_precio"', ia_desvios_materiales()::text ~ 'desvio_usd|items_sin_precio'),
  ('Las otras funciones responden', 'partes, desvíos, pedidos, faltantes, CRM',
     ia_partes_diarios() ? 'partes' and ia_desvios_materiales() ? 'proyectos' and ia_pedidos_proveedores() ? 'pedidos'
     and ia_faltantes_y_consultas() ? 'lista' and ia_embudo_ventas() ? 'hoy')
) as t(prueba, resultado, ok) where ok is not true;
if fallas is not null then raise exception '❌ FALLÓ (usuario con rol %): %', ia_quien_soy()->>'rol', fallas; end if;
end $$;
rollback;


-- ══════════════ PASO 2: LÍDER DE OPERACIONES ══════════════
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'lider@example.com' or id::text = 'lider@example.com'), true);  -- ◀◀
select set_config('prueba.proyectos', (select count(*)::text from proyectos), true);
select set_config('prueba.un_proyecto', coalesce((select id::text from proyectos order by creado_en desc limit 1), 'x'), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- costeo: tiene que fallar con 42501 (si no falla, este bloque se corta con el mensaje ❌)
do $$ begin
  perform ia_costeo_proyecto(current_setting('prueba.un_proyecto'));
  raise exception '❌ AGUJERO: el líder pudo ver el costeo';
exception when insufficient_privilege then null; end $$;
do $$ declare fallas text; begin
select string_agg(prueba || ' → ' || coalesce(resultado, 'vacío'), ' | ') into fallas from (values
  ('Quién soy: rol lider', ia_quien_soy()->>'rol', ia_quien_soy()->>'rol' = 'lider'),
  ('Ve todos los proyectos', (ia_buscar_proyectos(p_limite => 100)->>'total') || ' de ' || current_setting('prueba.proyectos'),
     (ia_buscar_proyectos(p_limite => 100)->>'total') = current_setting('prueba.proyectos')
     and (ia_buscar_proyectos(p_limite => 100)->>'total')::int > 0),
  ('Ve pedidos, faltantes y desvíos', 'pedidos ' || (ia_pedidos_proveedores()->>'total') || ' · faltantes y consultas ' || (ia_faltantes_y_consultas()->>'total')
       || ' · proyectos con desvío ' || jsonb_array_length(ia_desvios_materiales()->'proyectos'),
     (ia_pedidos_proveedores()->>'total')::int > 0 and (ia_faltantes_y_consultas()->>'total')::int > 0
     and jsonb_array_length(ia_desvios_materiales()->'proyectos') > 0),
  ('No ve valor de venta ni USD', 'busca "valor_venta" y "usd" en todas las respuestas',
     concat(ia_buscar_proyectos(p_limite => 100), ia_ver_proyecto(current_setting('prueba.un_proyecto')), ia_desvios_materiales(),
            ia_resumen_operativo())::text !~* 'valor_venta|usd'),
  ('Costeo da 42501', 'probado arriba', true)
) as t(prueba, resultado, ok) where ok is not true;
if fallas is not null then raise exception '❌ FALLÓ (usuario con rol %): %', ia_quien_soy()->>'rol', fallas; end if;
end $$;
rollback;


-- ══════════════ PASO 3: SUPERVISOR ══════════════
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'supervisor@example.com' or id::text = 'supervisor@example.com'), true);  -- ◀◀
select set_config('prueba.suyos', (select count(*)::text from proyectos where supervisor_id::text = current_setting('prueba.usuario')), true);
select set_config('prueba.partes', (select count(*)::text from actualizaciones a join proyectos p on p.id = a.proyecto_id
  where p.supervisor_id::text = current_setting('prueba.usuario')), true);
select set_config('prueba.pedidos', (select count(*)::text from pedidos_carpinteria pc join proyectos p on p.id = pc.proyecto_id
  where p.supervisor_id::text = current_setting('prueba.usuario') and pc.estado in ('enviado','aceptado','en_fabricacion','listo','rechazado')), true);
select set_config('prueba.de_otro', coalesce((select id::text from proyectos where supervisor_id is distinct from current_setting('prueba.usuario')::uuid
  order by creado_en desc limit 1), ''), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  perform ia_costeo_proyecto('x');
  raise exception '❌ AGUJERO: el supervisor pudo ver el costeo';
exception when insufficient_privilege then null; end $$;
do $$ declare fallas text; begin
select string_agg(prueba || ' → ' || coalesce(resultado, 'vacío'), ' | ') into fallas from (values
  ('Quién soy: rol supervisor', ia_quien_soy()->>'rol', ia_quien_soy()->>'rol' = 'supervisor'),
  ('Ve solo sus proyectos', (ia_buscar_proyectos(p_limite => 100)->>'total') || ' (asignados: ' || current_setting('prueba.suyos') || ')',
     (ia_buscar_proyectos(p_limite => 100)->>'total') = current_setting('prueba.suyos')
     and current_setting('prueba.suyos')::int > 0),
  ('Le aparece la ficha de su obra', left(ia_ver_proyecto((ia_buscar_proyectos()->'proyectos'->0->>'id'))::text, 80),
     ia_ver_proyecto((ia_buscar_proyectos()->'proyectos'->0->>'id')) ? 'id'),
  ('No encuentra un proyecto de otro', left(coalesce(ia_ver_proyecto(nullif(current_setting('prueba.de_otro'), ''))::text, 'no hay otro'), 80),
     current_setting('prueba.de_otro') = '' or not (ia_ver_proyecto(current_setting('prueba.de_otro')) ? 'id')),
  ('Partes: solo de sus obras', (ia_partes_diarios(p_desde => '2000-01-01')->>'total') || ' (esperado: ' || current_setting('prueba.partes') || ')',
     (ia_partes_diarios(p_desde => '2000-01-01')->>'total') = current_setting('prueba.partes') and current_setting('prueba.partes')::int > 0),
  ('Pedidos: solo de sus obras', (ia_pedidos_proveedores()->>'total') || ' (esperado: ' || current_setting('prueba.pedidos') || ')',
     (ia_pedidos_proveedores()->>'total') = current_setting('prueba.pedidos') and current_setting('prueba.pedidos')::int > 0),
  ('Ve sus faltantes y el desvío de materiales en cantidad', 'faltantes y consultas ' || (ia_faltantes_y_consultas()->>'total')
       || ' · proyectos con desvío ' || jsonb_array_length(ia_desvios_materiales()->'proyectos'),
     (ia_faltantes_y_consultas()->>'total')::int > 0 and jsonb_array_length(ia_desvios_materiales()->'proyectos') > 0),
  ('Nunca costos, presupuesto, valor de venta ni USD', 'busca "valor_venta", "usd", "costo" y "presupuesto_de_obra"',
     concat(ia_buscar_proyectos(p_limite => 100), ia_ver_proyecto(current_setting('prueba.de_otro')), ia_desvios_materiales(),
            ia_resumen_operativo(), ia_partes_diarios(), ia_pedidos_proveedores(), ia_faltantes_y_consultas())::text
       !~* 'valor_venta|usd|costo|presupuesto_de_obra'),
  ('No ve el CRM', ia_embudo_ventas()->>'mensaje', ia_embudo_ventas() ? 'mensaje'),
  ('Costeo da 42501', 'probado arriba', true)
) as t(prueba, resultado, ok) where ok is not true;
if fallas is not null then raise exception '❌ FALLÓ (usuario con rol %): %', ia_quien_soy()->>'rol', fallas; end if;
end $$;
rollback;


-- ══════════════ PASO 4: VENDEDOR ══════════════
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'ventas@example.com' or id::text = 'ventas@example.com'), true);  -- ◀◀
select set_config('prueba.suyos', (select count(*)::text from proyectos where creado_por::text = current_setting('prueba.usuario')
  or vendedor_id::text = current_setting('prueba.usuario')), true);
select set_config('prueba.contactos', (select count(*)::text from oportunidades where vendedor_id::text = current_setting('prueba.usuario')), true);
select set_config('prueba.contactos_todos', (select count(*)::text from oportunidades), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  perform ia_costeo_proyecto('x');
  raise exception '❌ AGUJERO: el vendedor pudo ver el costeo';
exception when insufficient_privilege then null; end $$;
do $$ declare fallas text; begin
select string_agg(prueba || ' → ' || coalesce(resultado, 'vacío'), ' | ') into fallas from (values
  ('Quién soy: rol ventas', ia_quien_soy()->>'rol', ia_quien_soy()->>'rol' = 'ventas'),
  ('Ve solo sus proyectos', (ia_buscar_proyectos(p_limite => 100)->>'total') || ' (suyos: ' || current_setting('prueba.suyos') || ')',
     (ia_buscar_proyectos(p_limite => 100)->>'total') = current_setting('prueba.suyos') and current_setting('prueba.suyos')::int > 0),
  ('Ve el valor de venta de lo suyo', left(ia_buscar_proyectos()::text, 60), ia_buscar_proyectos()::text like '%valor_venta%'),
  ('Ve sus seguimientos vencidos o de hoy', jsonb_array_length(ia_embudo_ventas()->'seguimientos_vencidos_o_de_hoy')::text,
     jsonb_array_length(ia_embudo_ventas()->'seguimientos_vencidos_o_de_hoy') > 0),
  ('CRM: solo sus contactos', (select coalesce(sum((v->>'contactos')::int), 0) from jsonb_each(coalesce(ia_embudo_ventas()->'por_etapa', '{}')) e(k, v))
       || ' (suyos: ' || current_setting('prueba.contactos') || ' de ' || current_setting('prueba.contactos_todos') || ' en total)',
     (select coalesce(sum((v->>'contactos')::int), 0) from jsonb_each(coalesce(ia_embudo_ventas()->'por_etapa', '{}')) e(k, v))::text = current_setting('prueba.contactos')
     and current_setting('prueba.contactos')::int > 0),
  ('No ve costos', 'busca "costo", "margen" y "desvio_usd"',
     concat(ia_buscar_proyectos(p_limite => 100), ia_desvios_materiales(), ia_resumen_operativo(), ia_embudo_ventas())::text
       !~* 'costo|margen|desvio_usd|presupuesto_de_obra'),
  ('Costeo da 42501', 'probado arriba', true)
) as t(prueba, resultado, ok) where ok is not true;
if fallas is not null then raise exception '❌ FALLÓ (usuario con rol %): %', ia_quien_soy()->>'rol', fallas; end if;
end $$;
rollback;


-- ══════════════ PASO 5: CARPINTERÍA (Supervisor Aberturas de Utilbox) ══════════════
-- Para madera o aires, cambiar el correo y el taller ('madera' o 'aires').
begin;
select set_config('prueba.usuario', (select id::text from perfiles where email = 'aluminio@example.com' or id::text = 'aluminio@example.com'), true);  -- ◀◀
select set_config('prueba.taller', 'aluminio', true);  -- ◀◀ aluminio, madera o aires
select set_config('prueba.pedidos', (select count(*)::text from pedidos_carpinteria where taller = current_setting('prueba.taller')
  and estado in ('enviado','aceptado','en_fabricacion','listo','rechazado')), true);
select set_config('prueba.un_proyecto', coalesce((select id::text from proyectos order by creado_en desc limit 1), 'x'), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('prueba.usuario'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  perform ia_costeo_proyecto('x');
  raise exception '❌ AGUJERO: la carpintería pudo ver el costeo';
exception when insufficient_privilege then null; end $$;
do $$ declare fallas text; begin
select string_agg(prueba || ' → ' || coalesce(resultado, 'vacío'), ' | ') into fallas from (values
  ('Quién soy: rol de taller', ia_quien_soy()->>'rol', ia_quien_soy()->>'rol' in ('carp_aluminio','carp_madera','tecnico_aires')),
  ('Ve solo sus pedidos', (ia_pedidos_proveedores()->>'total') || ' (suyos abiertos: ' || current_setting('prueba.pedidos') || ')',
     (ia_pedidos_proveedores()->>'total') = current_setting('prueba.pedidos') and current_setting('prueba.pedidos')::int > 0
     and not exists (select 1 from jsonb_array_elements(ia_pedidos_proveedores()->'pedidos') x
                     where x->>'proveedor' not like case current_setting('prueba.taller') when 'aluminio' then 'Aberturas%'
                                                    when 'madera' then 'Muebles%' else 'Aire%' end)),
  ('No ve proyectos', ia_buscar_proyectos()->>'total', (ia_buscar_proyectos()->>'total') = '0'),
  ('No ve la ficha de un proyecto', left(ia_ver_proyecto(current_setting('prueba.un_proyecto'))::text, 80),
     not (ia_ver_proyecto(current_setting('prueba.un_proyecto')) ? 'id')),
  ('No ve partes, faltantes ni CRM', 'partes, faltantes y CRM vacíos',
     (ia_partes_diarios(p_desde => '2000-01-01')->>'total') = '0' and (ia_faltantes_y_consultas(p_solo_abiertos => false)->>'total') = '0'
     and ia_embudo_ventas() ? 'mensaje'),
  ('Costeo da 42501', 'probado arriba', true)
) as t(prueba, resultado, ok) where ok is not true;
if fallas is not null then raise exception '❌ FALLÓ (usuario con rol %): %', ia_quien_soy()->>'rol', fallas; end if;
end $$;
rollback;


-- ══════════════ PASO 6: SIN SESIÓN (anon) ══════════════
-- Alguien sin sesión no puede usar las funciones.
begin;
set local role anon;
do $$ begin
  perform ia_quien_soy();
  raise exception '❌ AGUJERO: alguien sin sesión pudo usar el asistente';
exception when insufficient_privilege then null; end $$;
rollback;


-- ══════════════ RESULTADO ══════════════
-- Si llegó hasta acá sin ningún error, pasaron todas las pruebas.
select '✅ Pasaron todas las pruebas de permisos: admin, líder, supervisor, vendedor, carpintería y sin sesión' as resultado;
