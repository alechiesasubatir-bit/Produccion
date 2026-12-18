// Edge Function subir-drive: recibe un PDF del panel (base64) y lo manda a un Apps Script que corre
// como el usuario dueño del Drive, que lo guarda (o reemplaza) en la carpeta pedida.
// Solo pasa quien cumple produccion.drive_puede() (panel o encargada).
// Secretos requeridos: DRIVE_SCRIPT_URL (URL de la aplicación web del Apps Script) y DRIVE_SCRIPT_CLAVE
// (la misma clave que la propiedad CLAVE del script). Nunca van al repo ni al front.
// Se despliega con verify_jwt = true.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { destino, validarPedido } from './carpetas.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function responder(cuerpo: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return responder({ ok: false, error: 'método no permitido' }, 405)

  // Quien llama: el cliente usa su propio JWT, así drive_puede() ve al usuario real.
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    db: { schema: 'produccion' },
    auth: { persistSession: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: puede, error: errPuede } = await sb.rpc('drive_puede')
  if (errPuede || puede !== true) return responder({ ok: false, error: 'sin permiso' }, 403)

  const v = validarPedido(await req.json().catch(() => null))
  if (!v.ok) return responder({ ok: false, error: v.error }, 400)
  const { envio, nombre, drive_id, pdf } = v.pedido
  const { carpeta, ruta } = destino(v.pedido)

  const url = Deno.env.get('DRIVE_SCRIPT_URL')
  if (!url) return responder({ ok: false, error: 'falta DRIVE_SCRIPT_URL' }, 500)
  const clave = Deno.env.get('DRIVE_SCRIPT_CLAVE')
  if (!clave) return responder({ ok: false, error: 'falta DRIVE_SCRIPT_CLAVE' }, 500)

  try {
    // Apps Script responde con un redirect: hay que seguirlo.
    const r = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      body: JSON.stringify({ clave, envio, carpeta, ruta, nombre, drive_id, pdf }),
    })
    const j = await r.json().catch(() => null)
    if (j && j.ok === true && typeof j.id === 'string') return responder({ ok: true, drive_id: j.id, url: j.url })
    return responder({ ok: false, error: (j && j.error) || `respuesta inesperada del script (${r.status})` }, 502)
  } catch (e) {
    return responder({ ok: false, error: e instanceof Error ? e.message : 'no se pudo llamar al script' }, 502)
  }
})
