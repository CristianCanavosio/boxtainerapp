# BoxTainer Gestión Pro

App móvil de gestión de proyectos de BoxTainer Argentina SAS: ventas carga la nota de pedido (asistente de 7 pasos con dibujo del contenedor y PDF para el cliente), arquitectura sube el plano, el líder de operaciones asigna supervisor, fechas y presupuesto, y cada supervisor ve solo sus proyectos y carga avance, gastos, faltantes y consultas.

## Estructura

- `supabase/migrations/` — esquema de la base y permisos por rol (Row Level Security). Los permisos se aplican en la base, no solo en la app.
- `web/` — la app (HTML + JavaScript, sin compilación). `web/config.js` tiene la URL del proyecto y la clave pública (publishable/anon). Nunca poner ahí la `service_role`.

## Roles

| Rol | Ve | Puede |
| --- | --- | --- |
| Ventas | Sus proyectos (sin costos) | Cargar pedido y ficha técnica, enviar a arquitectura, responder consultas |
| Arquitectura | Proyectos en su etapa y los que planificó (sin costos) | Subir planos, verificar contra la ficha, enviar al líder |
| Líder de operaciones | Todo, sin plata | Asignar supervisor y fechas, validar stock de materiales, pedir aberturas y colocación de aires, resolver faltantes |
| Supervisor | Solo sus proyectos asignados, sin plata | Parte diario (avance, personas, horas, fotos), materiales usados, faltantes, reportar errores, consultas |
| Administrador | Todo, incluida la plata (costos, costeo, márgenes, presupuesto de obra) | Lo mismo que el líder y asignar roles |
| Solo lectura | Todo | Nada |
| Carpintería de aluminio / de madera | Solo los pedidos que le mandaron y los planos de esos proyectos (sin precios ni el resto del proyecto) | Aceptar con fecha, rechazar con motivo, correr la fecha, marcar en fabricación y listo |
| Técnico de aire | Solo los pedidos de colocación de aires que le mandaron y los planos de esos proyectos (sin precios) | Aceptar con fecha, rechazar, marcar colocando y colocado |

## Puesta en marcha

### 1. Base de datos (Supabase → SQL Editor)

Correr en orden, una sola vez cada uno:

1. `supabase/migrations/0001_esquema_y_permisos.sql`
2. `supabase/migrations/0002_tiempo_real_y_ajustes.sql`
3. `supabase/migrations/0003_croquis_de_ventas.sql` (deja que ventas suba el croquis del cliente desde la nota de pedido)
4. `supabase/migrations/0004_costeo_solo_admin.sql` (lista de costos y costeo del pedido, solo para el administrador)
5. `supabase/migrations/0005_precios_de_proveedores.sql` (importar precios de proveedores desde Excel, PDF o a mano; depósito privado `costos`)
6. `supabase/migrations/0006_cambios_en_nota_confirmada.sql` (cambios en la nota que ya confirmó el cliente: historial y reconfirmación de ventas)
7. `supabase/migrations/0007_materiales_por_proyecto.sql` (materiales de cada proyecto: stock antes de asignar, consumo real y desvíos)
8. `supabase/migrations/0008_plata_solo_admin.sql` (presupuesto de obra y gastos reales en USD: solo el administrador)
9. `supabase/migrations/0009_pedidos_a_carpinterias.sql` (pedidos a la carpintería de aluminio y a la de madera, con sus propios usuarios)
10. `supabase/migrations/0010_cerrar_aviso_de_cambio.sql` (cuando ventas marca que el cliente aprobó el cambio, el aviso automático queda respondido)
11. `supabase/migrations/0011_empresas.sql` (empresa de cada vendedor y de cada nota de pedido, para filtrar por razón social)
12. `supabase/migrations/0012_arquitectura_opcional.sql` (ventas puede mandar el proyecto directo al líder cuando no necesita plano de arquitectura)
13. `supabase/migrations/0013_parte_diario_y_pintura.sql` (personas y horas en el parte diario, pintura en tachos de 20 l y receta de materiales por tipología)
14. `supabase/migrations/0014_buzon_de_sugerencias.sql` (buzón de sugerencias de mejora con texto, fotos y audio, que llegan por correo; ver "Buzón de sugerencias" abajo)
15. `supabase/migrations/0015_recursos.sql` (pestaña Recursos: el administrador puede reemplazar los videos y guías desde la app; ver "Recursos" abajo)
16. `supabase/migrations/0016_fotos_del_parte_diario.sql` (el supervisor puede adjuntar hasta 4 fotos del avance en el parte diario)
17. `supabase/migrations/0017_pedidos_de_aires.sql` (pedidos de colocación de aires a los técnicos y rol Técnico de aire)
18. `supabase/migrations/0018_avisos_al_celular.sql` (avisos al celular con la app cerrada; antes hay que publicar la función `avisar-pedido` y cargar sus claves)
19. `0019` a `0024` (Company y órdenes de trabajo, metas de indicadores, posiciones en planta, limitaciones de aberturas, supervisor y arquitectura solo lo suyo, CRM de ventas)
20. `supabase/migrations/0025_cotizador_de_ventas.sql` (cotizador del vendedor en el CRM, maestro de insumos con tipologías, recetas y parámetros, y costeo de proyectos desde el maestro). Después, el administrador sube la planilla del cotizador en **Materiales y costos → 📦 Insumos → Importar planilla del cotizador**.
21. `supabase/migrations/0026_revision_cotizador.sql` (revisión del cotizador: una cotización no cambia de contacto y un costo negativo no frena la actualización de costos)
22. `supabase/migrations/0027_presupuesto_en_la_nota.sql` (precio al cliente dentro de la nota de pedido cuando es un Presupuesto, el cliente queda en el CRM y el presupuesto pasa a orden de compra)
23. `0028` a `0051`: ver la bitácora en [docs/migraciones.md](docs/migraciones.md).
24. `supabase/migrations/0052_asistente_ia.sql` (asistente de IA: funciones `ia_*` de solo lectura para el conector de Claude; ver [docs/asistente-ia.md](docs/asistente-ia.md))
25. `supabase/migrations/0053_asistente_nota_borrador.sql` (asistente de IA: Claude carga una nota de pedido como borrador en Ventas, con confirmación del usuario; registro en `ia_cargas`)
26. `supabase/migrations/0054_asistente_cargas_rapidas.sql` (asistente de IA: parte diario, faltante, consulta y respuesta desde Claude, con confirmación)

