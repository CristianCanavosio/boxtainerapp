-- 0055: el parte diario desde el asistente solo va a obras en ejecución, para todos los roles (revisión general 7/12/2026).
-- En la app el botón "Parte de hoy" aparece solo en obras en ejecución. En la 0054 el control era solo para el supervisor:
-- el líder o el administrador podían cargar desde Claude un parte en un proyecto de Ventas, Arquitectura o Por asignar,
-- y como el parte guarda estado y avance, ese proyecto quedaba "en-curso" sin haber empezado.
-- Cambia solo _ia_armar_parte (la usan ia_preparar_parte e ia_cargar_parte). No toca tablas ni datos.
-- Para volver atrás: correr de nuevo la función _ia_armar_parte de la 0054.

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
  -- 0055: para todos los roles, como en la app (antes el líder o el admin podían cargar un parte en una obra de Ventas
  -- o Por asignar, y el parte le cambiaba el estado a "en-curso" y el avance a un proyecto que no había empezado)
  if pr.etapa <> 'ejecucion' then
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
