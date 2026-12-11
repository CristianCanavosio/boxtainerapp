-- 0060: seguimiento de presupuestos en lugar del CRM (pedido de Cristian 11/12/2026).
-- La mayoría de los clientes compra una sola vez: no hace falta un embudo de contactos. Cada presupuesto que se
-- guarda queda en una lista con estado (Enviado / En seguimiento / Aceptado / Perdido) y avisos para
-- recontactar a los 3 y 7 días. Se usan las mismas tablas del CRM (oportunidades y tareas_crm): no se borra nada.
--
-- Qué cambia en la base:
--   1. Motivos de pérdida: nuevos 'competencia' (se fue con otro) y 'no_responde' (no respondió más). Marcar un
--      presupuesto como perdido es un toque: la explicación solo es obligatoria con el motivo "Otro".
--   2. Una sola aprobación del administrador: si la orden de compra sale de un presupuesto que ya aprobó y el precio
--      no cambió, pasa directo a Arquitectura o al líder (antes la volvía a aprobar). Si cambió, espera como siempre.
--      Cambian cot_controlar_aprobacion (copiada de la 0039) y oc_pedir_aprobacion (copiada de la 0056).
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.

alter table oportunidades drop constraint if exists perdido_con_razon;
alter table oportunidades add constraint perdido_con_razon check (
  etapa <> 'perdido'
  or (motivo in ('precio','plazo','producto','competencia','no_responde','otro')
      and (motivo <> 'otro' or length(trim(coalesce(motivo_detalle,''))) > 0))
);
comment on constraint perdido_con_razon on oportunidades is
  '0060: motivo de pérdida obligatorio (precio, plazo, producto, competencia, no_responde, otro); la explicación solo con "otro"';

-- ══════════════ 2. UNA SOLA APROBACIÓN ══════════════
create or replace function cot_controlar_aprobacion() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  adm boolean := _soy_admin();
  -- pg_trigger_depth() = 1: lo guardó una persona. Más profundo: lo recalculó la base porque cambió un costo.
  directo boolean := pg_trigger_depth() <= 1;
  cambio boolean;
