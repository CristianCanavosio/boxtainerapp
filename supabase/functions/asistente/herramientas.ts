// Herramientas del asistente de IA.
//
// Cada herramienta llama a una función ia_* de la base (supabase.rpc). Esas funciones
// son SECURITY INVOKER: corren con el permiso del usuario que conectó Claude, así que
// Row Level Security decide qué ve cada rol, igual que en la app. El supervisor sigue
// viendo solo sus proyectos y nadie salvo el administrador ve plata.
//
// Este archivo no conoce las tablas de BoxTainer: solo el contrato de las funciones ia_*.
// Para otro cliente se reemplazan las funciones de la base y esta lista queda igual
// (o se le sacan las herramientas que ese cliente no usa).

import type { McpServer } from 'npm:@modelcontextprotocol/server@2.0.0'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'npm:zod@4'

const fecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usar el formato AAAA-MM-DD')

const proyecto = z
  .string()
  .min(1)
  .describe('Número, nombre o cliente del proyecto (alcanza con una parte del nombre)')

type Herramienta = {
  nombre: string
  descripcion: string
  funcion: string // nombre de la función ia_* en la base
  parametros: z.ZodRawShape
  guarda?: boolean // true: cambia datos (Claude le pide permiso al usuario antes de usarla)
}

// Datos de una nota de pedido que Claude junta conversando. Lo que no está acá (distribución, terminaciones,
// aberturas, instalaciones) va como texto en `detalle` y el vendedor lo pasa a la nota en la app.
const datosNota = z
  .object({
    cliente: z.string().min(1).describe('Nombre del cliente'),
    tipo_solicitud: z
      .enum(['Presupuesto', 'Orden de compra confirmada'])
      .optional()
      .describe('Por defecto Presupuesto'),
    empresa: z
      .enum(['LT1 SAS', 'Boxtainers Argentina SAS', 'Refeer Containers SA', 'Total Containers SA', 'Utilbox SAS'])
      .optional()
      .describe('Razón social que vende. Si no se dice, la del vendedor'),
    telefono: z.string().optional(),
    correo: z.string().optional(),
    cuit: z.string().optional(),
    direccion: z.string().optional().describe('Dirección de entrega'),
    fecha_entrega: fecha.optional().describe('Mínimo 5 días corridos para productos Company y 15 para el resto'),
    producto: z
      .string()
      .min(1)
      .describe(
        'Uno de: Módulo habitable, Módulo habitable Company, Oficina, Oficina Company, Matera Company, Garita de seguridad Company, ' +
          'Sanitario, Pañol, Showroom, o un contenedor: Contenedor 20 DV, Contenedor 20 DV OT, Contenedor 40 HC, Contenedor 40 HC OT, ' +
          'Contenedor reefers, Cortado 20 DV parte trasera, Cortado 20 DV puerta original, Cortado 40 HC parte trasera, ' +
          'Cortado 40 HC puerta original, Cortado 20 (3mts), Cortado 40 DV PT, Cortado 40 DV PO',
      ),
    tamano: z.enum(['20 DV', '40 DV', '40 HC']).optional().describe('Si el producto no lo fija'),
    unidades: z.number().int().min(1).max(200).optional().describe('Por defecto 1'),
    motor: z.enum(['Con motor', 'Sin motor']).optional().describe('Solo reefers'),
    lado_que_se_conserva: z.enum(['Parte trasera', 'Puertas originales']).optional().describe('Solo contenedores cortados'),
    largo_corte_cm: z.string().optional().describe('Solo contenedores cortados: largo final en cm'),
    necesita_arquitectura: z.boolean().optional().describe('Por defecto true'),
    detalle: z
      .string()
      .optional()
      .describe('Todo lo demás que pidió el cliente: distribución, terminaciones, aberturas, instalaciones, comentarios'),
  })
  .describe('Datos de la nota de pedido')