Para ver cuáles ya están corridas, `tools/verificar-migraciones.sql` (solo lee, no cambia nada).

**Migraciones nuevas:** primero en la base de prueba, después en la real el mismo día que se mergea el PR, y anotadas en la bitácora. Ver [docs/migraciones.md](docs/migraciones.md).

### 2. Publicar la app (Vercel, gratis)

1. Entrar a vercel.com con la cuenta de GitHub → **Add New… → Project** → importar `boxtainerapp`.
2. En **Root Directory** elegir `web`. Framework: **Other**. Sin comando de build.
3. **Deploy**. Vercel da una dirección tipo `https://boxtainerapp.vercel.app`. Cada cambio que se suba a `main` se publica solo.

### 3. Supabase → Authentication → URL Configuration

- **Site URL**: la dirección de Vercel.
- **Redirect URLs**: agregar la misma dirección. Así funcionan los enlaces de confirmación de correo y de recuperar contraseña.

### 4. Primer administrador

1. Abrir la app, tocar **Crear cuenta**, confirmar el correo.
2. En el SQL Editor correr, con ese correo:
   ```sql
   update perfiles set rol = 'admin' where email = 'tu-correo@empresa.com';
   ```
3. Desde ahí, el resto del equipo se crea su cuenta y el administrador le asigna el rol en la pestaña **Usuarios**.

### 5. Pasar los datos de la app anterior

En la app anterior (artefacto), pestaña Reportes → **Descargar respaldo completo**. En la app nueva, como administrador, Reportes → **Importar respaldo (app anterior)**. Los supervisores se asignan buscando una cuenta con el mismo nombre, así que conviene que el equipo cree sus cuentas antes de importar. Los planos que estaban subidos dentro del artefacto no se pueden mover automáticamente: hay que volver a subirlos (los que eran enlaces sí pasan).

## Límites conocidos

- Planos: hasta 50 MB por archivo en el plan gratuito de Supabase (Storage → Settings permite más en el plan Pro). Para archivos más grandes, pegar un enlace de Drive/OneDrive.
- Cada cambio hace que los celulares abiertos vuelvan a leer los datos que pueden ver. Con muchos miles de proyectos convendrá cargar por partes.
- El valor de venta de un proyecto lo ve cualquiera que vea el proyecto (incluido el supervisor). Si hay que ocultarlo, se mueve a una tabla aparte como el presupuesto.

## Nota de pedido