begin
  if tg_op = 'UPDATE' and current_setting('app.aprobando', true) = '1' then return new; end if;
  -- las columnas de la aprobación las cambian solo las funciones de abajo
  if tg_op = 'UPDATE' and (new.aprobacion is distinct from old.aprobacion or new.aprob_precio is distinct from old.aprob_precio
       or new.aprob_comentario is distinct from old.aprob_comentario or new.aprob_por is distinct from old.aprob_por) then
    new.aprobacion := old.aprobacion; new.aprob_precio := old.aprob_precio; new.aprob_comentario := old.aprob_comentario;
    new.aprob_por := old.aprob_por; new.aprob_en := old.aprob_en; new.aprob_pedida_en := old.aprob_pedida_en;
  end if;
  if not aprobacion_admin_activa() then return new; end if;   -- apagado: como antes
  -- El precio de una orden de compra lo revisa el administrador junto con la orden de compra (oc_aprobar_admin):
  -- no espera además como presupuesto (antes le llegaba un aviso de "presupuesto para aprobar" por cada OC guardada).
  if new.origen = 'nota' and exists (select 1 from proyectos p where p.id = new.proyecto_id and _es_oc(p.ficha)) then
    -- 0060: si salió de un presupuesto que el administrador ya aprobó y sigue con el mismo precio y lo mismo
    -- (unidades y detalle), la aprobación se conserva: oc_pedir_aprobacion la usa para no pedirla dos veces.
    if tg_op = 'UPDATE' and old.aprobacion = 'aprobada' and new.precio_final is not distinct from old.aprob_precio
       and new.unidades is not distinct from old.unidades and new.detalle is not distinct from old.detalle then
      return new;
    end if;
    if tg_op = 'INSERT' or new.estado is distinct from old.estado or new.precio_final is distinct from old.precio_final then
      new.aprobacion := null; new.aprob_precio := null; new.aprob_por := null; new.aprob_en := null; new.aprob_pedida_en := null;
    end if;
    return new;
  end if;

  -- Enviar al cliente (cotizador por tipología). "Enviada" en una nota = el cliente aceptó (eso lo frena la orden de compra).
  if tg_op = 'UPDATE' and new.estado = 'enviada' and old.estado <> 'enviada' then
    if new.origen = 'tipologia' and coalesce(new.aprobacion, '') <> 'aprobada' and not adm then
      raise exception 'Este presupuesto espera la aprobación del administrador: todavía no se puede enviar al cliente' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.estado = 'enviada' then return new; end if;

  -- Sin precio todavía (espera al líder de ventas o lo rechazó): al administrador le llega después
  if new.estado not in ('lista','autorizada') then
    if tg_op = 'INSERT' or old.estado is distinct from new.estado then
      new.aprobacion := null; new.aprob_precio := null; new.aprob_por := null; new.aprob_en := null;
    end if;
    return new;
  end if;

  cambio := tg_op = 'INSERT' or old.estado not in ('lista','autorizada') or new.aprobacion is null
    or new.precio_final is distinct from old.precio_final or new.unidades is distinct from old.unidades
    or new.detalle is distinct from old.detalle or new.cambios is distinct from old.cambios or new.notas is distinct from old.notas;
  if not cambio then return new; end if;
  if adm and directo then
    new.aprobacion := 'aprobada'; new.aprob_precio := new.precio_final; new.aprob_por := auth.uid(); new.aprob_en := now();
    new.aprob_comentario := null;
  else
    new.aprobacion := 'pendiente'; new.aprob_precio := null; new.aprob_por := null; new.aprob_en := null;
    new.aprob_pedida_en := now();
    if tg_op = 'INSERT' or old.aprobacion is distinct from 'devuelta' then new.aprob_comentario := null; end if;
  end if;
  return new;
end $$;

create or replace function oc_pedir_aprobacion(p_id uuid, p_destino etapa_proy) returns boolean
language plpgsql security definer set search_path = public as $$
declare p proyectos; v cotizaciones; r text := (select rol::text from perfiles where id = auth.uid());
begin
  -- 0056 · 0060
  select * into p from proyectos where id = p_id for update;
  if not found or not (r in ('admin','lider') or (r = 'ventas' and (p.creado_por = auth.uid() or p.vendedor_id = auth.uid()))
                       or (es_sup_company() and p.creado_por = auth.uid())) then
    raise exception 'No encontré esa nota de pedido' using errcode = 'P0001';
  end if;
  if p_destino not in ('arquitectura','asignacion') then raise exception 'Destino inválido' using errcode = 'P0001'; end if;
  if not aprobacion_admin_activa() or r = 'admin' or not _es_oc(p.ficha) or p.etapa <> 'ventas' or p.aprob_oc = 'aprobada' then
    return false;
  end if;
  -- 0060: viene de un presupuesto que el administrador ya aprobó y el precio no cambió: no se aprueba dos veces.
  -- Queda aprobada sola y la app la pasa a Arquitectura o al líder como siempre.
  select * into v from cotizaciones c where c.proyecto_id = p_id and c.origen = 'nota' order by c.creado_en desc limit 1;
  if found and v.aprobacion = 'aprobada' and v.aprob_precio is not null and v.precio_final = v.aprob_precio then
    perform set_config('app.aprobando', '1', true);
    update proyectos set aprob_oc = 'aprobada', aprob_oc_destino = p_destino, aprob_oc_pedida_en = now(),
      aprob_oc_por = v.aprob_por, aprob_oc_en = now(), aprob_oc_comentario = 'Aprobada con el presupuesto (mismo precio)'
    where id = p_id;
    perform set_config('app.aprobando', '', true);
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