const datosParte = z
  .object({
    proyecto,
    comentario: z.string().min(1).describe('Qué se hizo hoy'),
    personas: z.number().int().min(0).max(200).optional().describe('Si no se dice, las del último parte'),
    horas: z.number().min(0).max(24).optional().describe('Horas de trabajo del día. Si no se dice, las del último parte'),
    horas_extras: z.number().min(0).max(24).optional(),
    avance: z.number().int().min(0).max(100).optional().describe('Avance total de la obra en %. Si no se dice, queda igual'),
    estado: z.enum(['en-curso', 'pausado', 'finalizado']).optional().describe('Si no se dice, queda igual'),
  })
  .describe('Parte diario de obra')

const datosFaltante = z
  .object({
    proyecto,
    material: z.string().min(1),
    cantidad: z.string().optional().describe('Por ejemplo "3 hojas" o "2 cajas"'),
    para_fecha: fecha.optional().describe('Para cuándo hace falta. Por defecto hoy'),
    frena_el_trabajo: z.boolean().optional().describe('true si sin ese material no se puede seguir'),
  })
  .describe('Faltante de material')

const datosConsulta = z
  .object({
    proyecto,
    para: z.enum(['ventas', 'arquitectura', 'lider']).describe('Área a la que va (lider = líder de operaciones)'),
    texto: z.string().min(1),
  })
  .describe('Consulta a otra área')

const datosRespuesta = z
  .object({
    proyecto,
    respuesta: z.string().min(1),
    consulta: z
      .string()
      .optional()
      .describe('Parte del texto de la consulta, si hay más de una sin responder en esa obra'),
  })
  .describe('Respuesta a una consulta')

const codigo = z.string().min(4).describe('El codigo_confirmacion que devolvió la herramienta de preparar')

// Cargas rápidas: cada una tiene "preparar" (no guarda) y la que guarda, igual que la nota de pedido
function carga(que: string, guardar: string, fPrep: string, fCarga: string, datos: z.ZodTypeAny, desc: string): Herramienta[] {
  return [
    {
      nombre: `preparar_${que}`,
      descripcion: `Primer paso de: ${desc} NO guarda nada: devuelve un resumen y un código de confirmación. ` +
        'Mostrale el resumen al usuario tal cual y preguntale si lo carga.',
      funcion: fPrep,
      parametros: { p_datos: datos },
    },
    {
      nombre: guardar,
      descripcion: `Guarda: ${desc} Usarla SOLO después de preparar_${que} y de que el usuario dijo que sí, con exactamente ` +
        'los mismos datos y el código de confirmación. Si cambió algo, volver a preparar.',
      funcion: fCarga,
      parametros: { p_datos: datos, p_codigo: codigo },
      guarda: true,
    },
  ]
}

const CARGAS: Herramienta[] = [
  ...carga('parte_diario', 'cargar_parte_diario', 'ia_preparar_parte', 'ia_cargar_parte', datosParte,
    'Parte diario de una obra en ejecución: comentario, personas, horas, horas extras, avance y estado. Lo cargan el supervisor de la obra, el líder o el admin. Las fotos se suben desde la app.'),
  ...carga('faltante', 'cargar_faltante', 'ia_preparar_faltante', 'ia_cargar_faltante', datosFaltante,
    'Aviso de faltante de material al líder de operaciones. Lo cargan el supervisor de la obra, el líder o el admin.'),
  ...carga('consulta', 'enviar_consulta', 'ia_preparar_consulta', 'ia_cargar_consulta', datosConsulta,
    'Consulta sobre un proyecto a ventas, arquitectura o el líder de operaciones.'),
  ...carga('respuesta', 'responder_consulta', 'ia_preparar_respuesta', 'ia_cargar_respuesta', datosRespuesta,
    'Respuesta a una consulta sin responder dirigida al área del usuario (el líder y el admin responden cualquiera).'),
]

