# Migraciones: base de prueba, vistas previas y bitácora

Desde el 4/12/2026 ninguna migración se corre primero en la base real. El camino es siempre el mismo:

1. **PR con la migración.** El PR trae el archivo `supabase/migrations/00xx_….sql`, su fila nueva en
   `tools/verificar-migraciones.sql` y su fila nueva en la bitácora de abajo (con las columnas de fechas vacías).
2. **Base de prueba ("Boxtainer prueba").** Se corre la migración ahí, en el editor SQL de Supabase, y después
   `tools/verificar-migraciones.sql`. Se anota la fila en la bitácora: fecha, quién, resultado del verificador.
3. **Vista previa del PR.** Vercel arma una dirección propia para cada PR (aparece en el PR como "Preview").
   Esa dirección usa la base de prueba (cartel violeta abajo: "BASE DE PRUEBA"). Se prueba la pantalla ahí.
4. **Base real, el mismo día que se mergea.** Se corre la migración en la base real, se corre el verificador
   y se anota en la bitácora. Recién ahí se mergea el PR.

## Regla de equipo

> **Un PR con migración se mergea el mismo día en que se corre la migración en la base real, no antes.**
> Si se mergea sin correrla, la app publicada usa columnas o funciones que la base todavía no tiene.
> Si se corre sin mergear, la base cambia y la app todavía no. Las dos cosas van juntas, el mismo día.

Orden ese día: correr en la real → verificador ✅ → anotar en la bitácora → mergear el PR.

## Qué base usa cada dirección

`web/config.js` decide solo, por la dirección:

| Dirección | Base |
| --- | --- |
| `boxtainerapp.vercel.app` (la app publicada) | Real |
| Vista previa de un PR (`boxtainerapp-….vercel.app`), `localhost` o cualquier otra | Prueba (cartel violeta) |

Si `config.js` todavía no tiene la dirección y la clave de la base de prueba, las vistas previas usan la real y muestran
un cartel rojo que lo avisa. Si algún día la app tiene dominio propio, hay que agregarlo en `DIRECCIONES_REALES`
de `web/config.js`; si no, ese dominio usaría la base de prueba.

En la base de prueba los avisos al celular y los correos no salen (no tiene cargadas las claves de Resend ni de Web Push).

## Cargar la base de prueba desde cero

`tools/armar-base-prueba.sh` arma los archivos en `base-prueba/`. Se pegan **en el proyecto Boxtainer prueba**
(nunca en el real), en el editor SQL, uno por vez y en este orden:

| Paso | Archivo | Qué hace |
| --- | --- | --- |
| 1a | `1a_migraciones_0001_a_0018.sql` | Esquema, permisos y lo de noviembre |
| 1b | `1b_migraciones_0019_a_0027.sql` | Company, CRM, cotizador |
| 1c | `1c_migraciones_0028_a_0033.sql` | Cotizador al instante, aprobación del admin |
| 2 | `2_usuarios_y_catalogo.sql` | Un usuario por rol (contraseña `Prueba2026!`, correos `@example.com`) y el catálogo del cotizador |
| 3 | `3_migraciones_0034_a_00xx.sql` | El resto de las migraciones |
| 4 | `4_datos_inventados.sql` | Clientes, oportunidades del CRM y 3 proyectos inventados (uno por etapa) |
| 5 | `5_verificar.sql` | El verificador: todas deben decir ✅ corrida |

El paso 2 va entre la 0033 y la 0034 porque la 0034 necesita insumos cargados. El paso 2 se niega a correr si ve
proyectos viejos sin usuarios de prueba (señal de que es la base real). El paso 4 se puede volver a correr para
volver al punto de partida: borra y recarga solo lo que tiene "(prueba)" en el cliente.

Usuarios de prueba: `admin@`, `lider@`, `supervisor@`, `company@` (Supervisor Company, Utilbox), `ventas@`, `ventas2@`,
`liderventas@`, `arquitectura@`, `aluminio@`, `madera@`, `aires@`, `lectura@` (todos `@example.com`).

