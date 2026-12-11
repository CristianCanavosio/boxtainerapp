-- 0060: seguimiento de presupuestos en lugar del CRM (pedido de Cristian 11/12/2026).
-- La mayoría de los clientes compra una sola vez: no hace falta un embudo de contactos. Cada presupuesto que se
-- guarda queda en una lista con estado (Enviado / En seguimiento / Aceptado / Perdido) y avisos para
-- recontactar a los 3 y 7 días. Se usan las mismas tablas del CRM (oportunidades y tareas_crm): no se borra nada.
--
-- Lo único que cambia en la base: los motivos de pérdida.
--   · Motivos nuevos: 'competencia' (se fue con otro) y 'no_responde' (no respondió más).
--   · Marcar un presupuesto como perdido es un toque: la explicación solo es obligatoria con el motivo "Otro".
-- Sin tablas temporales: se puede pegar entera en el editor SQL de Supabase. Se puede correr más de una vez.

alter table oportunidades drop constraint if exists perdido_con_razon;
alter table oportunidades add constraint perdido_con_razon check (
  etapa <> 'perdido'
  or (motivo in ('precio','plazo','producto','competencia','no_responde','otro')
      and (motivo <> 'otro' or length(trim(coalesce(motivo_detalle,''))) > 0))
);
comment on constraint perdido_con_razon on oportunidades is
  '0060: motivo de pérdida obligatorio (precio, plazo, producto, competencia, no_responde, otro); la explicación solo con "otro"';
