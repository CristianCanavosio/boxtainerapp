-- 0045: Mano de obra USD 80 por m² de piso, todo el taller (decisión de Cristian 30/11).
-- Un 20' de 15 m² da USD 1.200 de mano de obra. Correr después de la 0044.
-- En la app, el baño, la instalación sanitaria y la pintura por m² pasan a sumar como Materiales y las ventanas
-- como Terceros (carpintería), así la fila "Mano de obra" del costeo es solo m² × 80. Eso no necesita base.
-- Se puede cambiar después en Materiales y costos → Insumos → MANO DE OBRA POR M2.
-- Los presupuestos abiertos se recalculan solos; los aceptados conservan su precio. Se puede correr más de una vez.

update cot_insumos set costo_usd = 80, costo_actualizado_en = now(), fuente = 'manual'
where codigo = 'INS-MO-M2' and costo_usd is distinct from 80;

select _cot_recalcular_abiertas() as presupuestos_actualizados;

-- Para revisar: tiene que dar 80
select (_cot_costo_item('Mano de obra general')).costo as mano_de_obra_por_m2;
