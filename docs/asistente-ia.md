# Asistente de IA (conector MCP)

Permite preguntarle a Claude (o a ChatGPT, Cursor y cualquier cliente MCP) por los datos de la app: "¿qué obras están atrasadas?", "¿qué pedidos a carpintería están en rojo?", "¿cómo viene el parte de la obra de Pérez esta semana?".

Cada usuario conecta **su propia cuenta**. La base le aplica a Claude los mismos permisos por rol que en la app: el supervisor ve solo sus proyectos, nadie salvo el administrador ve plata. Esta primera versión **solo lee**.

## Cómo está armado

```
Claude ──► supabase/functions/asistente (Edge Function MCP)
             │  valida el token del usuario (OAuth 2.1 de Supabase Auth)
             └─► supabase.rpc('ia_...')  ──► funciones SQL SECURITY INVOKER ──► tablas con RLS
web/oauth/consent/  página donde el usuario inicia sesión y autoriza a Claude
```

- `supabase/functions/asistente/index.ts`: entrada del conector.
- `supabase/functions/asistente/herramientas.ts`: las 10 herramientas. No conoce las tablas: cada una llama a una función `ia_*` de la base.
- `web/oauth/consent/index.html`: pantalla de autorización (usa `/config.js`, igual que la app).
- `vercel.json`: agrega la ruta `/oauth/consent`.
- `supabase/migrations/0052_asistente_ia.sql`: las funciones `ia_*` (ver "Contrato" abajo) y la vista `ia_semaforo_pedidos`.

## Puesta en marcha

### 1. Clave de firma asimétrica
Supabase → **Project Settings → JWT Keys**. Si el proyecto todavía firma con la clave heredada (HS256), crear una clave **ECC (P-256)** y rotar a ella. No revocar la clave heredada: las sesiones abiertas siguen funcionando hasta que se renuevan. Conviene hacerlo en un horario tranquilo.

### 2. Servidor OAuth
Supabase → **Authentication → OAuth Server**:
- Activar el servidor OAuth 2.1.
- Ruta de autorización: `/oauth/consent`.
- Activar el registro dinámico de clientes (Claude se registra solo).

El **Site URL** ya es la dirección de Vercel (paso 3 del README), así que la pantalla queda en `https://<app>.vercel.app/oauth/consent`.

### 3. Correr la migración 0052
En el SQL Editor, primero en Boxtainer prueba y después en la real (ver docs/migraciones.md).

### 4. Publicar la función
Con la CLI de Supabase (2.117 o más nueva), desde la raíz del repo:

```bash
supabase login
supabase link --project-ref <ref-del-proyecto>
supabase functions deploy asistente --no-verify-jwt
```

`--no-verify-jwt` es necesario: la función verifica el token por su cuenta y tiene que dejar pasar el primer pedido sin sesión, que es el que le dice a Claude dónde autorizarse.

### 5. Publicar la página
Subir a `main` como siempre; Vercel publica `web/oauth/consent` y el nuevo `vercel.json`.

### 6. Conectar Claude
En Claude, en la sección de conectores de la configuración, agregar un conector personalizado con la dirección:

```
https://<ref-del-proyecto>.supabase.co/functions/v1/asistente
```

Claude abre la pantalla de autorización, el usuario entra con su cuenta de la app y toca **Autorizar**. Para probar: "¿quién soy?" debe devolver su nombre y su rol.

## Contrato de las funciones `ia_*`

Reglas para todas:
- `language sql` o `plpgsql`, `stable`, **`security invoker`** (nunca `security definer`: así RLS aplica).
- `set search_path = public`.
- Devuelven `jsonb`. Fechas en hora de Argentina. Listas con un máximo razonable de filas.
- `p_proyecto text` acepta número, nombre o cliente (búsqueda con `ilike`). Si coincide más de uno, devolver la lista de candidatos para que el asistente pregunte.
- `grant execute ... to authenticated`.