export const HERRAMIENTAS: Herramienta[] = [
  {
    nombre: 'quien_soy',
    descripcion:
      'Devuelve el nombre, el rol y la empresa del usuario conectado, y qué puede ver según su rol. Llamarla primero si no sabés con quién hablás.',
    funcion: 'ia_quien_soy',
    parametros: {},
  },
  {
    nombre: 'resumen_operativo',
    descripcion:
      'Foto del día: proyectos por etapa, obras atrasadas, faltantes abiertos, consultas sin responder, pedidos a proveedores en rojo o amarillo y desvíos de materiales. Usarla para preguntas generales como "¿cómo venimos?" o "¿qué está trabado?".',
    funcion: 'ia_resumen_operativo',
    parametros: {},
  },
  {
    nombre: 'buscar_proyectos',
    descripcion:
      'Lista proyectos filtrando por texto (cliente, número, nombre), etapa, empresa o supervisor. Devuelve como máximo `limite` filas.',
    funcion: 'ia_buscar_proyectos',
    parametros: {
      p_texto: z.string().optional().describe('Texto a buscar en número, nombre o cliente'),
      p_etapa: z
        .string()
        .optional()
        .describe('Etapa del proyecto, por ejemplo ventas, arquitectura, planificacion, ejecucion, finalizado'),
      p_empresa: z.string().optional().describe('Razón social que vende'),
      p_supervisor: z.string().optional().describe('Nombre del supervisor'),
      p_limite: z.number().int().min(1).max(100).optional().describe('Por defecto 25'),
    },
  },
  {
    nombre: 'ver_proyecto',
    descripcion:
      'Ficha de un proyecto: cliente, producto, etapa, fechas, supervisor, último parte diario, faltantes y consultas abiertas, pedidos a proveedores y estado de la nota de pedido (incluye si hay un cambio esperando aprobación del cliente).',
    funcion: 'ia_ver_proyecto',
    parametros: { p_proyecto: proyecto },
  },
  {
    nombre: 'partes_diarios',
    descripcion:
      'Partes diarios de obra (avance, personas, horas, notas, cantidad de fotos) de un proyecto o de todos los que el usuario ve, entre dos fechas.',
    funcion: 'ia_partes_diarios',
    parametros: {
      p_proyecto: proyecto.optional(),
      p_desde: fecha.optional().describe('Por defecto, hace 7 días'),
      p_hasta: fecha.optional().describe('Por defecto, hoy'),
    },
  },
  {
    nombre: 'desvios_materiales',
    descripcion:
      'Materiales planificados contra usados por proyecto, con el desvío en cantidad. El desvío en USD solo aparece si el usuario es administrador. Mientras la obra sigue muestra solo lo que se pasó; al finalizar compara todo.',
    funcion: 'ia_desvios_materiales',
    parametros: { p_proyecto: proyecto.optional() },
  },
  {
    nombre: 'pedidos_proveedores',
    descripcion:
      'Pedidos a carpintería de aluminio, carpintería de madera y técnicos de aire, con estado, fechas y semáforo (verde, amarillo, rojo) y el motivo de cada alerta.',
    funcion: 'ia_pedidos_proveedores',
    parametros: {
      p_proveedor: z
        .enum(['aluminio', 'madera', 'aire'])
        .optional()
        .describe('Filtrar por tipo de proveedor'),
      p_solo_alertas: z.boolean().optional().describe('true para ver solo amarillos y rojos'),
    },
  },
  {
    nombre: 'faltantes_y_consultas',
    descripcion:
      'Faltantes de obra, errores reportados y consultas entre áreas, con quién los cargó, a quién le toca responder y hace cuánto están abiertos.',
    funcion: 'ia_faltantes_y_consultas',
    parametros: {
      p_proyecto: proyecto.optional(),
      p_solo_abiertos: z.boolean().optional().describe('Por defecto true'),
    },
  },
  {
    nombre: 'embudo_ventas',
    descripcion:
      'Contactos del CRM por etapa (Pre-calificado, Calificado, Presupuesto, Acuerdo mutuo, Ganado, Perdido), con el último presupuesto y los seguimientos vencidos o de hoy. Cada vendedor ve los suyos.',
    funcion: 'ia_embudo_ventas',
    parametros: {
      p_etapa: z.string().optional(),
      p_vendedor: z.string().optional().describe('Nombre del vendedor (solo para líder de ventas o administrador)'),
      p_solo_seguimientos: z.boolean().optional().describe('true para ver solo seguimientos vencidos o de hoy'),
    },
  },
  {
    nombre: 'costeo_proyecto',
    descripcion:
      'Costo por rubro, valor de venta y margen de un proyecto, y gasto real contra presupuesto de obra en USD. Solo para el administrador: a cualquier otro rol le responde que no tiene permiso.',
    funcion: 'ia_costeo_proyecto',
    parametros: { p_proyecto: proyecto },
  },
  {
    nombre: 'preparar_nota_de_pedido',
    descripcion:
      'Primer paso para cargar una nota de pedido. NO guarda nada: arma la nota con los datos, devuelve un resumen, ' +
      'lo que va a faltar completar en la app y un código de confirmación. Antes de llamarla, preguntá lo que falte ' +
      '(cliente, producto, tamaño, unidades, fecha, contacto y lo que pidió el cliente). Después mostrale el resumen al ' +
      'usuario tal cual y preguntale si la carga. Solo admin, líder de operaciones y ventas cargan notas.',
    funcion: 'ia_preparar_nota',
    parametros: { p_datos: datosNota },
  },
  {
    nombre: 'cargar_nota_de_pedido',
    descripcion:
      'Guarda la nota de pedido como BORRADOR en Ventas, a nombre del usuario. Usarla SOLO después de preparar_nota_de_pedido ' +
      'y de que el usuario haya dicho que sí al resumen, con exactamente los mismos datos y el código de confirmación. ' +
      'Si cambió algo, volver a preparar. Después el vendedor la abre en la app, completa lo que falta y la envía.',
    funcion: 'ia_cargar_nota',
    parametros: {
      p_datos: datosNota,
      p_codigo: z.string().min(4).describe('El codigo_confirmacion que devolvió preparar_nota_de_pedido'),
    },
    guarda: true,
  },
  ...CARGAS,
]