`web/nota.js` y `web/nota.css` tienen el asistente de carga que usa ventas (cliente, producto, distribución, terminaciones, aberturas, instalaciones y confirmación). Se guarda en la columna `ficha` del proyecto con `v: 2`. Los proyectos viejos siguen mostrando la ficha técnica anterior y se pueden pasar a la nota nueva desde Editar.

- Lo marcado "a confirmar" deja enviar a arquitectura, pero el líder no puede pasar el proyecto a ejecución hasta completarlo.
- Cada nota lleva la **empresa que vende** (LT1 SAS, Boxtainers Argentina SAS, Refeer Containers SA, Total Containers SA, Utilbox SAS). Se sugiere la del vendedor, que el administrador asigna en **Usuarios**. En **Proyectos** se filtra por empresa.
- Ventas puede subir hasta 3 archivos del cliente (croquis, planos o fotos) por proyecto; quedan junto a los planos.
- El PDF para el cliente se arma en el celular (html2canvas y jsPDF desde cdnjs).

### Cambios después de que el cliente confirmó
- Cuando ventas envía la nota, queda guardada la versión que aprobó el cliente.
- Desde ahí solo el líder o el administrador la corrigen (arquitectura y ventas no). Si cambian algo que el cliente ve, queda registrado quién y qué cambió, y a ventas le llega una consulta automática.
- Ventas le manda el PDF nuevo al cliente y, cuando aprueba, toca **El cliente aprobó el cambio** en el proyecto.
- Mientras tanto el proyecto **no pasa a ejecución** (lo frena también la base). Si ya estaba en ejecución, queda marcado.
- En el detalle del proyecto está el historial con el PDF de cada versión.

## Materiales del proyecto
- Los ítems de materiales salen de la nota de pedido (son los mismos del costeo).
- **Líder, antes de asignar:** marca cada ítem como *Hay*, *Pedido* o *Falta*, y puede corregir la cantidad. No se asigna mientras haya ítems sin validar o en falta. Al asignar, lo planificado queda fijo.
- **Supervisor, en obra:** carga cuánto se usó de cada ítem (el total acumulado) y puede agregar materiales no previstos.
- **Desvío en cantidad:** lo ven el líder y el supervisor. Mientras la obra sigue, marca solo lo que se pasó; al finalizar, compara todo.
- **Desvío en USD:** lo ve solo el administrador. Se calcula como la diferencia de cantidad por el precio de la lista de costos.
- Toda la plata (presupuesto de obra, gastos reales en USD, desvíos en USD) la ve solo el administrador. El líder y el supervisor trabajan con cantidades.

## Pedidos a las carpinterías
`web/pedidos-carp.js`. La carpintería de aluminio y la de madera son empresas del grupo con su propia gente, así que cada una entra con su usuario (el administrador le asigna el rol en **Usuarios**).
- **Supervisor (o líder / admin):** desde el detalle del proyecto toca *Pedir a aluminio* o *Pedir a madera*. Las aberturas y muebles de la nota de pedido se cargan solos como sugerencia; se revisan, se pone para cuándo lo necesita la obra y dónde se entrega.
- **Carpintería:** en **📥 Pedidos** ve lo nuevo, lo acepta con la fecha en que lo tiene listo (o lo rechaza con el motivo), marca *en fabricación* y *listo*, y puede correr la fecha explicando por qué. Ve los planos del proyecto, nada más.
- **Supervisor:** cuando lo recibe en obra toca *Lo recibimos*. Si lo rechazaron, lo corrige y lo reenvía. Puede cancelarlo mientras no esté recibido.
- **Avisos (semáforo):** sin respuesta de la carpintería más de 4 h (amarillo) o 24 h (rojo), fecha de la carpintería posterior a la que necesita la obra, fecha vencida, listo para retirar. Salen en **Alertas** y en la pestaña **🪚 Carpinterías**.
- Cada cambio de estado o de fecha queda en el historial del pedido con quién y cuándo (lo escribe la base, no se puede editar). Los pedidos no se borran: se cancelan.

## Costeo del pedido (solo administrador)

`web/costeo.js`. Cada nota de pedido se convierte en una lista de ítems con cantidades (contenedor, espacios, artefactos, m² de pintura, revestimientos y piso calculados con las medidas del contenedor, puertas, ventanas, eléctrica, etc.) y el pedido se costea solo, con margen contra el valor de venta. El administrador puede corregir cantidades y agregar ítems a mano, y pasar los totales por rubro al presupuesto de obra que ve el líder.