| Función | Parámetros (todos opcionales salvo indicación) | Devuelve |
|---|---|---|
| `ia_quien_soy()` | | nombre, email, rol, empresa, y un texto con qué ve ese rol |
| `ia_resumen_operativo()` | | conteo de proyectos por etapa; obras atrasadas; faltantes abiertos; consultas sin responder; pedidos a proveedores en amarillo/rojo; proyectos con desvío de materiales; cambios de nota esperando al cliente |
| `ia_buscar_proyectos(p_texto, p_etapa, p_empresa, p_supervisor, p_limite int default 25)` | | lista: id, número, cliente, producto, etapa, empresa, supervisor, fechas |
| `ia_ver_proyecto(p_proyecto)` | `p_proyecto` obligatorio | ficha resumida, último parte, faltantes/consultas abiertas, pedidos a proveedores, estado de la nota (versión, cambio pendiente) |
| `ia_partes_diarios(p_proyecto, p_desde date, p_hasta date)` | por defecto últimos 7 días | partes: fecha, proyecto, avance, personas, horas, notas, cantidad de fotos |
| `ia_desvios_materiales(p_proyecto)` | | por ítem: planificado, usado, desvío; `desvio_usd` solo si el rol es admin |
| `ia_pedidos_proveedores(p_proveedor text, p_solo_alertas boolean)` | `p_proveedor` en aluminio, madera, aire | pedido, proyecto, estado, fecha necesaria, fecha prometida, semáforo y motivo |
| `ia_faltantes_y_consultas(p_proyecto, p_solo_abiertos boolean default true)` | | tipo, proyecto, texto, quién cargó, a quién le toca, días abierto |
| `ia_embudo_ventas(p_etapa, p_vendedor, p_solo_seguimientos boolean)` | | contactos por etapa, último presupuesto, seguimientos vencidos o de hoy |
| `ia_costeo_proyecto(p_proyecto)` | `p_proyecto` obligatorio | costo por rubro, valor de venta, margen, gasto real vs. presupuesto. Si el rol no es admin: `raise exception ... using errcode = '42501'` |

## Cargas desde el asistente (etapa 2, migraciones 0053 y 0054)

Regla: **nada se guarda sin el sí del usuario**. Cada carga son dos funciones:
1. `ia_preparar_*` — no guarda. Arma lo que se va a cargar, devuelve un resumen, lo que falta y un `codigo_confirmacion`
   (depende del usuario, de los datos y del día).
2. `ia_cargar_*(datos, codigo)` — guarda solo si el código coincide con los mismos datos (si cambió algo, hay que volver a
   preparar). Es `security invoker` (RLS de siempre) y deja una fila en `ia_cargas` (quién, qué, cuándo; el admin ve todas).

En el conector, las de preparar se marcan como solo lectura y las de cargar como "guarda datos" (`readOnlyHint: false`),
así Claude pide permiso antes de usarlas.

| Función | Quién | Qué hace |
|---|---|---|
| `ia_preparar_nota(p_datos jsonb)` / `ia_cargar_nota(p_datos jsonb, p_codigo text)` | admin, líder, ventas (los que crean proyectos en la app) | Nota de pedido como **borrador en Ventas** (como "Guardar borrador"), a nombre del usuario. Lo que contó el cliente y no entra en los datos (distribución, terminaciones, aberturas, instalaciones) va a las notas del proyecto. El vendedor la abre en la app, completa y envía: las reglas de la nota (plazo, correo, valor, aprobación del admin, precio) siguen en la app. |
| `ia_preparar_parte` / `ia_cargar_parte` | supervisor de la obra en ejecución, líder, admin | Parte diario (comentario, personas, horas, extras, avance, estado). Personas y horas por defecto: las del último parte. Fotos: desde la app. Cambia el avance y el estado del proyecto, como la app. |
| `ia_preparar_faltante` / `ia_cargar_faltante` | supervisor de la obra, líder, admin | Faltante de material para el líder. |
| `ia_preparar_consulta` / `ia_cargar_consulta` | quien ve el proyecto (menos lectura) | Consulta a ventas, arquitectura o líder (no a su propia área). |
| `ia_preparar_respuesta` / `ia_cargar_respuesta` | el área destinataria, líder, admin | Responde una consulta abierta; si hay varias, pide cuál. Los avisos de cambio de nota se aprueban en la app. |

## Antes del piloto
- **Valor de venta**: hoy lo ve cualquiera que vea el proyecto, incluido el supervisor (ver "Límites conocidos"). El asistente hereda eso. Si no debe verlo, moverlo a una tabla aparte antes de abrir el asistente a supervisores.
- **Semáforo**: si la regla de colores (4 h amarillo, 24 h rojo, fechas) vive en el JavaScript de la app, llevarla a una vista SQL para que la app y el asistente calculen lo mismo.
- Empezar con el administrador y el líder de operaciones; sumar supervisores y ventas cuando las respuestas estén afinadas.
- Para cortar el acceso de un usuario: quitarle el rol en la app (el asistente deja de ver lo que ya no ve en la app) o desconectar el conector en su Claude.

## Pasar a producción y apagarlo
Lista paso a paso para la base real (con cómo verificar y cómo volver atrás) y cómo apagar el asistente sin afectar la app:
ver [asistente-produccion.md](asistente-produccion.md). Para borrar las funciones de la base: `tools/apagar-asistente.sql`.