Supabase → Authentication → URL Configuration de la base de prueba: en **Redirect URLs** agregar
`https://boxtainerapp-*.vercel.app/**` (las vistas previas) y `http://localhost:*/**`. **Site URL** puede quedar en
`http://localhost:3000`: así ningún correo de la base de prueba manda a la app real.

## Bitácora

Una fila por migración. Cada columna de base dice: **fecha · quién · resultado del verificador**.
Lo anterior al 4/12 sale de lo que se fue registrando en el proyecto. El 4/12 Cristian corrió el verificador en las dos bases: 51/51 ✅.

| N° | Qué hace | PR | Base de prueba | Base real |
| --- | --- | --- | --- | --- |
| 0001 | esquema y permisos |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0002 | tiempo real y ajustes |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0003 | croquis de ventas |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0004 | costeo solo admin |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0005 | precios de proveedores |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0006 | cambios en nota confirmada |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0007 | materiales por proyecto |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0008 | plata solo admin |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0009 | pedidos a carpinterias | #9 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0010 | cerrar aviso de cambio |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0011 | empresas | #15 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0012 | arquitectura opcional | #16 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0013 | parte diario y pintura | #16 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0014 | buzon de sugerencias | #18 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0015 | recursos | #19 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0016 | fotos del parte diario | #26 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0017 | pedidos de aires | #29 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0018 | avisos al celular |  | 4/12/2026 · Cristian · ✅ (carga desde cero) | 19/11/2026 · Cristian · ✅; verificador de nuevo 4/12 ✅ |
| 0019 | company y ordenes de trabajo | #35 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0020 | metas de indicadores | #42 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0021 | posiciones en planta | #43 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0022 | limitaciones de aberturas | #45 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0023 | supervisor y arquitectura solo lo suyo | #46 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0024 | crm de ventas | #47 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 25/11/2026 · Cristian · ✅ verificador 4/12 |
| 0025 | cotizador de ventas | #49 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0026 | revision cotizador | #50 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0027 | presupuesto en la nota | #52 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0028 | insumos al instante | #53 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0029 | mano de obra por m2 | #54 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0030 | instalacion electrica por m2 | #55 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0031 | ventanas por m2 | #56 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0032 | sin costos de armado | #57 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0033 | aprobacion del admin | #58 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0034 | melamina unificada | #59 / #69 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0035 | numero de proyecto company | #62 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0036 | horas extras | #63 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0037 | nota por correo | #64 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0038 | cotizador lo minimo | #66 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0039 | revision aprobaciones | #67 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0040 | lavamatic ducha higienica | #68 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 28/11/2026 · Cristian · ✅ verificador 4/12 |
| 0041 | pulido cotizador | #70 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 30/11/2026 · Cristian · ✅ verificador 4/12 |
| 0042 | pintura por m2 | #71 | 4/12/2026 · Cristian · ✅ (carga desde cero) | 30/11/2026 · Cristian · ✅ verificador 4/12 |
| 0043 | puerta sin bastidor | #75 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0044 | mano de obra 45 m2 | #76 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0045 | mano de obra 80 m2 | #77 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12. ⚠️ Desde 9/12 el verificador da ❌ en la real porque Cristian cambió a propósito el precio de la mano de obra (INS-MO-M2 ya no es USD 80): está corrida, **no volver a correrla** (pisaría el precio nuevo) |
| 0046 | contenedores sin insumo | #80 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0047 | qr del proyecto | #83 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0048 | mano de obra solo m2 | #84 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0049 | company desde la nota | #90 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0050 | techo humedos con precio | #95 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0051 | ventana company | #96 | 4/12/2026 · Cristian · ✅ (carga desde cero) | ≤ 4/12/2026 (fecha exacta sin registro) · Cristian · ✅ verificador 4/12 |
| 0052 | asistente de IA (funciones ia_* de solo lectura) | #99 | 4/12/2026 · Cristian · ✅ (tools/probar-asistente.sql con datos del paso 6: pasaron todas las pruebas, ve lo suyo y no de más) | 7/12/2026 · Cristian · ✅ (10 funciones ia_* sin security definer; prueba de permisos con usuarios reales: pasaron todas) |
| 0053 | asistente de IA: nota de pedido como borrador | #100 | 7/12/2026 · Cristian · ✅ (tools/probar-asistente-cargas.sql: pasaron todas; probado desde Claude como ventas y supervisor) | 7/12/2026 · Cristian · ✅ verificador; prueba de cargas con usuarios reales: pasaron todas |
| 0054 | asistente de IA: parte diario, faltante y consultas | #102 | 7/12/2026 · Cristian · ✅ (tools/probar-asistente-cargas.sql; probado desde Claude como supervisor y líder) | 7/12/2026 · Cristian · ✅ verificador; prueba de cargas con usuarios reales: pasaron todas |
| 0055 | asistente: parte diario solo en obras en ejecución | #103 | 8/12/2026 · Cristian · ✅ verificador; probado desde Claude como líder: rechaza el parte en un proyecto de Ventas y lo arma en uno en ejecución | 8/12/2026 · Cristian · ⚠️ a la noche avisó que no estaba corrida (el ✅ anterior no correspondía); la corrió de nuevo el 8/12 y el chequeo dio ✅ (true) |
| 0056 | supervisor company carga notas de pedido | #107 | 8/12/2026 · Cristian · corrida ("listo todo"; resultado del verificador sin detalle). ⚠️ 9/12 el verificador la mostró faltante en prueba; Cristian la corrió de nuevo el 9/12 · ✅ | 8/12/2026 · Cristian · corrida a la noche ("listo, está corrida"); PR #107 se había mergeado antes ese mismo día y el primer chequeo dio false |
| 0057 | supervisor company responde consultas para Ventas y reconfirma la nota | #109 | 8/12/2026 · Cristian · corrida ("listo"; resultado del verificador sin detalle). ⚠️ 9/12 el verificador la mostró faltante en prueba; Cristian la corrió de nuevo el 9/12 · ✅ | 8/12/2026 · Cristian · corrida a la noche ("listo"; resultado del verificador sin detalle). PR #109 se había mergeado unos minutos antes, el mismo día |
| 0058 | un solo rol Supervisor Aberturas y Muebles (Utilbox) | #113 | 9/12/2026 · Cristian · ✅ verificador | 9/12/2026 · Cristian · ✅ verificador |
| 0059 | margen distinto para 20 y 40 pies | #115 | 9/12/2026 · Cristian · ✅ verificador | 9/12/2026 · Cristian · ✅ verificador (PR #115 mergeado el mismo día) |
| 0060 | seguimiento de presupuestos (motivos de pérdida nuevos) y una sola aprobación (presupuesto → orden de compra) | #126 | 11/12/2026 · Cristian · ✅ verificador (probada en la vista previa) | 11/12/2026 · Cristian · ✅ verificador (confirmó "sí" después del merge de #126, el mismo día) |
| 0061 | asignación automática al confirmar (supervisor, fechas, posición y órdenes de aberturas, muebles y aires) y N° por defecto de los Company | #128 | 11/12/2026 · Cristian · ✅ verificador | |
| 0062 | insumo Mobiliario Company (USD 2.500) para el Módulo habitable Company; muebles sueltos en 0 y Baño sin vanitory | #136 | 16/12/2026 · Cristian · corrida ("listo"; resultado del verificador sin detalle) | 16/12/2026 · Cristian · corrida ("listo"; resultado del verificador sin detalle). ⚠️ PR #136 se mergeó unos minutos antes de correrla, el mismo día |
| 0063 | Company: brazo hidráulico y antipánico (USD 200 por puerta exterior) y ménsula de aire (USD 100 por aire) | #138 | | |
| 0064 | compras etapa 1: pedido de compra del pañol, presupuestos con foto/PDF (3 si pasa de $50.000) y OC aprobada por Administración; roles Encargado de pañol y Administración; unidad de compra por insumo; aprobar con menos de 3 presupuestos dejando el motivo | #141 | 17/12/2026 · Cristian · corrida en prueba ("ya corrí la 064 de nuevo", última versión con unidad de compra y motivo; resultado del verificador sin detalle) | |
| 0065 | compras etapa 2: recepción contra la OC (en partes, N° y foto del remito), recepción sin OC que Administración regulariza, código Flexxus y precio por renglón para bajar OC y remito en formato Flexxus. Requiere la 0064 | #141 | | |
