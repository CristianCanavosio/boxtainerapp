-- 0053: el asistente de IA (Claude) carga notas de pedido como BORRADOR en Ventas (etapa 2, pedido de Cristian 7/12/2026).
--
-- Cómo funciona:
--   1. ia_preparar_nota(datos)  → NO guarda nada. Arma la nota, devuelve un resumen, lo que falta completar en la app
--                                 y un código de confirmación. Claude le muestra el resumen al usuario y le pregunta.
--   2. ia_cargar_nota(datos, código) → solo si el usuario dijo que sí. Vuelve a armar la nota con los mismos datos y
--                                 exige el mismo código (si cambió algo, hay que volver a preparar). La guarda como
--                                 borrador en Ventas, igual que el botón "Guardar borrador" de la app.
--   Después el vendedor la abre en la app, completa lo que falte (distribución, terminaciones, aberturas, instalaciones,
--   valor de venta, confirmación del cliente) y la envía. Las reglas de la nota (plazo, correo, aprobación del admin,
--   precio) se siguen aplicando en la app: acá no se duplican.
--
-- Seguridad: todo es SECURITY INVOKER (corre con el permiso del usuario conectado, Row Level Security de siempre:
-- solo admin, líder y ventas crean proyectos, y quedan a su nombre). Cada carga queda registrada en ia_cargas.
-- No cambia ninguna tabla ni función existente: solo agrega ia_cargas y estas funciones.
-- Para apagarlo: tools/apagar-asistente.sql (borra también esto).

-- ══════════════ REGISTRO DE LO QUE CARGA EL ASISTENTE ══════════════
create table if not exists ia_cargas (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references perfiles default auth.uid(),
  herramienta text not null,
  proyecto_id uuid references proyectos on delete set null,
  datos jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now()
);
create index if not exists ia_cargas_usuario on ia_cargas (usuario_id);
alter table ia_cargas enable row level security;
drop policy if exists ia_cargas_crear on ia_cargas;
create policy ia_cargas_crear on ia_cargas for insert with check (usuario_id = auth.uid());
drop policy if exists ia_cargas_ver on ia_cargas;
create policy ia_cargas_ver on ia_cargas for select using (usuario_id = auth.uid() or mi_rol() = 'admin');
revoke all on ia_cargas from public, anon;
grant select, insert on ia_cargas to authenticated;

-- ══════════════ ARMAR LA NOTA (sin guardar) ══════════════
-- Devuelve {ficha, nombre, tipo, cliente, empresa, entrega, observaciones, errores[], avisos[], codigo}.
-- Los productos y medidas son los mismos de web/nota.js (PROD_MOD, CONT, MED, PROD_CORTE).
create or replace function _ia_armar_nota(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  prod_mod text[] := array['Módulo habitable','Módulo habitable Company','Oficina','Oficina Company','Matera Company',
                           'Garita de seguridad Company','Sanitario','Pañol','Showroom'];
  cont jsonb := '{
    "Cortado 20 DV parte trasera":{"prod":"Contenedor cortado","tam":"20 DV","lado":"Parte trasera"},
    "Cortado 20 DV puerta original":{"prod":"Contenedor cortado","tam":"20 DV","lado":"Puertas originales"},
    "Cortado 40 HC parte trasera":{"prod":"Contenedor cortado","tam":"40 HC","lado":"Parte trasera"},
    "Cortado 40 HC puerta original":{"prod":"Contenedor cortado","tam":"40 HC","lado":"Puertas originales"},
    "Cortado 20 (3mts)":{"prod":"Contenedor cortado","tam":"20 DV","corte":"300"},
    "Cortado 40 DV PT":{"prod":"Contenedor cortado","tam":"40 ST","lado":"Parte trasera"},
    "Cortado 40 DV PO":{"prod":"Contenedor cortado","tam":"40 ST","lado":"Puertas originales"},
    "Contenedor 20 DV":{"prod":"Contenedor","tam":"20 DV","ot":false},
    "Contenedor 20 DV OT":{"prod":"Contenedor","tam":"20 DV","ot":true},
    "Contenedor 40 HC":{"prod":"Contenedor","tam":"40 HC","ot":false},
    "Contenedor 40 HC OT":{"prod":"Contenedor","tam":"40 HC","ot":true},
    "Contenedor reefers":{"prod":"Reefer"}}'::jsonb;
  med jsonb := '{"20 DV":[606,244,259],"40 ST":[1219,244,259],"40 HC":[1219,244,290]}'::jsonb;
  empresas text[] := array['LT1 SAS','Boxtainers Argentina SAS','Refeer Containers SA','Total Containers SA','Utilbox SAS'];
  e text[] := '{}'; a text[] := '{}';
  producto text := btrim(coalesce(p->>'producto', ''));
  v_prod text; v_cont text := ''; v_tam text; v_lado text := ''; v_corte text := ''; v_ot boolean := false;
  v_motor text := coalesce(p->>'motor', ''); v_sol text := coalesce(nullif(p->>'tipo_solicitud', ''), 'Presupuesto');
  v_cli text := btrim(coalesce(p->>'cliente', '')); v_emp text := nullif(btrim(coalesce(p->>'empresa', '')), '');
  v_u int; v_fecha date; minimo int; v_arq text; c jsonb; f jsonb; nombre text; tipo text; obs text;
