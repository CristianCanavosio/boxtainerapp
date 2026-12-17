-- Verificar qué migraciones ya están corridas en Supabase.
-- Pegar todo en Supabase → SQL Editor → Run. Solo lee, no cambia nada.
-- Cada fila dice "✅ corrida" o "❌ FALTA". Las que falten se corren en orden desde supabase/migrations del repo.
-- Cada migración nueva agrega su fila acá, en el mismo PR (ver docs/migraciones.md).
select m.migracion, case when m.ok then '✅ corrida' else '❌ FALTA' end as estado, m.para_que
from (values
  ('0001', to_regclass('public.proyectos') is not null and to_regclass('public.perfiles') is not null, 'Esquema inicial y permisos por rol'),
  ('0002', exists(select 1 from information_schema.columns where table_schema='public' and table_name='perfiles' and column_name='email'), 'Correo en perfiles y actualización en vivo'),
  ('0003', exists(select 1 from pg_policies where schemaname='storage' and policyname='planos_arch_subir'), 'Ventas sube el croquis del cliente'),
  ('0004', to_regclass('public.costeos') is not null and to_regclass('public.lista_costos') is not null, 'Costeo solo para el administrador'),
  ('0005', to_regclass('public.precios_proveedor') is not null, 'Precios de proveedores'),
  ('0006', to_regclass('public.nota_versiones') is not null, 'Cambios en la nota confirmada (historial)'),
  ('0007', to_regclass('public.materiales_proyecto') is not null, 'Materiales por proyecto'),
  ('0008', exists(select 1 from pg_policies where schemaname='public' and policyname='costos_admin_ver'), 'Plata solo para el administrador'),
  ('0009', to_regclass('public.pedidos_carpinteria') is not null, 'Pedidos a carpinterías'),
  ('0010', coalesce((select pg_get_functiondef('public.reconfirmar_nota(uuid)'::regprocedure) like '%Cambio en la nota de pedido%'), false), 'Cerrar aviso de cambio al reconfirmar'),
  ('0011', exists(select 1 from information_schema.columns where table_schema='public' and table_name='proyectos' and column_name='empresa'), 'Empresas (sin esto no se guardan notas nuevas con empresa)'),
  ('0012', coalesce((select pg_get_functiondef('public.proteger_campos()'::regprocedure) like '%o al líder%'), false), 'Arquitectura opcional (botón Directo al líder)'),
  ('0013', to_regclass('public.recetas_tipologia') is not null
           and exists(select 1 from information_schema.columns where table_schema='public' and table_name='actualizaciones' and column_name='horas'), 'Parte diario con personas y horas, receta por tipología'),
  ('0014', to_regclass('public.sugerencias') is not null, 'Buzón de sugerencias'),
  ('0015', to_regclass('public.recursos') is not null, 'Pestaña Recursos (videos y guías)'),
  ('0016', exists(select 1 from information_schema.columns where table_schema='public' and table_name='actualizaciones' and column_name='fotos'), 'Fotos en el parte diario'),
  ('0017', exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='rol_app' and e.enumlabel='tecnico_aires'), 'Pedidos de aires y rol Técnico de aire'),
  ('0018', to_regclass('public.push_suscripciones') is not null, 'Avisos al celular con la app cerrada'),
  ('0019', to_regclass('public.stock_taller') is not null, 'Supervisor Company, órdenes de trabajo y stock de Utilbox'),
  ('0020', to_regclass('public.metas_indicadores') is not null, 'Metas de los indicadores de Reportes'),
  ('0021', to_regclass('public.posiciones_planta') is not null, 'Posiciones en planta P1 a P8'),
  ('0022', to_regclass('public.limites_aberturas') is not null, 'Limitaciones de aberturas en la nota de pedido'),
  ('0023', coalesce((select pg_get_functiondef('public.proteger_campos()'::regprocedure) like '%libres_sup%'), false), 'Supervisor y arquitectura solo cambian lo suyo; arquitectura puede devolver sin plano'),
  ('0024', to_regclass('public.oportunidades') is not null, 'CRM de ventas y rol Líder de ventas'),
  ('0025', to_regclass('public.cotizaciones') is not null and to_regclass('public.cot_equivalencias') is not null, 'Cotizador de ventas y maestro de insumos'),
  ('0026', coalesce((select pg_get_functiondef(f) like '%es de otro contacto%' from to_regprocedure('public.cot_guardar(uuid,uuid,text,jsonb,integer,text,numeric,text)') f where f is not null), false), 'Revisión del cotizador (contacto de la cotización y costos negativos)'),
  ('0027', to_regprocedure('public.cot_guardar_nota(uuid,uuid,jsonb,text,text,integer,text,numeric,text)') is not null, 'Precio en la nota de pedido (presupuesto → CRM → orden de compra)'),
  ('0028', exists(select 1 from information_schema.columns where table_schema='public' and table_name='cotizaciones' and column_name='entrada'), 'Insumos al instante en los presupuestos abiertos'),
  ('0029', exists(select 1 from cot_parametros where clave='mo_m2_referencia'), 'Mano de obra por m²'),
  ('0030', exists(select 1 from cot_insumos where codigo='INS-ELEC-M2'), 'Instalación eléctrica por m²'),
  ('0031', exists(select 1 from cot_insumos where codigo='INS-VENT-M2'), 'Ventanas por m² y vidrio DVH'),
  ('0032', coalesce((select pg_get_functiondef(f) like '%armado de%' from to_regprocedure('public._cot_calc_nota(jsonb,text,text,integer)') f where f is not null), false), 'Sin costos de armado'),
  ('0033', to_regclass('public.ajustes_app') is not null, 'Aprobación del administrador (presupuestos y órdenes de compra)'),
  ('0034', exists(select 1 from cot_equivalencias where clave='Revestimiento melamina 5.5'), 'Melamina unificada'),
  ('0035', exists(select 1 from information_schema.columns where table_schema='public' and table_name='proyectos' and column_name='numero_proyecto'), 'Número de proyecto del Supervisor Company'),
  ('0036', exists(select 1 from information_schema.columns where table_schema='public' and table_name='actualizaciones' and column_name='horas_extras'), 'Horas extras en el parte diario'),
  ('0037', to_regclass('public.correos_clientes') is not null, 'Mandar presupuesto u orden de compra por correo'),
  ('0038', exists(select 1 from cot_insumos where codigo='INS-BAST-M2'), 'Cotizador: lo mínimo por ambiente, bastidor, precio por m² de referencia'),
  ('0039', coalesce((select pg_get_functiondef(f) like '%se reabre%' from to_regprocedure('public.oc_aprobar_admin(uuid,boolean,text)') f where f is not null), false), 'Revisión 4: arreglos de la aprobación del administrador'),
  ('0040', exists(select 1 from cot_insumos where codigo='INS-LAVAM'), 'Lavamatic = ducha higiénica (no se cobra el lavamanos dos veces)'),
  ('0041', exists(select 1 from cot_equivalencias where clave='Baño') and to_regprocedure('public._cot_es_retirado(text)') is not null, 'Pulido del cotizador: baño, muros, hueco de ventana, insumos sacados'),
  ('0042', exists(select 1 from cot_equivalencias where clave='Pintura por m²'), 'Pintura por m²'),
  ('0043', not exists(select 1 from cot_equivalencias e, jsonb_array_elements(e.composicion) c join cot_insumos i on i.codigo = c->>'insumo' where e.clave ~* '^puerta exterior' and i.nombre ~* 'bastidor'), 'Puerta exterior sin bastidor'),
  ('0044', exists(select 1 from cot_insumos where codigo='INS-MO-M2'), 'Mano de obra USD 45 por m² (incluye la eléctrica)'),
  ('0045', exists(select 1 from cot_insumos where codigo='INS-MO-M2' and costo_usd = 80), 'Mano de obra USD 80 por m² (todo el taller)'),
  ('0046', exists(select 1 from cot_insumos where lower(nombre)='contenedor 20 dv ot'), 'Contenedor 40 HC (INS-095), open top y reefers con insumo (cargar precio)'),
  ('0047', exists(select 1 from information_schema.columns where table_schema='public' and table_name='proyectos' and column_name='qr_token'), 'QR del proyecto para la planta'),
  ('0048', coalesce((select pg_get_functiondef(f) like '%-- 0048%' from to_regprocedure('public._cot_calc_nota(jsonb,text,text,integer)') f where f is not null), false), 'Mano de obra: solo m² × USD 80'),
  ('0049', to_regclass('respaldo_0049.recetas_company') is not null, 'Company se costea desde la nota'),
  ('0050', not exists(select 1 from cot_equivalencias e where e.clave ~ '^Revestimiento (?!de techo ).+ \(baño/cocina\)$' and jsonb_array_length(e.composicion) > 0
             and not exists(select 1 from cot_equivalencias t where t.clave = 'Revestimiento de techo ' || lower(substring(e.clave from '^Revestimiento (.+) \(baño/cocina\)$')) || ' (baño/cocina)')), 'Techo de baño/cocina con el precio de la pared'),
  ('0051', coalesce((select pg_get_functiondef(f) like '%-- 0051%' from to_regprocedure('public._cot_calc_nota(jsonb,text,text,integer)') f where f is not null), false), 'Ventana Company por unidad'),
  ('0052', to_regprocedure('public.ia_costeo_proyecto(text)') is not null and to_regclass('public.ia_semaforo_pedidos') is not null, 'Asistente de IA: funciones ia_* de solo lectura'),
  ('0053', to_regprocedure('public.ia_cargar_nota(jsonb,text)') is not null and to_regclass('public.ia_cargas') is not null, 'Asistente de IA: nota de pedido como borrador'),
  ('0054', to_regprocedure('public.ia_cargar_respuesta(jsonb,text)') is not null, 'Asistente de IA: parte diario, faltante y consultas'),
  ('0055', coalesce((select pg_get_functiondef(f) like '%-- 0055%' from to_regprocedure('public._ia_armar_parte(jsonb)') f where f is not null), false), 'Asistente: parte diario solo en obras en ejecución'),
  ('0056', to_regprocedure('public.es_sup_company()') is not null and coalesce((select pg_get_functiondef(f) like '%-- 0056%' from to_regprocedure('public.oc_pedir_aprobacion(uuid,etapa_proy)') f where f is not null), false), 'El Supervisor Company carga notas de pedido'),
  ('0057', coalesce((select pg_get_functiondef(f) like '%-- 0057%' from to_regprocedure('public.reconfirmar_nota(uuid)') f where f is not null), false)
           and exists(select 1 from pg_policies where schemaname='public' and tablename='consultas' and policyname='cons_responder' and qual like '%es_sup_company%'), 'El Supervisor Company responde consultas para Ventas y reconfirma su nota'),
  ('0058', to_regprocedure('public.es_mi_taller(text)') is not null and to_regprocedure('public.cargar_stock_taller(jsonb,text)') is not null
           and not exists(select 1 from perfiles where rol::text='carp_madera'), 'Un solo rol: Supervisor Aberturas y Muebles (Utilbox)'),
  ('0059', exists(select 1 from cot_parametros where clave='margen_20') and coalesce((select pg_get_functiondef(f) like '%-- 0059%' from to_regprocedure('public._cot_calc_nota(jsonb,text,text,integer)') f where f is not null), false), 'Margen distinto para 20 y 40 pies'),
  ('0060', exists(select 1 from pg_constraint where conname='perdido_con_razon' and pg_get_constraintdef(oid) like '%competencia%')
           and coalesce((select pg_get_functiondef(f) like '%-- 0056 · 0060%' from to_regprocedure('public.oc_pedir_aprobacion(uuid,etapa_proy)') f where f is not null), false), 'Seguimiento de presupuestos y una sola aprobación'),
  ('0061', to_regprocedure('public._asignar_auto(uuid)') is not null
           and exists(select 1 from information_schema.columns where table_schema='public' and table_name='proyectos' and column_name='ordenes_auto')
           and exists(select 1 from pg_trigger where tgname='zz_asignar_al_llegar') and exists(select 1 from pg_trigger where tgname='zz_numerar_company'),
           'Asignación automática al confirmar y N° por defecto de los Company'),
  ('0062', exists(select 1 from cot_insumos where codigo='INS-MOB-COMPANY') and exists(select 1 from cot_equivalencias where clave='Mobiliario Company')
           and coalesce((select pg_get_functiondef(f) like '%-- 0062%' from to_regprocedure('public._cot_calc_nota(jsonb,text,text,integer)') f where f is not null), false),
           'Mobiliario Company (USD 2.500) en el Módulo habitable Company'),
  ('0063', exists(select 1 from cot_equivalencias where clave='Brazo hidráulico y antipánico') and exists(select 1 from cot_equivalencias where clave='Ménsula de aire acondicionado'),
           'Company: brazo hidráulico y antipánico, ménsula de aire'),
  ('0064', to_regclass('public.compras_pedidos') is not null and to_regclass('public.compras_presupuestos') is not null
           and to_regprocedure('public.compras_aprobar(uuid,uuid,text)') is not null
           and exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='rol_app' and e.enumlabel='panol')
           and exists(select 1 from storage.buckets where id='compras')
           and exists(select 1 from information_schema.columns where table_schema='public' and table_name='cot_insumos' and column_name='unidad_compra'),
           'Compras etapa 1: pedido del pañol, presupuestos y OC'),
  ('0065', to_regclass('public.compras_recepciones') is not null and to_regclass('public.compras_recepcion_items') is not null
           and to_regprocedure('public.compras_recibir(uuid,text,text,text,jsonb)') is not null
           and to_regprocedure('public.compras_recibir_sin_oc(text,text,text,text,uuid,text,jsonb)') is not null
           and exists(select 1 from information_schema.columns where table_schema='public' and table_name='compras_items' and column_name='codigo_flexxus'),
           'Compras etapa 2: recepción contra la OC y archivos para Flexxus')
) as m(migracion, ok, para_que)
order by 1;
