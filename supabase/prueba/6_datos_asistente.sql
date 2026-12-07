-- BASE DE PRUEBA · paso 6 (opcional): datos de ejemplo para probar el asistente de IA (tools/probar-asistente.sql).
-- SOLO para el proyecto "Boxtainer prueba". NUNCA en la base real. Va después del paso 4 (datos inventados).
-- Le agrega al proyecto en ejecución del supervisor de prueba lo que hace falta para que cada rol tenga algo
-- que ver: pedidos a aberturas y aires, un faltante, una consulta, materiales con desvío, costeo, presupuesto
-- de obra y un gasto real (para el admin), y un seguimiento vencido en el CRM del vendedor.
-- Se puede correr más de una vez: borra y recarga solo lo que lleva "(prueba asistente)".

do $$
declare
  sup uuid := (select id from perfiles where email = 'supervisor@example.com');
  v1 uuid := (select id from perfiles where email = 'ventas@example.com');
  p3 uuid := (select id from proyectos where cliente = 'Club Atlético Sur (prueba)' order by creado_en desc limit 1);
  o uuid := (select id from oportunidades where cliente = 'Constructora Río Seco (prueba)' order by creado_en desc limit 1);
begin
  if not exists (select 1 from perfiles where email like '%@example.com') then
    raise exception 'No hay usuarios de prueba: ¿es la base REAL? No corro nada.';
  end if;
  if sup is null or v1 is null or p3 is null or o is null then
    raise exception 'Faltan los datos inventados: correr antes los pasos 2 y 4';
  end if;
  if (select supervisor_id from proyectos where id = p3) is distinct from sup then
    raise exception 'El proyecto de Club Atlético Sur (prueba) no es del supervisor de prueba: volver a correr el paso 4';
  end if;

  -- limpiar lo de antes
  delete from pedidos_carpinteria where observaciones = '(prueba asistente)';
  delete from faltantes where material like '%(prueba asistente)%';
  delete from consultas where texto like '%(prueba asistente)%';
  delete from materiales_proyecto where clave like '%(prueba asistente)%';
  delete from costos where descripcion like '%(prueba asistente)%';
  delete from tareas_crm where texto like '%(prueba asistente)%';

  -- Pedidos: aberturas sin respuesta hace 30 h (rojo) y aires recién enviado
  insert into pedidos_carpinteria (proyecto_id, taller, items, para_fecha, entregar_en, observaciones, creado_por, creado_en) values
    (p3, 'aluminio', '[{"desc":"Ventana 100x60","cant":2,"unidad":"c/u"}]', current_date + 5, 'Taller', '(prueba asistente)', sup, now() - interval '30 hours'),
    (p3, 'aires', '[{"desc":"Split 3000 frigorías","cant":1,"unidad":"c/u"}]', current_date + 7, 'Taller', '(prueba asistente)', sup, now() - interval '2 hours');

  -- Faltante que frena y consulta al líder sin responder hace 6 h (amarilla)
  insert into faltantes (proyecto_id, material, cantidad, para_fecha, frena, autor_id)
  values (p3, 'Chapa sinusoidal (prueba asistente)', '3 hojas', current_date + 1, true, sup);
  insert into consultas (proyecto_id, para, texto, de_id, creado_en)
  values (p3, 'lider', '¿Qué color de piso va en el baño? (prueba asistente)', sup, now() - interval '6 hours');

  -- Materiales: se usó más de lo planificado (desvío)
  insert into materiales_proyecto (proyecto_id, clave, unidad, cant_plan, stock, cant_usada)
  values (p3, 'Tornillos autoperforantes (prueba asistente)', 'caja', 2, 'hay', 3);

  -- Plata (solo la ve el admin): costeo guardado, presupuesto de obra y un gasto real
  insert into costeos (proyecto_id, total) values (p3, 7000)
    on conflict (proyecto_id) do update set total = excluded.total, actualizado_en = now();
  insert into presupuestos (proyecto_id, materiales, mano_obra, terceros, otros) values (p3, 4000, 2500, 300, 200)
    on conflict (proyecto_id) do update set materiales = 4000, mano_obra = 2500, terceros = 300, otros = 200;
  insert into costos (proyecto_id, rubro, importe, descripcion, autor_id)
  values (p3, 'mat', 500, 'Chapas (prueba asistente)', (select id from perfiles where email = 'admin@example.com'));

  -- CRM: seguimiento vencido del vendedor
  insert into tareas_crm (oportunidad_id, tipo, texto, vence, creado_por)
  values (o, 'llamar', 'Volver a llamar por la oficina de obra (prueba asistente)', current_date - 3, v1);
end $$;

select 'Datos de ejemplo del asistente cargados' as resultado;
