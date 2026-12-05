import { db } from './supabase'

// Clave pública VAPID (la privada vive solo como secreto de la función enviar-push).
export const VAPID_PUBLICA = 'BDgvIHxTJmrhCWC7sROgLeY7LZQ7vMUlJ749GGNVd-IITFtSQmyz19sizEPymN3S9BFBn9_EtbxEhtJwGyzqXjY'

export type EstadoPush =
  | 'no-soportado' // navegador sin push
  | 'instalar-ios' // iPhone/iPad en Safari: primero hay que agregarla a la pantalla de inicio
  | 'bloqueado' // el permiso se negó: solo se cambia desde el navegador
  | 'apagado'
  | 'activo'

type Entorno = {
  ua: string
  standalone: boolean
  tienePush: boolean
  permiso: NotificationPermission | null
  suscripto: boolean
}

export function esIOS(ua: string): boolean {
  // iPadOS se presenta como Mac: se reconoce por la pantalla táctil.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
}

/** Decide qué ofrecer según el navegador. Pura: se prueba sin navegador. */
export function decidirEstado(e: Entorno): EstadoPush {
  if (esIOS(e.ua) && !e.standalone) return 'instalar-ios'
  if (!e.tienePush || e.permiso === null) return 'no-soportado'
  if (e.permiso === 'denied') return 'bloqueado'
  return e.permiso === 'granted' && e.suscripto ? 'activo' : 'apagado'
}

export function enModoApp(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

function tienePush(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function base64UrlABytes(b64: string): Uint8Array<ArrayBuffer> {
  const relleno = '='.repeat((4 - (b64.length % 4)) % 4)
  const crudo = atob((b64 + relleno).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(crudo.length))
  for (let i = 0; i < crudo.length; i++) bytes[i] = crudo.charCodeAt(i)
  return bytes
}

/** Registra el service worker (instalable + push). Solo en el sitio publicado. */
export function registrarServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || navigator.webdriver) return
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {})
}

async function suscripcionActual(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
  return (await reg?.pushManager.getSubscription()) ?? null
}

export async function leerEstadoPush(): Promise<EstadoPush> {
  const soporta = tienePush()
  return decidirEstado({
    ua: navigator.userAgent,
    standalone: enModoApp(),
    tienePush: soporta,
    permiso: soporta ? Notification.permission : null,
    suscripto: soporta ? !!(await suscripcionActual().catch(() => null)) : false,
  })
}

async function guardar(s: PushSubscription) {
  const j = s.toJSON()
  const { error } = await db.rpc('guardar_suscripcion', {
    p_endpoint: s.endpoint,
    p_p256dh: j.keys?.p256dh ?? '',
    p_auth: j.keys?.auth ?? '',
    p_dispositivo: navigator.userAgent.slice(0, 300),
  })
  if (error) throw new Error(error.message)
}

/** Pide el permiso (tiene que llamarse desde un toque: iPhone lo exige) y registra este dispositivo. */
export async function activarPush(): Promise<EstadoPush> {
  const permiso = await Notification.requestPermission()
  if (permiso !== 'granted') return permiso === 'denied' ? 'bloqueado' : 'apagado'
  const reg =
    (await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)) ??
    (await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }))
  await navigator.serviceWorker.ready
  const s =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlABytes(VAPID_PUBLICA) }))
  await guardar(s)
  return 'activo'
}

export async function desactivarPush(): Promise<EstadoPush> {
  const s = await suscripcionActual()
  if (s) {
    await db.rpc('quitar_suscripcion', { p_endpoint: s.endpoint })
    await s.unsubscribe()
  }
  return 'apagado'
}

/** Si el dispositivo ya estaba suscripto, vuelve a guardarlo (por si cambió de usuario o la base lo dio de baja). */
export async function refrescarSuscripcion() {
  if (!tienePush() || Notification.permission !== 'granted') return
  const s = await suscripcionActual().catch(() => null)
  if (s) await guardar(s).catch(() => {})
}

// ---- Instalar (Android / PC con Chrome o Edge) ----------------------------------------------------
// El navegador avisa una sola vez y temprano (beforeinstallprompt): se guarda acá para ofrecer
// «Instalar app» cuando el botón se muestre.
type PedidoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let pedidoInstalar: PedidoInstalar | null = null
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())

export function escucharInstalacion() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    pedidoInstalar = e as PedidoInstalar
    avisar()
  })
  window.addEventListener('appinstalled', () => {
    pedidoInstalar = null
    avisar()
  })
}

export const puedeInstalar = () => pedidoInstalar !== null

export function alCambiarInstalable(f: () => void) {
  oyentes.add(f)
  return () => void oyentes.delete(f)
}

export async function instalarApp() {
  const p = pedidoInstalar
  if (!p) return
  await p.prompt()
  await p.userChoice.catch(() => null)
  pedidoInstalar = null
  avisar()
}
