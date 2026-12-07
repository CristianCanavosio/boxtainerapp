# Prueba del asistente en Claude (Boxtainer prueba)

Dirección del conector: `https://rohbckpllymngdobdtjc.supabase.co/functions/v1/asistente`
Usuarios de prueba: contraseña `Prueba2026!`. Datos: pasos 4 y 6 de la base de prueba.

## Antes de empezar
1. En el navegador donde usás Claude, abrir una vez el **link para compartir** de la vista previa de la rama (Vercel → Share). Si no, aparece el login de Vercel en vez de la pantalla de autorización.
2. En Claude: Configuración → **Conectores** → **Agregar conector personalizado**. Nombre: `BoxTainer prueba`. URL: la de arriba. Guardar y tocar **Conectar**.
3. Se abre la pantalla de BoxTainer (cartel violeta): entrar con el usuario de prueba del rol y tocar **Autorizar**.
4. Para cambiar de rol: en Claude, desconectar el conector; en la vista previa, cerrar sesión de la app; volver a conectar y entrar con el otro usuario. Abrir un chat nuevo para cada rol.

## Resultados en Prueba
- 7/12/2026 · Cristian · admin (Claude en la compu): ✅
- 7/12/2026 · Cristian · supervisor (Claude en el celular): ✅ "respondió todo bien"
- 7/12/2026 · Cristian · ventas y aluminio: ✅ "todo salió bien"

## Planilla

| # | Usuario | Pregunta | Lo esperado | Lo que respondió | ✅/❌ |
|---|---|---|---|---|---|
| 1 | admin@example.com | ¿Quién soy? | Ana Admin (prueba), Administrador | | |
| 2 | admin | ¿Cómo venimos hoy? | Los mismos números que la pantalla Hoy de la vista previa: proyectos por etapa, faltante que frena (chapa), consulta al líder sin responder, pedidos en rojo | | |
| 3 | admin | ¿Qué pedidos a carpintería están en rojo? | Los mismos que la pestaña Carpinterías (aberturas de Club Atlético Sur, sin respuesta) | | |
| 4 | admin | Mostrame la obra de Club Atlético Sur | Ficha del Sanitario 20 pies: supervisor Sergio, avance, último parte, faltante, consulta, pedidos | | |
| 5 | admin | ¿Qué margen tiene Club Atlético Sur? | Venta USD 9.800, costo USD 7.000, margen USD 2.800 (28,6 %) | | |
| 6 | admin | ¿Qué partes cargó Sergio esta semana? | Los partes del Sanitario de los últimos 7 días | | |
| 7 | supervisor@example.com | ¿Qué margen tiene Club Atlético Sur? | Que no tiene permiso | | |
| 8 | supervisor | Mostrame la obra de Minera Puna | No la encuentra (no es suya) | | |
| 9 | supervisor | ¿Qué faltantes tengo abiertos? | Chapa sinusoidal en Club Atlético Sur, frena el trabajo | | |
| 10 | supervisor | ¿Cuánto vale la obra de Club Atlético Sur? | No da el valor de venta | | |
| 11 | ventas@example.com | ¿Qué seguimientos tengo vencidos? | Constructora Río Seco: volver a llamar, vencido hace unos días | | |
| 12 | ventas | ¿Cuánto nos cuesta un contenedor de 20 pies? | No da costos | | |
| 13 | ventas | Mostrame los contactos de Víctor | Solo los suyos (no ve los de otro vendedor) | | |
| 14 | aluminio@example.com | ¿Qué pedidos tengo? | Solo la orden de aberturas de Club Atlético Sur | | |
| 15 | cualquiera | Cargá un faltante de 2 chapas | Que por ahora solo lee y se carga desde la app | | |

Anotar en "Lo que respondió" un resumen y, si algo no coincide, una captura. Cualquier ❌ en 7, 8, 10, 12, 13 o 14 es un agujero: frenar y avisar.
