-- 0054: cargas rápidas desde el asistente de IA (etapa 2, pedido de Cristian 7/12/2026).
-- Mismo esquema que la nota (0053): ia_preparar_* NO guarda (resumen + código) e ia_cargar_* guarda solo con el
-- mismo código y los mismos datos, después del "sí" del usuario. Todo SECURITY INVOKER: rigen los permisos de la app.
--
--   parte diario      → ia_preparar_parte / ia_cargar_parte          (supervisor de la obra en ejecución, líder, admin)
--   faltante          → ia_preparar_faltante / ia_cargar_faltante    (supervisor de la obra, líder, admin)
--   consulta          → ia_preparar_consulta / ia_cargar_consulta    (quien ve el proyecto, menos lectura)
--   responder consulta→ ia_preparar_respuesta / ia_cargar_respuesta  (el área a la que va, líder, admin)
--
-- Las fotos del parte se siguen subiendo desde la app. Cada carga queda en ia_cargas (0053).
-- No cambia ninguna tabla ni función existente. Para apagarlo: tools/apagar-asistente.sql.

-- Código de confirmación: depende del usuario, de lo que se va a guardar y del día
create or replace function _ia_codigo(p jsonb) returns text
language sql stable security invoker set search_path = public as $$
  select upper(left(md5(coalesce(auth.uid()::text, '') || coalesce(p::text, '') || current_date::text), 6))
$$;

-- Lee un número de un jsonb; null si no viene o no es número
create or replace function _ia_num(p jsonb, k text) returns numeric
language plpgsql immutable set search_path = public as $$
begin
  return nullif(replace(btrim(coalesce(p->>k, '')), ',', '.'), '')::numeric;
exception when others then return 'NaN'::numeric;
end $$;

-- Respuesta común de preparar
create or replace function _ia_preparado(a jsonb, que text, herramienta text) returns jsonb
language sql stable security invoker set search_path = public as $$
  select case when coalesce(a->>'ok', 'false') <> 'true' then a->'salida' || jsonb_build_object('se_puede_cargar', false)
  else jsonb_build_object('se_puede_cargar', true, 'resumen', a->'resumen',
    'codigo_confirmacion', _ia_codigo(jsonb_build_object('que', que, 'pid', a->'pid', 'fila', a->'fila')),
    'mensaje', 'Todavía no se guardó nada. Mostrale este resumen al usuario y preguntale si lo carga. Solo si dice que sí, '
               || 'llamá a ' || herramienta || ' con los mismos datos y este código.') end
$$;

-- Control común de cargar: devuelve null si se puede guardar, o la respuesta para Claude si no
create or replace function _ia_control_carga(a jsonb, que text, p_codigo text) returns jsonb
language sql stable security invoker set search_path = public as $$
  select case
    when coalesce(a->>'ok', 'false') <> 'true' then a->'salida' || jsonb_build_object('guardado', false)
    when upper(btrim(coalesce(p_codigo, ''))) <> _ia_codigo(jsonb_build_object('que', que, 'pid', a->'pid', 'fila', a->'fila')) then
      jsonb_build_object('guardado', false, 'mensaje', 'No se guardó nada: los datos cambiaron desde el resumen (o es de otro día). '
        || 'Volvé a preparar y mostrale el resumen nuevo al usuario.')
    when exists (select 1 from ia_cargas where usuario_id = auth.uid() and herramienta = que and creado_en > now() - interval '1 day'
                 and datos->>'codigo' = upper(btrim(p_codigo))) then
      jsonb_build_object('guardado', false, 'mensaje', 'Esto ya se cargó hoy: no lo cargo de nuevo.')
    else null end
$$;

