// Función "leer-presupuesto" (Supabase Edge Function) — Compras, pedido de Cristian 17/12/2026.
// Recibe la foto o el PDF del presupuesto de un proveedor y devuelve los datos para completar el
// formulario: proveedor, total en pesos, entrega y nota. Lo lee Claude (API de Anthropic).
// La persona revisa lo que se completó antes de guardar: la función no guarda nada.
//
// Solo la usan quienes cargan compras (pañol, líder, Administración, administrador): se controla con la
// sesión del usuario (función pide_compras de la migración 0064). Dejar "Verify JWT" prendido.
// Secreto de la función (Edge Functions → Secrets): ANTHROPIC_API_KEY.
import Anthropic from "npm:@anthropic-ai/sdk@1.21.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ESQUEMA = {
  type: "object",
  additionalProperties: false,
  required: ["proveedor", "total_ars", "entrega", "nota", "legible"],
  properties: {
    legible: { type: "boolean", description: "false si no es un presupuesto o no se puede leer" },
    proveedor: { type: "string", description: "Razón social o nombre comercial del proveedor que emite el presupuesto. Vacío si no figura." },
    total_ars: { type: ["number", "null"], description: "Total final a pagar en pesos argentinos, con IVA si está incluido. null si no figura o está en otra moneda." },
    entrega: { type: "string", description: "Plazo o fecha de entrega, forma de entrega o validez, en pocas palabras. Vacío si no figura." },
    nota: { type: "string", description: "Dato útil corto: moneda distinta, si el total no incluye IVA, forma de pago. Vacío si no hay." },
  },
};

const PEDIDO = `Es el presupuesto de un proveedor para una empresa argentina que fabrica módulos con contenedores.
Leé el documento y devolvé los datos pedidos. No inventes: si un dato no figura, dejalo vacío (o null el total).
El total es el importe final a pagar (si hay subtotal, IVA y total, usá el total). Los números argentinos usan
punto para miles y coma para decimales: "1.234.567,89" es 1234567.89. Si el total está en dólares, total_ars = null
y aclaralo en nota. El proveedor es quien emite el presupuesto, no el cliente al que va dirigido.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Usar POST" }, 405);

  const clave = Deno.env.get("ANTHROPIC_API_KEY");
  if (!clave) return json({ error: "Falta configurar la lectura automática (clave ANTHROPIC_API_KEY)." }, 503);

  // Quien llama tiene que poder cargar compras
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: puede, error: errPuede } = await sb.rpc("pide_compras");
  if (errPuede || !puede) return json({ error: "No tenés permiso para cargar compras." }, 403);

  let tipo = "", datos = "";
  try {
    const b = await req.json();
    tipo = String(b.tipo || ""); datos = String(b.datos || "");
  } catch { return json({ error: "Pedido inválido" }, 400); }
  if (!datos || datos.length > 20_000_000) return json({ error: "Falta el archivo o es muy grande" }, 400);

  let bloque: Anthropic.Beta.BetaContentBlockParam;
  if (tipo === "application/pdf") {
    bloque = { type: "document", source: { type: "base64", media_type: "application/pdf", data: datos } };
  } else if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(tipo)) {
    bloque = { type: "image", source: { type: "base64", media_type: tipo as "image/jpeg", data: datos } };
  } else {
    return json({ error: "Solo se leen fotos y PDF. Los Excel se completan a mano." }, 400);
  }

  const client = new Anthropic({ apiKey: clave });
  try {
    const r = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: [bloque, { type: "text", text: PEDIDO }] }],
    });
    if (r.stop_reason === "refusal") return json({ error: "No se pudo leer este archivo." }, 422);
    const texto = r.content.find((c) => c.type === "text");
    if (!texto || texto.type !== "text") return json({ error: "No se pudo leer este archivo." }, 422);
    const out = JSON.parse(texto.text);
    if (!out.legible) return json({ error: "No parece un presupuesto legible. Completalo a mano." }, 422);
    return json({
      proveedor: String(out.proveedor || "").slice(0, 120),
      total_ars: typeof out.total_ars === "number" && out.total_ars >= 0 ? out.total_ars : null,
      entrega: String(out.entrega || "").slice(0, 80),
      nota: String(out.nota || "").slice(0, 300),
    });
  } catch (e) {
    console.error("leer-presupuesto", e);
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Muchas lecturas seguidas: probá en un minuto." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "La clave de lectura automática no es válida." }, 503);
    return json({ error: "No se pudo leer el archivo. Completalo a mano." }, 502);
  }
});
