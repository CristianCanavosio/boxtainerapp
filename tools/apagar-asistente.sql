-- APAGAR EL ASISTENTE DE IA (deshace la 0052). Solo borra las funciones ia_* y la vista del semáforo.
-- No toca ninguna tabla ni dato: la app sigue igual. Correr en el SQL Editor de la base que corresponda.
-- No es una migración numerada a propósito: se usa solo si hay que apagarlo.
-- Para volver a prenderlo: correr de nuevo supabase/migrations/0052_asistente_ia.sql, 0053_asistente_nota_borrador.sql y 0054_asistente_cargas_rapidas.sql.
-- 0054 (cargas rápidas)
drop function if exists ia_cargar_respuesta(jsonb, text);
drop function if exists ia_preparar_respuesta(jsonb);
drop function if exists _ia_armar_respuesta(jsonb);
drop function if exists ia_cargar_consulta(jsonb, text);
drop function if exists ia_preparar_consulta(jsonb);
drop function if exists _ia_armar_consulta(jsonb);
drop function if exists ia_cargar_faltante(jsonb, text);
drop function if exists ia_preparar_faltante(jsonb);
drop function if exists _ia_armar_faltante(jsonb);
drop function if exists ia_cargar_parte(jsonb, text);
drop function if exists ia_preparar_parte(jsonb);
drop function if exists _ia_armar_parte(jsonb);
drop function if exists _ia_errores(text[]);
drop function if exists _ia_no_encontrado(jsonb);
drop function if exists _ia_control_carga(jsonb, text, text);
drop function if exists _ia_preparado(jsonb, text, text);
drop function if exists _ia_num(jsonb, text);
drop function if exists _ia_codigo(jsonb);
-- 0053 (cargas): las funciones; la tabla ia_cargas (registro de lo que cargó el asistente) se deja para no perder el historial
drop function if exists ia_cargar_nota(jsonb, text);
drop function if exists ia_preparar_nota(jsonb);
drop function if exists _ia_armar_nota(jsonb);
-- 0052 (consultas)
drop function if exists ia_quien_soy();
drop function if exists ia_resumen_operativo();
drop function if exists ia_buscar_proyectos(text, text, text, text, int);
drop function if exists ia_ver_proyecto(text);
drop function if exists ia_partes_diarios(text, date, date);
drop function if exists ia_desvios_materiales(text);
drop function if exists ia_pedidos_proveedores(text, boolean);
drop function if exists ia_faltantes_y_consultas(text, boolean);
drop function if exists ia_embudo_ventas(text, text, boolean);
drop function if exists ia_costeo_proyecto(text);
drop view if exists ia_semaforo_pedidos;
drop function if exists _ia_resolver(text);
drop function if exists _ia_costo_unitario(text);
drop function if exists _ia_avance_esperado(date, date);
drop function if exists _ia_ve_precio();
drop function if exists _ia_ve_plata();
drop function if exists _ia_nombre(uuid);
drop function if exists _ia_patron(text);
drop function if exists _ia_fmt_horas(numeric);
drop function if exists _ia_ts(timestamptz);
drop function if exists _ia_hoy();

-- Comprobación: debe devolver 0
select count(*) as funciones_ia_que_quedan from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and (p.proname like 'ia\_%' or p.proname like '\_ia\_%');
