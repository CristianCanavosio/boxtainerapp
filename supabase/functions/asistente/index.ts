// Conector MCP de BoxTainer Gestión Pro.
//
// Claude (o ChatGPT, Cursor, etc.) se conecta a esta función. Antes de la primera
// consulta, el usuario inicia sesión con su cuenta de la app y aprueba el acceso en
// /oauth/consent. Desde ahí cada pregunta viaja con el token de ese usuario y la base
// le aplica los mismos permisos por rol que en la app.
//
// Dirección para agregar en Claude: https://<proyecto>.supabase.co/functions/v1/asistente

import { pipeline } from 'npm:@supabase/middleware@1.0.0'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1.10.0'
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@2.0.0'

import { INSTRUCCIONES, registrarHerramientas } from './herramientas.ts'

const NOMBRE = Deno.env.get('MCP_SERVER_NAME') ?? 'boxtainer'

Deno.serve(
  pipeline(
    [withOAuthProtectedResource(), withSupabase({ auth: 'user' })],
    async (req, { supabase }) => {
      const handler = createMcpHandler(
        () => {
          const server = new McpServer(
            { name: NOMBRE, version: '0.3.0' },
            { instructions: INSTRUCCIONES },
          )
          registrarHerramientas(server, supabase)
          return server
        },
        { onerror: (error) => console.error('Falló un pedido MCP', error) },
      )
      return handler.fetch(req)
    },
  ),
)
