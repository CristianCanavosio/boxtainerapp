-- 0067: un presupuesto devuelto por el administrador sale de "Para aprobar" y no vuelve solo (pedido de Cristian 29/12/2026).
-- Antes: al tocar "Devolver" salía de la bandeja, pero cualquier cambio de un costo (un insumo, un parámetro, una
-- equivalencia, o una migración que recalcula) recalculaba los presupuestos abiertos (_cot_recalcular_abiertas) y el
-- devuelto volvía a quedar "esperando aprobación", sin que el vendedor lo hubiera corregido.
-- Ahora: el devuelto queda devuelto hasta que el vendedor (o el líder de ventas) lo guarda de nuevo; ahí vuelve a
-- "Para aprobar" como siempre. Si lo guarda el propio administrador, queda aprobado como siempre.
-- Solo cambia cot_controlar_aprobacion (igual que en la 0060 salvo el bloque marcado 0067).
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.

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
  -- 0067: devuelto por el administrador → sigue devuelto hasta que una persona lo guarde de nuevo. Un recálculo de la
  -- base (cambió un costo: pg_trigger_depth > 1, o una migración desde el editor SQL, sin usuario) no lo vuelve a mandar.
  if tg_op = 'UPDATE' and old.aprobacion = 'devuelta' and (not directo or auth.uid() is null) then
    return new;
  end if;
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
revoke all on function cot_controlar_aprobacion() from public, anon, authenticated;

-- Los que ya volvieron a "esperando" por un recálculo no se distinguen de los que el vendedor guardó de nuevo:
-- si aparece alguno así en Para aprobar, devolvelo otra vez y ya no vuelve solo.

-- Comprobación: debe devolver corrida_0067 = true
select pg_get_functiondef('public.cot_controlar_aprobacion()'::regprocedure) like '%-- 0067%' as corrida_0067;