begin
  if v_cli = '' then e := array_append(e, 'Falta el nombre del cliente'); end if;
  if v_sol not in ('Presupuesto', 'Orden de compra confirmada') then
    e := array_append(e, 'El tipo de solicitud tiene que ser "Presupuesto" u "Orden de compra confirmada"');
  end if;
  if v_emp is null then
    v_emp := (select empresa from perfiles where id = auth.uid());
  end if;
  if v_emp is not null and not (v_emp = any (empresas)) then
    e := array_append(e, ('La empresa tiene que ser una de: ' || array_to_string(empresas, ', ')));
  end if;
  if v_emp is null then a := array_append(a, 'Elegir la empresa que vende'); end if;

  -- producto: uno de "¿Qué se fabrica?" o una opción de contenedor
  if producto = '' then
    e := array_append(e, 'Falta el producto');
  elsif producto = any (prod_mod) then
    v_prod := producto;
  elsif cont ? producto then
    c := cont->producto; v_cont := producto; v_prod := c->>'prod';
    v_ot := coalesce((c->>'ot')::boolean, false); v_lado := coalesce(c->>'lado', ''); v_corte := coalesce(c->>'corte', '');
    v_tam := c->>'tam';
  else
    e := array_append(e, ('Producto no válido. Opciones: ' || array_to_string(prod_mod, ', ') || ', '
               || (select string_agg(k, ', ') from jsonb_object_keys(cont) k)));
  end if;

  -- tamaño: si el producto no lo fija, lo que dijo el usuario (40 DV se guarda como 40 ST, igual que la app)
  if v_tam is null then
    v_tam := case upper(replace(coalesce(p->>'tamano', ''), ' ', ''))
               when '20DV' then '20 DV' when '20' then '20 DV' when '40DV' then '40 ST' when '40ST' then '40 ST'
               when '40HC' then '40 HC' else null end;
    if coalesce(p->>'tamano', '') <> '' and v_tam is null then e := array_append(e, 'El tamaño tiene que ser 20 DV, 40 DV o 40 HC'); end if;
  end if;
  if v_prod = 'Garita de seguridad Company' then v_tam := '20 DV'; v_corte := '300'; end if;
  if v_prod is not null and v_tam is null and v_prod <> 'Reefer' then a := array_append(a, 'Elegir el tamaño (20 DV, 40 DV o 40 HC)'); end if;
  if v_prod = 'Reefer' then
    if v_tam is null then a := array_append(a, 'Elegir el tamaño del reefer'); end if;
    if v_motor not in ('Con motor', 'Sin motor') then
      if v_motor <> '' then e := array_append(e, 'El motor tiene que ser "Con motor" o "Sin motor"'); end if;
      v_motor := ''; a := array_append(a, 'Indicar si el reefer es con o sin motor');
    end if;
  else
    v_motor := '';
  end if;
  if v_prod = 'Contenedor cortado' then
    if v_lado = '' then
      v_lado := coalesce(nullif(p->>'lado_que_se_conserva', ''), '');
      if v_lado not in ('', 'Parte trasera', 'Puertas originales') then
        e := array_append(e, 'El lado que se conserva tiene que ser "Parte trasera" o "Puertas originales"'); v_lado := '';
      end if;
      if v_lado = '' then a := array_append(a, 'Elegir qué lado se conserva del contenedor cortado'); end if;
    end if;
    if v_corte = '' then
      v_corte := coalesce(nullif(p->>'largo_corte_cm', ''), '');
      if v_corte <> '' and (v_corte !~ '^\d+$' or v_tam is null or v_corte::int >= (med->v_tam->>0)::int) then
        e := array_append(e, 'El largo final del corte tiene que ser un número en cm, menor que el largo del contenedor'); v_corte := '';
      end if;
      if v_corte = '' then a := array_append(a, 'Poner el largo final del corte'); end if;
    end if;
  end if;

  -- unidades
  begin v_u := coalesce(nullif(p->>'unidades', '')::int, 1);
  exception when others then v_u := null; end;
  if v_u is null or v_u < 1 or v_u > 200 then e := array_append(e, 'Las unidades tienen que ser un número entero entre 1 y 200'); v_u := 1; end if;

  -- fecha de entrega: plazo mínimo 5 días corridos Company y 15 el resto (web/nota.js). En el borrador es un aviso:
  -- la app no deja enviarla hasta corregirla.
  begin v_fecha := nullif(p->>'fecha_entrega', '')::date;
  exception when others then e := array_append(e, 'La fecha de entrega tiene que tener el formato AAAA-MM-DD'); v_fecha := null; end;
  if v_fecha is null then
    a := array_append(a, 'Poner la fecha de entrega');
  else
    minimo := case when coalesce(v_prod, '') ~ 'Company$' then 5 else 15 end;
    if v_fecha < current_date + minimo then
      a := array_append(a, format('La entrega de %s es como mínimo a %s días: desde el %s. La app no deja enviarla con esta fecha',
                       coalesce(v_prod, 'este producto'), minimo, to_char(current_date + minimo, 'DD/MM/YYYY')));
    end if;
  end if;

  if coalesce(btrim(p->>'telefono'), '') = '' then a := array_append(a, 'Falta el teléfono del cliente'); end if;
  if coalesce(btrim(p->>'correo'), '') = '' then a := array_append(a, 'Falta el correo del cliente');
  elsif btrim(p->>'correo') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then e := array_append(e, 'Revisá el correo del cliente');
  end if;
  if coalesce(btrim(p->>'direccion'), '') = '' then a := array_append(a, 'Falta la dirección de entrega'); end if;
  a := array_append(a, 'Verificar la dirección en el mapa');
  if v_prod is not null and v_prod not in ('Contenedor', 'Reefer') then
    a := array_append(a, 'Completar distribución, terminaciones, aberturas e instalaciones (lo que contó el cliente queda en las notas del proyecto)');
  end if;
  if v_sol = 'Orden de compra confirmada' then a := array_append(a, 'Poner el valor de venta y marcar que el cliente revisó el pedido'); end if;
  v_arq := case when coalesce((p->>'necesita_arquitectura')::boolean, true) then 'Sí' else 'No' end;

  f := jsonb_build_object('v', 2, 'origen', 'asistente', 'empresa', coalesce(v_emp, ''), 'sol', v_sol, 'arq', v_arq,
    'cli', v_cli, 'tel', btrim(coalesce(p->>'telefono', '')), 'mail', btrim(coalesce(p->>'correo', '')),
    'cuit', btrim(coalesce(p->>'cuit', '')), 'loc', btrim(coalesce(p->>'direccion', '')), 'mapsOk', false,
    'fecha', coalesce(v_fecha::text, ''), 'unidades', v_u, 'prod', coalesce(v_prod, ''), 'cont', v_cont, 'ot', v_ot,
    'tam', coalesce(v_tam, ''), 'motor', v_motor, 'lado', v_lado, 'corte', v_corte,
    'largo', coalesce(med->v_tam->0, '""'), 'ancho', coalesce(med->v_tam->1, '""'), 'alto', coalesce(med->v_tam->2, '""'));

  -- nombre y tipo, igual que nombreSugerido y tipoTrabajo de web/nota.js
  nombre := case when v_u > 1 then v_u || ' × ' else '' end
         || case when v_cont <> '' then v_cont || case when v_cont = 'Contenedor reefers' and v_tam is not null then ' ' || v_tam else '' end
                 else concat_ws(' ', coalesce(v_prod, 'Pedido'), v_tam) end
         || case when v_cli <> '' then ' — ' || v_cli else '' end;
  tipo := case when v_prod = 'Contenedor' then 'Contenedor ' || case when v_tam ~ '^40' then '40' else '20' end || ' pies'
               when v_prod = 'Reefer' then 'Reefer' when v_prod = 'Contenedor cortado' then 'Modificación contenedor'
               when v_prod is not null and v_prod <> 'Módulo habitable' then v_prod else 'Módulo habitable' end;
  obs := nullif(btrim(coalesce(p->>'detalle', '')), '');
  if obs is not null then obs := 'Pedido tomado por el asistente (pasarlo a la nota): ' || obs; end if;

  return jsonb_build_object('ficha', f, 'nombre', nombre, 'tipo', tipo, 'cliente', coalesce(nullif(v_cli, ''), 'Sin nombre'),
    'empresa', v_emp, 'entrega', v_fecha, 'observaciones', obs, 'errores', to_jsonb(e), 'avisos', to_jsonb(a),
    'codigo', upper(left(md5(coalesce(auth.uid()::text, '') || f::text || coalesce(obs, '') || current_date::text), 6)));
