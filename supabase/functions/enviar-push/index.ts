// Edge Function enviar-push (035): manda una notificación Web Push a cada dispositivo registrado
// de los usuarios panel/admin y encargada. La llama la base (produccion._push vía pg_net) con la
// clave compartida en el encabezado x-clave; push_destinos() la valida y devuelve los destinos.
// Secreto requerido: VAPID_PRIVATE_KEY (par de la clave pública de abajo, igual a src/lib/push.ts).
// Se despliega con verify_jwt = false: la autenticación es la clave.
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const VAPID_PUBLICA = 'BDgvIHxTJmrhCWC7sROgLeY7LZQ7vMUlJ749GGNVd-IITFtSQmyz19sizEPymN3S9BFBn9_EtbxEhtJwGyzqXjY'
const CONTACTO = 'https://alechiesasubatir-bit.github.io/Produccion/'

type Destino = { endpoint: string; p256dh: string; auth: string }
type Aviso = { titulo?: string; cuerpo?: string; tag?: string | null; url?: string | null }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('método no permitido', { status: 405 })

  const privada = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!privada) return new Response('falta VAPID_PRIVATE_KEY', { status: 500 })
  webpush.setVapidDetails(CONTACTO, VAPID_PUBLICA, privada)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    db: { schema: 'produccion' },
    auth: { persistSession: false },
  })
  const { data, error } = await admin.rpc('push_destinos', { p_clave: req.headers.get('x-clave') ?? '' })
  if (error) return new Response(error.message, { status: 500 })
  if (data === null) return new Response('clave inválida', { status: 401 })

  const aviso = (await req.json().catch(() => ({}))) as Aviso
  const carga = JSON.stringify({
    titulo: aviso.titulo ?? 'Control de Producción',
    cuerpo: aviso.cuerpo ?? '',
    tag: aviso.tag ?? null,
    url: aviso.url ?? null,
  })

  const destinos = data as Destino[]
  const bajas: string[] = []
  const fallas: string[] = []
  await Promise.all(
    destinos.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, carga, {
          TTL: 6 * 60 * 60,
          urgency: 'high',
        })
      } catch (e) {
        const codigo = (e as { statusCode?: number }).statusCode
        // 404/410: el navegador dio de baja la suscripción (desinstalada, permiso quitado…)
        if (codigo === 404 || codigo === 410) bajas.push(d.endpoint)
        else fallas.push(`${codigo ?? '?'} ${new URL(d.endpoint).host}`)
      }
    }),
  )
  if (bajas.length) await admin.from('push_suscripciones').delete().in('endpoint', bajas)
  if (fallas.length) console.warn('push con fallas:', fallas)

  return Response.json({ destinos: destinos.length, bajas: bajas.length, fallas: fallas.length })
})
