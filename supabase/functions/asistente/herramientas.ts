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
}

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
]

export const INSTRUCCIONES = `Asistente de gestión de BoxTainer. Respondé en español rioplatense, claro y corto.
Todo lo que devuelven estas herramientas ya está filtrado por el rol del usuario: no ofrezcas datos que no aparezcan ni supongas montos.
No calcules plata por tu cuenta: los costos, precios y desvíos en USD los calcula la base. Si un dato no está, decilo.
Estas herramientas solo leen. Si te piden cargar o cambiar algo, explicá que por ahora se hace desde la app.`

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
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (args: Record<string, unknown>) => {
        // Los parámetros vacíos no se mandan: la función usa su valor por defecto.
        const params = Object.fromEntries(
          Object.entries(args ?? {}).filter(([, v]) => v !== undefined && v !== ''),
        )
        const { data, error: err } = await supabase.rpc(h.funcion, params)
        if (err) {
          console.error(`${h.funcion} falló`, err)
          if (err.code === '42501') return error('No tenés permiso para ver esto con tu rol.')
          if (err.code === 'PGRST202') {
            return error(`La función ${h.funcion} no está instalada en la base (falta correr la migración del asistente).`)
          }
          return error(`No pude leer los datos: ${err.message}`)
        }
        return texto(data)
      },
    )
  }
}
