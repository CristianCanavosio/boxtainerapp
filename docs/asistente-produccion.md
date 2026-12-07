# Pasar el asistente de IA a la base real

Lista para seguir en orden. Cada paso dice **qué hacer**, **cómo verificar** y **cómo volver atrás**.
Nada de esto cambia cómo funciona la app hoy: todo lo del asistente se agrega aparte.

## Antes del día (en Boxtainer prueba)

| # | Qué | Cómo verificar |
|---|---|---|
| A1 | Completar la planilla `docs/prueba-asistente.md` con los 4 roles (admin, supervisor, ventas, aluminio). | Todas las filas ✅. Cualquier ❌ en 7, 8, 10, 12, 13 o 14 frena el pase. |
| A2 | Probar el apagado en prueba: `tools/apagar-asistente.sql` y después volver a correr la 0052. | El apagado da `0`; la app de la vista previa sigue andando igual; después de volver a correr la 0052, `tools/probar-asistente.sql` da ✅. |
| A3 | Decidir quiénes arrancan (piloto). Recomendado: solo admin y líder la primera semana. | Lista de personas. |
| A4 | Crear en Supabase un token **limitado al proyecto real** (Edge Functions lectura y escritura) y cargarlo en GitHub como `SUPABASE_ACCESS_TOKEN_REAL`. | Aparece en Settings → Secrets and variables → Actions. |

## El día del pase (base real, en este orden y el mismo día)

| # | Qué | Cómo verificar | Cómo volver atrás |
|---|---|---|---|
| 1 | **Migración 0052** en el SQL Editor de la base real. | `tools/verificar-migraciones.sql`: la 0052 dice ✅. Anotar en la bitácora. | `tools/apagar-asistente.sql` (solo borra las funciones `ia_*`; no toca datos). |
| 2 | **Prueba de permisos** en la real: `tools/probar-asistente.sql`, cambiando los correos marcados con ◀◀ por usuarios reales de cada rol (el paso 0 del archivo los lista). | Termina con "✅ Pasaron todas las pruebas". Si un usuario real no tiene datos, puede fallar con "esperado: 0": elegir otro de ese rol que sí tenga. | Igual que el paso 1. Un ❌ AGUJERO frena todo. |
| 3 | **Claves de firma**: Project Settings → JWT Keys de la real. Si ya figura una clave ECC (P-256) como *Current*, no hacer nada. Si no: crear la clave en espera y **Rotate keys**, sin revocar la HS256. Antes, en Edge Functions, confirmar que `avisar-pedido` tiene **Verify JWT apagado** (así está documentado: se protege con su propia clave, no con el token). | La app real sigue entrando y mostrando datos; se carga un pedido de prueba y llega el aviso al celular. | Menú ⋮ de la clave HS256 → pasarla a espera → **Rotate keys**. Supabase no deja hacer otro cambio por unos 5 minutos. Las sesiones abiertas no se cortan. |
| 4 | **Servidor OAuth**: Authentication → OAuth Server de la real. Activarlo, ruta `/oauth/consent`, registro dinámico encendido, **Save**. No tocar el Site URL (ya es `https://boxtainerapp.vercel.app`). | Abrir `https://hdmpauhoeznoowxmgbwn.supabase.co/.well-known/oauth-authorization-server/auth/v1`: muestra `authorization_endpoint` y `registration_endpoint`. | Apagar el interruptor del OAuth Server. Los asistentes conectados dejan de entrar; la app no cambia. |
| 5 | **Publicar la función** en la real: GitHub → Actions → "Publicar asistente en la base REAL (manual)" → Run workflow, escribir `PUBLICAR`. Ojo: GitHub solo muestra un flujo manual cuando ya está en `main`, así que este paso se hace **después** del 6. | El flujo termina en verde (comprueba solo que dé los datos de autorización y 401 sin sesión). | Supabase → Edge Functions → `asistente` → borrarla (o `supabase functions delete asistente`). La app no la usa. |
| 6 | **Mergear el PR** a `main` (mismo día que el paso 1, regla de equipo). Vercel publica `/oauth/consent`. | `https://boxtainerapp.vercel.app/oauth/consent?authorization_id=x` abre la pantalla de BoxTainer y muestra un error de autorización inválida (eso es lo correcto). La app abre igual que siempre. | Revertir el PR en GitHub. La pantalla desaparece; la app queda como antes. |
| 7 | **Conectar Claude** con tu usuario real: conector personalizado con `https://hdmpauhoeznoowxmgbwn.supabase.co/functions/v1/asistente`. | "¿Quién soy?" da tu nombre y Administrador; "¿Cómo venimos hoy?" coincide con la pantalla Hoy de la app. Probar también desde el celular. | Desconectar el conector en Claude. |
| 8 | **Piloto**: sumar solo a las personas de A3. Una semana después, decidir si se suman supervisores y ventas. | Preguntas reales de cada uno; revisar que nadie vea de más. | Quitarle el rol a una persona en la app (deja de ver lo mismo en el asistente) o apagar todo con los pasos 1, 4 y 5. |

## Celular
- En **Prueba**, la app de Claude del celular abre la autorización en su navegador interno, que no tiene el link para compartir de Vercel: aparece el login de Vercel. Para probar desde el celular, apagar Vercel Authentication de las vistas previas mientras dure la prueba (Vercel → Settings → Deployment Protection), o conectar desde la compu.
- En la **real** no pasa: `boxtainerapp.vercel.app` no tiene la protección de Vercel. Verificar en el paso 7 conectando también desde un celular.

## Antes de abrirlo a supervisores
- **Valor de venta**: el asistente ya no se lo muestra al supervisor, pero en la base sigue visible para quien ve el proyecto (límite conocido del README). Decidir si se mueve a una tabla aparte.
- **Semáforo**: la app y el asistente calculan los colores con la misma regla, pero en dos lugares. Conviene que la app pase a usar la vista `ia_semaforo_pedidos`.

## Apagar el asistente sin afectar la app
Cualquiera de estos pasos por separado corta el asistente; la app sigue funcionando igual en todos los casos:
1. Borrar la función: Supabase → Edge Functions → `asistente` → Delete (o `supabase functions delete asistente`).
2. Borrar las funciones de la base: `tools/apagar-asistente.sql` (no toca tablas ni datos).
3. Apagar el servidor OAuth: Authentication → OAuth Server → apagar.