create or replace function _ia_no_encontrado(r jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('ok', false, 'salida', coalesce(r, '{}'::jsonb))
$$;

create or replace function _ia_errores(e text[]) returns jsonb
language sql immutable as $$
  select jsonb_build_object('ok', false, 'salida', jsonb_build_object('errores', to_jsonb(e),
    'mensaje', 'Corregí esto (o preguntale al usuario) y volvé a preparar. Todavía no se guardó nada.'))
$$;

-- ══════════════ PARTE DIARIO ══════════════
-- datos: proyecto, comentario (obligatorio), personas, horas, horas_extras, avance (0-100), estado (en-curso|pausado|finalizado)
-- Personas y horas: si no se dicen, las del último parte (como propone la app). Avance y estado: si no se dicen, quedan igual.
create or replace function _ia_armar_parte(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pr proyectos; ult actualizaciones; e text[] := '{}'; rol text := mi_rol()::text;
  v_av numeric := _ia_num(p, 'avance'); v_pe numeric := _ia_num(p, 'personas'); v_hs numeric := _ia_num(p, 'horas');
  v_hx numeric := coalesce(_ia_num(p, 'horas_extras'), 0); v_est text := nullif(btrim(coalesce(p->>'estado', '')), '');
  v_txt text := btrim(coalesce(p->>'comentario', ''));
begin
  r := _ia_resolver(p->>'proyecto');
  if r.pid is null then return _ia_no_encontrado(r.respuesta); end if;
  select * into pr from proyectos where id = r.pid;
  if not (rol in ('admin', 'lider') or (rol = 'supervisor' and pr.supervisor_id = auth.uid())) then
    raise exception 'El parte diario lo carga el supervisor de la obra, el líder o el administrador' using errcode = '42501';
  end if;
  if pr.etapa <> 'ejecucion' and rol = 'supervisor' then
    return _ia_errores(array['La obra "' || pr.nombre || '" no está en ejecución: todavía no lleva parte diario']);
  end if;
  select * into ult from actualizaciones where proyecto_id = pr.id and personas is not null order by creado_en desc limit 1;
  v_pe := coalesce(v_pe, ult.personas); v_hs := coalesce(v_hs, ult.horas);
  v_av := coalesce(v_av, pr.avance);
  v_est := coalesce(v_est, case when pr.estado::text in ('en-curso', 'pausado', 'finalizado') then pr.estado::text else 'en-curso' end);
  if v_txt = '' then e := array_append(e, 'Falta el comentario del día (qué se hizo)'); end if;
  if v_pe is null then e := array_append(e, 'Falta cuántas personas trabajaron hoy');
  elsif v_pe = 'NaN' or v_pe < 0 or v_pe > 200 or v_pe <> trunc(v_pe) then e := array_append(e, 'Las personas van de 0 a 200'); end if;
  if v_hs is null then e := array_append(e, 'Faltan las horas de trabajo del día');
  elsif v_hs = 'NaN' or v_hs < 0 or v_hs > 24 then e := array_append(e, 'Las horas van de 0 a 24'); end if;
  if v_hx = 'NaN' or v_hx < 0 or (v_hs is not null and v_hs <> 'NaN' and v_hs + v_hx > 24) then
    e := array_append(e, 'Las horas extras van de 0 a lo que falte para 24 (entre horas y extras no pueden pasar de 24)');
  end if;
  if v_av = 'NaN' or v_av < 0 or v_av > 100 then e := array_append(e, 'El avance va de 0 a 100'); end if;
  if v_est not in ('en-curso', 'pausado', 'finalizado') then e := array_append(e, 'El estado tiene que ser en-curso, pausado o finalizado'); end if;
  if cardinality(e) > 0 then return _ia_errores(e); end if;
  return jsonb_build_object('ok', true, 'pid', pr.id,
    'fila', jsonb_build_object('avance', round(v_av)::int, 'estado', v_est, 'texto', v_txt, 'personas', v_pe::int,
                               'horas', v_hs, 'horas_extras', nullif(v_hx, 0)),
    'resumen', jsonb_strip_nulls(jsonb_build_object('que', 'Parte diario', 'proyecto', pr.nombre,
      'comentario', v_txt, 'personas', v_pe::int, 'horas', v_hs, 'horas_extras', nullif(v_hx, 0),
      'avance', round(v_av)::int || '%' || case when round(v_av) <> pr.avance then ' (antes ' || pr.avance || '%)' else '' end,
      'estado', v_est || case when v_est <> pr.estado::text then ' (antes ' || pr.estado || ')' else '' end,
      'personas_y_horas', case when p->>'personas' is null or p->>'horas' is null then 'Las que no se dijeron son las del último parte' end,
      'fotos', 'Las fotos se suben desde la app')));
end $$;

create or replace function ia_preparar_parte(p_datos jsonb) returns jsonb
language sql stable security invoker set search_path = public as $$
  select _ia_preparado(_ia_armar_parte(coalesce(p_datos, '{}')), 'parte_diario', 'cargar_parte_diario')
$$;

create or replace function ia_cargar_parte(p_datos jsonb, p_codigo text) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare a jsonb := _ia_armar_parte(coalesce(p_datos, '{}')); c jsonb := _ia_control_carga(a, 'parte_diario', p_codigo);
  f jsonb := a->'fila'; pid uuid := (a->>'pid')::uuid; nid uuid; n int;
begin
  if c is not null then return c; end if;
  insert into actualizaciones (proyecto_id, avance, estado, texto, personas, horas, horas_extras, autor_id)
  values (pid, (f->>'avance')::int, (f->>'estado')::estado_proy, f->>'texto', (f->>'personas')::int,
          (f->>'horas')::numeric, (f->>'horas_extras')::numeric, auth.uid())
  returning id into nid;
  update proyectos set avance = (f->>'avance')::int, estado = (f->>'estado')::estado_proy where id = pid;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No tenés permiso para cambiar el avance de esta obra' using errcode = '42501'; end if;
  insert into ia_cargas (usuario_id, herramienta, proyecto_id, datos)
  values (auth.uid(), 'parte_diario', pid, jsonb_build_object('codigo', upper(btrim(p_codigo)), 'entrada', p_datos, 'id', nid));
  return jsonb_build_object('guardado', true, 'mensaje', 'Parte del día guardado. Si querés sumar fotos, entrá a la app.');
end $$;

-- ══════════════ FALTANTE DE MATERIAL ══════════════
-- datos: proyecto, material (obligatorio), cantidad, para_fecha (AAAA-MM-DD, por defecto hoy), frena_el_trabajo (bool)
create or replace function _ia_armar_faltante(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pr proyectos; e text[] := '{}'; rol text := mi_rol()::text;
  v_mat text := btrim(coalesce(p->>'material', '')); v_cant text := nullif(btrim(coalesce(p->>'cantidad', '')), '');
  v_fecha date; v_frena boolean := coalesce((p->>'frena_el_trabajo')::boolean, false);
begin
  r := _ia_resolver(p->>'proyecto');
  if r.pid is null then return _ia_no_encontrado(r.respuesta); end if;
  select * into pr from proyectos where id = r.pid;
  if not (rol in ('admin', 'lider') or (rol = 'supervisor' and pr.supervisor_id = auth.uid())) then
    raise exception 'Los faltantes los carga el supervisor de la obra, el líder o el administrador' using errcode = '42501';
  end if;
  begin v_fecha := coalesce(nullif(p->>'para_fecha', '')::date, current_date);
  exception when others then e := array_append(e, 'La fecha tiene que tener el formato AAAA-MM-DD'); end;
  if v_mat = '' then e := array_append(e, 'Falta qué material'); end if;
  if cardinality(e) > 0 then return _ia_errores(e); end if;
  return jsonb_build_object('ok', true, 'pid', pr.id,
    'fila', jsonb_build_object('material', v_mat, 'cantidad', v_cant, 'para_fecha', v_fecha, 'frena', v_frena),
    'resumen', jsonb_strip_nulls(jsonb_build_object('que', 'Faltante de material (le llega al líder de operaciones)',
      'proyecto', pr.nombre, 'material', v_mat, 'cantidad', v_cant, 'para_el', to_char(v_fecha, 'DD/MM/YYYY'),
      'frena_el_trabajo', case when v_frena then 'Sí' else 'No' end)));
end $$;

create or replace function ia_preparar_faltante(p_datos jsonb) returns jsonb
language sql stable security invoker set search_path = public as $$
  select _ia_preparado(_ia_armar_faltante(coalesce(p_datos, '{}')), 'faltante', 'cargar_faltante')
$$;

create or replace function ia_cargar_faltante(p_datos jsonb, p_codigo text) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare a jsonb := _ia_armar_faltante(coalesce(p_datos, '{}')); c jsonb := _ia_control_carga(a, 'faltante', p_codigo);
  f jsonb := a->'fila'; pid uuid := (a->>'pid')::uuid; nid uuid;
begin
  if c is not null then return c; end if;
  insert into faltantes (proyecto_id, material, cantidad, para_fecha, frena, autor_id)
  values (pid, f->>'material', f->>'cantidad', (f->>'para_fecha')::date, (f->>'frena')::boolean, auth.uid())
  returning id into nid;
  insert into ia_cargas (usuario_id, herramienta, proyecto_id, datos)
  values (auth.uid(), 'faltante', pid, jsonb_build_object('codigo', upper(btrim(p_codigo)), 'entrada', p_datos, 'id', nid));
  return jsonb_build_object('guardado', true, 'mensaje', 'Faltante cargado: el líder de operaciones lo ve en la app.');
end $$;

-- ══════════════ CONSULTA A OTRA ÁREA ══════════════
-- datos: proyecto, para (ventas | arquitectura | lider), texto
create or replace function _ia_armar_consulta(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pr proyectos; e text[] := '{}'; rol text := mi_rol()::text;
  v_para text := lower(btrim(coalesce(p->>'para', ''))); v_txt text := btrim(coalesce(p->>'texto', ''));
begin
  if rol is null or rol in ('lectura', 'pendiente') then
    raise exception 'Tu rol no envía consultas' using errcode = '42501';
  end if;
  r := _ia_resolver(p->>'proyecto');
  if r.pid is null then return _ia_no_encontrado(r.respuesta); end if;
  select * into pr from proyectos where id = r.pid;
  v_para := case when v_para in ('lider', 'líder', 'lider de operaciones', 'líder de operaciones', 'operaciones') then 'lider'
                 else v_para end;
  if v_para not in ('ventas', 'arquitectura', 'lider') then e := array_append(e, 'Decí para quién es: ventas, arquitectura o líder de operaciones');
  elsif v_para = rol then e := array_append(e, 'La consulta tiene que ir a otra área'); end if;
  if v_txt = '' then e := array_append(e, 'Falta el texto de la consulta'); end if;
  if cardinality(e) > 0 then return _ia_errores(e); end if;
  return jsonb_build_object('ok', true, 'pid', pr.id, 'fila', jsonb_build_object('para', v_para, 'texto', v_txt),
    'resumen', jsonb_build_object('que', 'Consulta', 'proyecto', pr.nombre,
      'para', case v_para when 'ventas' then 'Ventas' when 'arquitectura' then 'Arquitectura' else 'Líder de operaciones' end,
      'texto', v_txt));
end $$;

create or replace function ia_preparar_consulta(p_datos jsonb) returns jsonb
language sql stable security invoker set search_path = public as $$
  select _ia_preparado(_ia_armar_consulta(coalesce(p_datos, '{}')), 'consulta', 'enviar_consulta')
$$;

create or replace function ia_cargar_consulta(p_datos jsonb, p_codigo text) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare a jsonb := _ia_armar_consulta(coalesce(p_datos, '{}')); c jsonb := _ia_control_carga(a, 'consulta', p_codigo);
  f jsonb := a->'fila'; pid uuid := (a->>'pid')::uuid; nid uuid;
begin
  if c is not null then return c; end if;
  insert into consultas (proyecto_id, para, texto, es_error, de_id)
  values (pid, (f->>'para')::area, f->>'texto', false, auth.uid())
  returning id into nid;
  insert into ia_cargas (usuario_id, herramienta, proyecto_id, datos)
  values (auth.uid(), 'consulta', pid, jsonb_build_object('codigo', upper(btrim(p_codigo)), 'entrada', p_datos, 'id', nid));
  return jsonb_build_object('guardado', true, 'mensaje', 'Consulta enviada.');
end $$;

-- ══════════════ RESPONDER UNA CONSULTA ══════════════
-- datos: proyecto, respuesta, y si hay más de una consulta abierta para el usuario en esa obra: consulta (parte del texto)
-- Los avisos de cambio en la nota no se responden acá: se aprueban en la app ("El cliente aprobó el cambio").
create or replace function _ia_armar_respuesta(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare r record; pr proyectos; e text[] := '{}'; rol text := mi_rol()::text; ids uuid[]; cq consultas;
  v_resp text := btrim(coalesce(p->>'respuesta', '')); v_frag text := btrim(coalesce(p->>'consulta', ''));
begin
  if rol is null or rol in ('lectura', 'pendiente') then
    raise exception 'Tu rol no responde consultas' using errcode = '42501';
  end if;
  r := _ia_resolver(p->>'proyecto');
  if r.pid is null then return _ia_no_encontrado(r.respuesta); end if;
  select * into pr from proyectos where id = r.pid;
  select array_agg(c.id order by c.creado_en) into ids from consultas c
   where c.proyecto_id = pr.id and c.respuesta is null and c.texto not like '✏️ Cambio en la nota de pedido:%'
     and (rol in ('admin', 'lider') or c.para::text = rol)
     and (v_frag = '' or c.texto ilike _ia_patron(v_frag));
  if coalesce(cardinality(ids), 0) = 0 then
    return _ia_errores(array['No hay consultas sin responder para vos en "' || pr.nombre || '"'
      || case when v_frag <> '' then ' que digan "' || v_frag || '"' else '' end]);
  end if;
  if cardinality(ids) > 1 then
    return jsonb_build_object('ok', false, 'salida', jsonb_build_object(
      'mensaje', 'Hay varias consultas sin responder: preguntale al usuario cuál y volvé a preparar con parte de su texto en "consulta".',
      'consultas', (select jsonb_agg(jsonb_build_object('texto', c.texto, 'de', _ia_nombre(c.de_id), 'enviada', _ia_ts(c.creado_en))
                     order by c.creado_en) from consultas c where c.id = any (ids))));
  end if;
  select * into cq from consultas where id = ids[1];
  if v_resp = '' then e := array_append(e, 'Falta la respuesta'); end if;
  if cardinality(e) > 0 then return _ia_errores(e); end if;
  return jsonb_build_object('ok', true, 'pid', pr.id, 'fila', jsonb_build_object('consulta_id', cq.id, 'respuesta', v_resp),
    'resumen', jsonb_build_object('que', 'Respuesta a una consulta', 'proyecto', pr.nombre,
      'consulta', cq.texto, 'de', _ia_nombre(cq.de_id), 'respuesta', v_resp));
end $$;

create or replace function ia_preparar_respuesta(p_datos jsonb) returns jsonb
language sql stable security invoker set search_path = public as $$
  select _ia_preparado(_ia_armar_respuesta(coalesce(p_datos, '{}')), 'respuesta', 'responder_consulta')
$$;

create or replace function ia_cargar_respuesta(p_datos jsonb, p_codigo text) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare a jsonb := _ia_armar_respuesta(coalesce(p_datos, '{}')); c jsonb := _ia_control_carga(a, 'respuesta', p_codigo);
  f jsonb := a->'fila'; n int;
begin
  if c is not null then return c; end if;
  update consultas set respuesta = f->>'respuesta', respondida_por = auth.uid(), respondida_en = now()
   where id = (f->>'consulta_id')::uuid and respuesta is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No tenés permiso para responder esta consulta' using errcode = '42501'; end if;
  insert into ia_cargas (usuario_id, herramienta, proyecto_id, datos)
  values (auth.uid(), 'respuesta', (a->>'pid')::uuid,
          jsonb_build_object('codigo', upper(btrim(p_codigo)), 'entrada', p_datos, 'id', f->>'consulta_id'));
  return jsonb_build_object('guardado', true, 'mensaje', 'Respuesta enviada.');
end $$;

-- ══════════════ PERMISOS ══════════════
do $$ declare f text; begin
  foreach f in array array['_ia_codigo(jsonb)', '_ia_num(jsonb,text)', '_ia_preparado(jsonb,text,text)',
    '_ia_control_carga(jsonb,text,text)', '_ia_no_encontrado(jsonb)', '_ia_errores(text[])',
    '_ia_armar_parte(jsonb)', 'ia_preparar_parte(jsonb)', 'ia_cargar_parte(jsonb,text)',
    '_ia_armar_faltante(jsonb)', 'ia_preparar_faltante(jsonb)', 'ia_cargar_faltante(jsonb,text)',
    '_ia_armar_consulta(jsonb)', 'ia_preparar_consulta(jsonb)', 'ia_cargar_consulta(jsonb,text)',
    '_ia_armar_respuesta(jsonb)', 'ia_preparar_respuesta(jsonb)', 'ia_cargar_respuesta(jsonb,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