export const INSTRUCCIONES = `Asistente de gestión de BoxTainer. Respondé en español rioplatense, claro y corto.
Todo lo que devuelven estas herramientas ya está filtrado por el rol del usuario: no ofrezcas datos que no aparezcan ni supongas montos.
No calcules plata por tu cuenta: los costos, precios y desvíos en USD los calcula la base. Si un dato no está, decilo.
Desde acá se puede cargar: nota de pedido (queda como borrador para revisar en la app), parte diario, faltante de
material, consulta a otra área y respuesta a una consulta. Siempre en dos pasos: primero la herramienta preparar_*,
mostrás el resumen tal cual, y la que guarda solo si el usuario dice que sí. Nunca guardes sin ese sí.
Cualquier otra carga o cambio, por ahora, se hace desde la app.`

function texto(valor: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(valor, null, 2) }] }
}

function error(mensaje: string) {
  return { content: [{ type: 'text' as const, text: mensaje }], isError: true }
}

export function registrarHerramientas(server: McpServer, supabase: SupabaseClient) {
  for (const h of HERRAMIENTAS) {
    server.registerTool(
      h.nombre,
      {
        description: h.descripcion,
        inputSchema: z.object(h.parametros),
        annotations: h.guarda
          ? { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
          : { readOnlyHint: true, openWorldHint: false },
      },
      async (args: Record<string, unknown>) => {
        // Los parámetros vacíos no se mandan: la función usa su valor por defecto.
        const params = Object.fromEntries(
          Object.entries(args ?? {}).filter(([, v]) => v !== undefined && v !== ''),
        )
        const { data, error: err } = await supabase.rpc(h.funcion, params)
        if (err) {
          console.error(`${h.funcion} falló`, err)
          if (err.code === '42501') {
            return error(h.guarda || h.funcion.startsWith('ia_preparar_')
              ? `No tenés permiso para esto con tu rol: ${err.message}`
              : 'No tenés permiso para ver esto con tu rol.')
          }
          if (err.code === 'PGRST202') {
            return error(`La función ${h.funcion} no está instalada en la base (falta correr la migración del asistente).`)
          }
          return error(h.guarda ? `No se pudo guardar: ${err.message}` : `No pude leer los datos: ${err.message}`)
        }
        return texto(data)
      },
    )
  }
}
