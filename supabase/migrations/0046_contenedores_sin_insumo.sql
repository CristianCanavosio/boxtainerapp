-- 0046: Contenedores que la nota ofrece y no tenían insumo (Cristian 30/11: "el 40 HC no toma el costo").
-- El cotizador de mayo solo traía 20 DV (INS-027), 40 ST (INS-028) y 10 pies. El 40 HC, los open top y los reefers
-- no tenían insumo, así que la nota no encontraba precio.
-- Se crean los insumos que faltan, SIN COSTO. Cargá el precio en Materiales y costos → Insumos → grupo Contenedor
-- (o con el link "sin costo"). Llevan el mismo nombre que manda la nota, así que se emparejan solos.
-- Si ya existe un insumo con ese nombre, no se toca. Se puede correr más de una vez.
insert into cot_insumos (codigo, nombre, rubro, unidad, costo_usd, para_vendedor, fuente, costo_actualizado_en)
select v.codigo, v.nombre, 'Contenedor', 'C/U', null, false, 'manual', now()
from (values
  ('INS-CONT-40HC',     'CONTENEDOR 40 HC'),
  ('INS-CONT-40HC-OT',  'CONTENEDOR 40 HC OT'),
  ('INS-CONT-20DV-OT',  'CONTENEDOR 20 DV OT'),
  ('INS-CONT-20DV-RCM', 'CONTENEDOR 20 DV REEFER CON MOTOR'),
  ('INS-CONT-20DV-RSM', 'CONTENEDOR 20 DV REEFER SIN MOTOR'),
  ('INS-CONT-40ST-RCM', 'CONTENEDOR 40 ST REEFER CON MOTOR'),
  ('INS-CONT-40ST-RSM', 'CONTENEDOR 40 ST REEFER SIN MOTOR'),
  ('INS-CONT-40HC-RCM', 'CONTENEDOR 40 HC REEFER CON MOTOR'),
  ('INS-CONT-40HC-RSM', 'CONTENEDOR 40 HC REEFER SIN MOTOR')
) as v(codigo, nombre)
where not exists (select 1 from cot_insumos i where i.codigo = v.codigo or lower(trim(i.nombre)) = lower(v.nombre));

-- activos (si alguno estaba desactivado con ese nombre, se reactiva)
update cot_insumos set activo = true where lower(trim(nombre)) ~ '^contenedor (40 hc|20 dv ot|40 hc ot|(20 dv|40 st|40 hc) reefer (con|sin) motor)$' and not activo;

-- Para revisar: los contenedores y su costo (los vacíos hay que cargarlos)
select codigo, nombre, costo_usd from cot_insumos where nombre ~* '^contenedor' order by nombre;
