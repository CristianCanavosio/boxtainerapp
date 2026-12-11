-- BASE DE PRUEBA · paso 4 de 4: clientes, oportunidades y proyectos inventados.
-- SOLO para el proyecto "Boxtainer prueba". NUNCA en la base real.
-- Va al final, con todas las migraciones corridas. Borra lo inventado antes (los clientes llevan "(prueba)")
-- y lo vuelve a cargar, así que se puede correr cuantas veces haga falta para volver a un punto de partida.

do $$
declare
  admin uuid := (select id from perfiles where email = 'admin@example.com');
  v1 uuid := (select id from perfiles where email = 'ventas@example.com');
  v2 uuid := (select id from perfiles where email = 'ventas2@example.com');
  sup uuid := (select id from perfiles where email = 'supervisor@example.com');
  lid uuid := (select id from perfiles where email = 'lider@example.com');
  p1 uuid; p2 uuid; p3 uuid; o uuid;
begin
  if admin is null then raise exception 'Faltan los usuarios de prueba: correr antes el paso 2'; end if;

  -- limpiar lo inventado de antes
  delete from oportunidades where cliente like '%(prueba)%';
  delete from proyectos where cliente like '%(prueba)%';

  -- ── CRM: una oportunidad en cada etapa del embudo ──
  insert into oportunidades (vendedor_id, empresa, cliente, telefono, mail, origen, producto, unidades, etapa, decide, necesita,
                             tiene_presupuesto, soluciona, cierre_estimado, precio_cliente, motivo, motivo_detalle, notas)
  values
   (v1, 'Boxtainers Argentina SAS', 'Estancia La Paloma (prueba)', '351 555-0101', 'compras@example.com', 'Instagram', 'Módulo habitable', 1, 'precalificado', null, null, null, null, current_date + 30, null, null, null, 'Consulta por módulo para casero'),
   (v1, 'Boxtainers Argentina SAS', 'Constructora Río Seco (prueba)', '351 555-0102', 'obras@example.com', 'Recomendación', 'Oficina', 2, 'calificado', 'Gerente de obra', 'Oficina de obra para 6 personas', true, true, current_date + 20, null, null, null, null),
   (v1, 'Boxtainers Argentina SAS', 'Club Atlético Sur (prueba)', '351 555-0103', 'club@example.com', 'Web', 'Sanitario', 1, 'presupuesto', 'Comisión directiva', 'Baños para la cancha', true, true, current_date + 15, 9800, null, null, null),
   (v2, 'LT1 SAS', 'Minera Puna (prueba)', '387 555-0104', 'logistica@example.com', 'Feria', 'Módulo habitable', 4, 'acuerdo', 'Jefe de campamento', 'Dormis para el campamento', true, true, current_date + 7, 52000, null, null, 'Pide entrega en 30 días'),
   (v2, 'LT1 SAS', 'Panadería Don Julio (prueba)', '351 555-0105', null, 'WhatsApp', 'Pañol', 1, 'perdido', null, null, null, null, null, 4500, 'precio', 'Compró uno usado más barato', null),
   (v1, 'Boxtainers Argentina SAS', 'Juan Pérez (prueba)', '351 555-0106', null, 'Instagram', null, 1, 'no_calificado', null, null, false, null, null, null, null, null, 'No tiene presupuesto');

  -- ── Proyectos: uno en cada etapa ──
  -- Ventas: orden de compra recién cargada
  insert into proyectos (nombre, cliente, tipo, etapa, estado, valor_venta, creado_por, vendedor_id, vendedor, empresa, entrega, ficha)
  values ('Oficina 20 pies · Agro Norte (prueba)', 'Agro Norte (prueba)', 'Oficina', 'ventas', 'presupuesto', 14500, v1, v1,
          'Valeria Vendedora (prueba)', 'Boxtainers Argentina SAS', current_date + 20,
          jsonb_build_object('v', 2, 'sol', 'Orden de compra confirmada', 'cli', 'Agro Norte (prueba)', 'tel', '351 555-0201',
                             'empresa', 'Boxtainers Argentina SAS', 'unidades', 1, 'prod', 'Oficina', 'obs', 'Datos inventados'))
  returning id into p1;

  -- Los dos que siguen ya los aprobó el administrador (se cargan como si lo hubiera hecho desde la app)
  perform set_config('app.aprobando', '1', true);

  -- Asignación: esperando que el líder asigne supervisor y fechas. Desde la 0061 una orden de compra se asigna sola
  -- al llegar acá: esta queda en "Por asignar" porque tiene la pintura exterior a confirmar con el cliente.
  insert into proyectos (nombre, cliente, tipo, etapa, estado, valor_venta, creado_por, vendedor_id, vendedor, empresa, entrega, aprob_oc, aprob_oc_por, aprob_oc_en, ficha)
  values ('Módulo habitable 40 pies · Minera Puna (prueba)', 'Minera Puna (prueba)', 'Módulo habitable', 'asignacion', 'presupuesto', 13000, v2, v2,
          'Víctor Vendedor (prueba)', 'LT1 SAS', current_date + 30, 'aprobada', admin, now(),
          jsonb_build_object('v', 2, 'sol', 'Orden de compra confirmada', 'cli', 'Minera Puna (prueba)', 'tel', '387 555-0104',
                             'empresa', 'LT1 SAS', 'unidades', 1, 'prod', 'Módulo habitable', 'obs', 'Datos inventados', 'pExtP', true))
  returning id into p2;

  -- Ejecución: en el taller, con supervisor, posición P1 y un parte diario
  insert into proyectos (nombre, cliente, tipo, etapa, estado, avance, valor_venta, creado_por, vendedor_id, vendedor, empresa,
                         supervisor_id, inicio, entrega, posicion, aprob_oc, aprob_oc_por, aprob_oc_en, ficha)
  values ('Sanitario 20 pies · Club Atlético Sur (prueba)', 'Club Atlético Sur (prueba)', 'Sanitario', 'ejecucion', 'en-curso', 35, 9800, v1, v1,
          'Valeria Vendedora (prueba)', 'Boxtainers Argentina SAS', sup, current_date - 5, current_date + 10, 'P1', 'aprobada', admin, now(),
          jsonb_build_object('v', 2, 'sol', 'Orden de compra confirmada', 'cli', 'Club Atlético Sur (prueba)', 'tel', '351 555-0103',
                             'empresa', 'Boxtainers Argentina SAS', 'unidades', 1, 'prod', 'Sanitario', 'obs', 'Datos inventados'))
  returning id into p3;
  perform set_config('app.aprobando', '', true);
  insert into actualizaciones (proyecto_id, avance, estado, texto, autor_id, personas, horas)
  values (p3, 35, 'en-curso', 'Estructura y aislación listas (dato inventado)', sup, 3, 8);

  -- la oportunidad ganada queda unida a su proyecto
  insert into oportunidades (vendedor_id, empresa, cliente, telefono, producto, unidades, etapa, decide, necesita, tiene_presupuesto,
                             soluciona, precio_cliente, proyecto_id)
  values (v1, 'Boxtainers Argentina SAS', 'Agro Norte (prueba)', '351 555-0201', 'Oficina', 1, 'ganado', 'Dueño', 'Oficina en el campo',
          true, true, 14500, p1)
  returning id into o;
  insert into tareas_crm (oportunidad_id, tipo, texto, vence, creado_por)
  select id, 'llamar', 'Llamar para seguir el presupuesto (dato inventado)', current_date, vendedor_id
    from oportunidades where cliente in ('Club Atlético Sur (prueba)', 'Constructora Río Seco (prueba)');
end $$;

select etapa, count(*) as oportunidades from oportunidades where cliente like '%(prueba)%' group by etapa order by etapa;
select etapa, nombre from proyectos where cliente like '%(prueba)%' order by etapa;