El costo de cada ítem sale del **maestro de insumos** (`web/maestro.js`, migración 0025), en **🔧 Materiales y costos**: cada ítem de la nota se arma con uno o más insumos y un factor (subsolapa *Ítems de proyectos*). Si un ítem todavía no está emparejado, se usa el precio viejo de `lista_costos` y la app lo marca para emparejarlo.

Las tablas de costos (`lista_costos`, `costeos`, `cot_insumos`, `cot_equivalencias`…) tienen Row Level Security: solo las lee el administrador (y el líder de ventas las del cotizador), ni siquiera se pueden ver con la API de Supabase.

## CRM y cotizador de ventas

`web/crm.js` (migración 0024) y `web/cotizador.js` (migración 0025). El vendedor carga cada contacto y lo pasa por las etapas (Pre-calificado → Calificado → Presupuesto → Acuerdo mutuo → Ganado, o Perdido / No calificado), con seguimientos agendados. Cotiza desde la ficha del contacto: elige la tipología, agrega o saca insumos, y **la base** calcula el precio (costo × (1 + margen)); al vendedor le llega solo el precio final. Si pide un precio más bajo que el de lista, lo autoriza el líder de ventas, que ve costo y margen. Al enviarla (PDF por WhatsApp o mail) el contacto pasa a Presupuesto con ese precio. Al ganar, se abre la nota de pedido con los datos del cliente. También se puede presupuestar **cualquier versión a medida** con la nota de pedido (migración 0027): si la nota es un *Presupuesto*, en el último paso aparece el precio de esa nota (lo que sale de la nota + la receta de la tipología, por el maestro; mismo margen por defecto y misma autorización si se pide menos). Al guardarla, el cliente queda en el CRM en Presupuesto con el precio, y el PDF lleva el precio. Cuando el cliente acepta, desde el proyecto (o el CRM) se pasa a *Orden de compra confirmada*: la nota se abre en el último paso, el precio queda como valor de venta y el contacto pasa a Ganado.

Pendiente: traer costos desde Flexxus. El maestro ya está preparado: cada insumo tiene `codigo_externo` y el programa de sincronización solo tiene que llamar a `cot_actualizar_costos(...)` con la clave `service_role`.

## Buzón de sugerencias

Pestaña **💡 Sugerencias**, visible para todos los roles. Cada usuario carga una idea con texto, hasta 3 fotos (se achican en el celular) y/o una nota de audio de hasta 3 minutos grabada desde el navegador. Ve las suyas con el estado y la respuesta del administrador. El administrador ve todas, cambia el estado (nueva, en análisis, en marcha, hecha, descartada), contesta y puede reenviar el correo.

Cada sugerencia nueva se manda por correo (con fotos y audio adjuntos) a `licarizaga@gmail.com`. El correo lo envía la base con [Resend](https://resend.com) a través de la extensión `pg_net`. Para activarlo:

1. Crear una cuenta gratis en resend.com **con el mismo correo que recibe las sugerencias** (sin dominio propio, Resend solo deja mandar al correo de la cuenta, desde `onboarding@resend.dev`).
2. En Resend → **API Keys** → **Create API Key** (permiso "Sending access") y copiarla.
3. En Supabase → SQL Editor: `select vault.create_secret('re_LA_CLAVE', 'resend_api_key');`

Opcional: para mandar a otro correo, `select vault.create_secret('otro@correo.com', 'sugerencias_destino');`. Para mandar desde una dirección de la empresa hay que verificar el dominio en Resend y cargar `sugerencias_remitente` (por ejemplo `Buzón BoxTainer <mejoras@empresa.com>`). Sin la clave, las sugerencias se guardan igual y aparecen en la app con "Sin enviar".

## Recursos (videos y guías por rol)

La pestaña **🎬 Recursos** la ven todos los roles. Cada uno ve primero el video corto y el paso a paso de su rol, y puede mirar los de los demás con **Todos los roles**.

- Los videos que trae la app están en `web/recursos/videos/` y se graban solos con `tools/videos/grabar.js` sobre datos de prueba (ver `tools/videos/README.md`).
- El administrador puede actualizarlos **sin tocar código**: Recursos → **✏️ Editar** → subir el video nuevo (hasta 50 MB) o pegar un enlace de YouTube/Drive, y corregir título, pasos y roles. Con **➕ Nuevo recurso** suma otros videos, manuales en PDF o enlaces. Para esto hay que correr `0015_recursos.sql`; sin ella se ven los videos que trae la app.

