-- 0057: completa la 0056. El Supervisor Company, en las notas de pedido que cargó él (revisión general 8, 9/12/2026):
--   · responde las consultas dirigidas a Ventas (por ejemplo las de arquitectura, o el aviso automático
--     "✏️ Cambio en la nota de pedido" cuando el líder corrige la nota). Antes nadie de ventas las veía;
--   · toca "El cliente aprobó el cambio" después de una corrección del líder o del admin (reconfirmar_nota).
-- Un supervisor que no es Company queda igual. Ventas, líder, admin y arquitectura, igual que antes.
-- Necesita la 0010 y la 0056. Se puede correr más de una vez.

-- ══════════════ RESPONDER CONSULTAS PARA VENTAS ══════════════
-- Igual que en la 0001, más el Supervisor Company en sus notas.
drop policy if exists cons_responder on consultas;
create policy cons_responder on consultas for update using (
  puede_ver_id(proyecto_id) and (es_op() or mi_rol()::text = para::text
    -- 0057
    or (para::text = 'ventas' and es_sup_company()
        and exists (select 1 from proyectos p where p.id = proyecto_id and p.creado_por = auth.uid()))));

-- ══════════════ "EL CLIENTE APROBÓ EL CAMBIO" ══════════════
-- Igual que en la 0010, más el Supervisor Company en sus notas.
create or replace function reconfirmar_nota(pid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  -- 0057
  if not ((mi_rol() in ('ventas','admin') and puede_ver_id(pid))
          or (es_sup_company() and exists (select 1 from proyectos where id = pid and creado_por = auth.uid()))) then
    raise exception 'Solo ventas o el administrador reconfirman la nota con el cliente' using errcode = 'P0001';
  end if;
  if nota_pendiente(pid) then
    perform registrar_version_nota(pid, 'reconfirmada', (select ficha from proyectos where id = pid));
  end if;
  update consultas set respuesta = '✅ El cliente aprobó el cambio', respondida_por = auth.uid(), respondida_en = now()
  where proyecto_id = pid and respuesta is null and texto like '✏️ Cambio en la nota de pedido:%';
end $$;
revoke all on function reconfirmar_nota(uuid) from public, anon;
grant execute on function reconfirmar_nota(uuid) to authenticated;

-- Comprobación: debe devolver corrida_0057 = true
select pg_get_functiondef('public.reconfirmar_nota(uuid)'::regprocedure) like '%-- 0057%'
   and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'consultas'
               and policyname = 'cons_responder' and qual like '%es_sup_company%') as corrida_0057;