end $$;

-- ══════════════ 1. PREPARAR (no guarda) ══════════════
create or replace function ia_preparar_nota(p_datos jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare n jsonb := _ia_armar_nota(coalesce(p_datos, '{}'::jsonb)); f jsonb := n->'ficha';
begin
  if coalesce(mi_rol()::text, '') not in ('admin', 'lider', 'ventas') then
    raise exception 'Tu rol no carga notas de pedido' using errcode = '42501';
  end if;
  if jsonb_array_length(n->'errores') > 0 then
    return jsonb_build_object('se_puede_cargar', false, 'errores', n->'errores',
      'mensaje', 'Corregí esto y volvé a preparar la nota. Todavía no se guardó nada.');
  end if;
  return jsonb_build_object('se_puede_cargar', true,
    'resumen', jsonb_strip_nulls(jsonb_build_object(
      'proyecto', n->>'nombre', 'tipo_de_solicitud', f->>'sol', 'empresa', n->>'empresa', 'cliente', f->>'cli',
      'telefono', nullif(f->>'tel', ''), 'correo', nullif(f->>'mail', ''), 'cuit', nullif(f->>'cuit', ''),
      'direccion', nullif(f->>'loc', ''), 'fecha_de_entrega', to_char((n->>'entrega')::date, 'DD/MM/YYYY'),
      'producto', coalesce(nullif(f->>'cont', ''), f->>'prod'),
      'tamano', case f->>'tam' when '40 ST' then '40 DV' else nullif(f->>'tam', '') end,
      'unidades', (f->>'unidades')::int, 'motor', nullif(f->>'motor', ''), 'se_conserva', nullif(f->>'lado', ''),
      'largo_final_corte_cm', nullif(f->>'corte', ''), 'necesita_arquitectura', f->>'arq',
      'notas_del_pedido', n->>'observaciones',
      'queda_como', 'Borrador en Ventas, a nombre de ' || coalesce(_ia_nombre(auth.uid()), 'quien la carga'))),
    'falta_completar_en_la_app', n->'avisos',
    'codigo_confirmacion', n->>'codigo',
    'mensaje', 'Todavía no se guardó nada. Mostrale este resumen al usuario y preguntale si la carga. Solo si dice que sí, '
               || 'llamá a cargar_nota_de_pedido con los mismos datos y este código.');
end $$;

-- ══════════════ 2. CARGAR (solo con el sí del usuario) ══════════════
create or replace function ia_cargar_nota(p_datos jsonb, p_codigo text) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare n jsonb := _ia_armar_nota(coalesce(p_datos, '{}'::jsonb)); yo uuid := auth.uid(); r text := mi_rol()::text; pid uuid;
begin
  if yo is null or coalesce(r, '') not in ('admin', 'lider', 'ventas') then
    raise exception 'Tu rol no carga notas de pedido' using errcode = '42501';
  end if;
  if jsonb_array_length(n->'errores') > 0 then
    return jsonb_build_object('guardada', false, 'errores', n->'errores', 'mensaje', 'No se guardó nada.');
  end if;
  if upper(btrim(coalesce(p_codigo, ''))) <> n->>'codigo' then
    return jsonb_build_object('guardada', false,
      'mensaje', 'No se guardó nada: los datos cambiaron desde el resumen (o es de otro día). Volvé a preparar la nota y mostrale el resumen nuevo al usuario.');
  end if;
  -- una misma nota no se carga dos veces (por ejemplo, si se repite el pedido)
  if exists (select 1 from ia_cargas where usuario_id = yo and herramienta = 'nota_de_pedido'
             and datos->>'codigo' = n->>'codigo' and creado_en > now() - interval '1 day' and proyecto_id is not null) then
    return jsonb_build_object('guardada', false, 'mensaje', 'Esta nota ya se cargó hoy: no la cargo de nuevo.',
      'proyecto', (select p.nombre from ia_cargas c join proyectos p on p.id = c.proyecto_id where c.usuario_id = yo
                   and c.herramienta = 'nota_de_pedido' and c.datos->>'codigo' = n->>'codigo' order by c.creado_en desc limit 1));
  end if;

  insert into proyectos (nombre, cliente, empresa, tipo, etapa, estado, avance, creado_por, vendedor_id, vendedor,
                         entrega, prioridad, observaciones, ficha)
  values (n->>'nombre', n->>'cliente', n->>'empresa', n->>'tipo', 'ventas', 'presupuesto', 0, yo,
          case when r = 'ventas' then yo end, _ia_nombre(yo), (n->>'entrega')::date, 'normal', n->>'observaciones', n->'ficha')
  returning id into pid;
  insert into recorrido (proyecto_id, a_etapa, detalle, autor_id)
  values (pid, 'ventas', coalesce(_ia_nombre(yo), '') || ' (borrador cargado desde el asistente)', yo);
  insert into ia_cargas (usuario_id, herramienta, proyecto_id, datos)
  values (yo, 'nota_de_pedido', pid, jsonb_build_object('codigo', n->>'codigo', 'entrada', p_datos));

  return jsonb_build_object('guardada', true, 'proyecto', n->>'nombre', 'id', pid,
    'falta_completar_en_la_app', n->'avisos',
    'mensaje', 'Quedó como borrador en Ventas. Abrila en la app (Ventas → el proyecto → Nota de pedido), completá lo que falta y enviala.');
end $$;

revoke all on function _ia_armar_nota(jsonb) from public, anon;
revoke all on function ia_preparar_nota(jsonb) from public, anon;
revoke all on function ia_cargar_nota(jsonb, text) from public, anon;
grant execute on function _ia_armar_nota(jsonb) to authenticated;
grant execute on function ia_preparar_nota(jsonb) to authenticated;
grant execute on function ia_cargar_nota(jsonb, text) to authenticated;
