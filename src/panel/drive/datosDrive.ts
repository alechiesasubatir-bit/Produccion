import { db, supabase } from '../../lib/supabase'
import { armarComprobante } from '../comprobante/armarComprobante'
import { descargar, type RefComprobante } from '../comprobante/datosComprobante'

export type Envio = {
  id: string
  clase: 'original' | 'final' | 'etiqueta'
  carpeta: string
  documento_id: string | null
  entidad: 'fabricacion' | 'envasado' | 'fraccionado' | null
  entidad_id: string | null
  /** Etiqueta de pallet (052): el pallet y el día (AAAA-MM-DD) de su carpeta en ETIQUETAS. */
  pallet_id?: string | null
  subcarpeta?: string | null
  nombre: string
  drive_id: string | null
  version: number
}
export type EstadoDrive = { pendiente: boolean; drive_url: string | null; ultimo_error: string | null; id: string }

type Resultado = { ok: boolean; codigo?: string; detalle?: string; envio?: Envio | null }

// Un RPC drive_* devuelve {ok:false, codigo, detalle} en vez de fallar: se vuelve excepción.
async function rpc(nombre: string, args?: Record<string, unknown>): Promise<Resultado> {
  const { data, error } = await db.rpc(nombre as never, args as never)
  if (error) throw new Error(error.message)
  const r = (data ?? {}) as Resultado
  if (!r.ok) throw new Error(r.detalle ?? r.codigo ?? 'Error de Drive')
  return r
}

export const claveFinal = (ref: RefComprobante): string => ('documentoId' in ref ? `final:doc:${ref.documentoId}` : `final:${ref.entidad}:${ref.id}`)

export async function tomar(): Promise<Envio | null> {
  return (await rpc('drive_tomar')).envio ?? null
}

export async function listo(e: Envio, r: { drive_id: string; url: string }): Promise<void> {
  await rpc('drive_listo', { p_id: e.id, p_version: e.version, p_drive_id: r.drive_id, p_url: r.url })
}

export async function fallo(id: string, error: string): Promise<void> {
  await rpc('drive_fallo', { p_id: id, p_error: error })
}

export async function reintentar(id: string): Promise<void> {
  await rpc('drive_reintentar', { p_id: id })
}

// base64 por tramos: String.fromCharCode(...bytes) desborda la pila con PDFs grandes.
function aBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export async function subir(e: Envio, pdf: Uint8Array): Promise<{ drive_id: string; url: string }> {
  const { data, error } = await supabase.functions.invoke('subir-drive', {
    body: { envio: e.id, carpeta: e.carpeta, subcarpeta: e.subcarpeta ?? null, nombre: e.nombre, drive_id: e.drive_id, pdf: aBase64(pdf) },
  })
  if (error) {
    let texto = error.message
    const ctx = (error as { context?: unknown }).context
    if (ctx instanceof Response) {
      try {
        const j = (await ctx.json()) as { error?: string }
        if (j.error) texto = j.error
      } catch {
        // sin cuerpo legible: queda el mensaje del cliente
      }
    }
    throw new Error(texto)
  }
  const r = data as { ok: boolean; drive_id?: string; url?: string; error?: string }
  if (!r?.ok || !r.drive_id || !r.url) throw new Error(r?.error ?? 'Respuesta inválida de Drive')
  return { drive_id: r.drive_id, url: r.url }
}

// La etiqueta del pallet con los datos de hoy de su orden (como la que se reimprime desde el Historial).
async function bytesEtiqueta(e: Envio): Promise<Uint8Array> {
  const p = await db.from('pallets').select('*').eq('id', e.pallet_id!).maybeSingle()
  if (p.error) throw new Error(p.error.message)
  if (!p.data) throw new Error('No se encontró el pallet')
  const pallet = p.data as { entidad: 'envasado' | 'fraccionado'; entidad_id: string; numero: number; unidades: number; declarado_at: string }
  const o = await db
    .from('v_historial')
    .select('entidad, producto, presentacion, descripcion, lote, lote_doc')
    .eq('entidad', pallet.entidad)
    .eq('id', pallet.entidad_id)
    .maybeSingle()
  if (o.error) throw new Error(o.error.message)
  if (!o.data) throw new Error('No se encontró la orden del pallet')
  const [{ datosEtiqueta }, { generarEtiquetaPallet }] = await Promise.all([
    import('../../domain/etiquetaPallet'),
    import('../etiquetaPallet'),
  ])
  return generarEtiquetaPallet(datosEtiqueta(o.data as Parameters<typeof datosEtiqueta>[0], pallet))
}

export async function bytesDe(e: Envio): Promise<Uint8Array> {
  if (e.clase === 'etiqueta') return bytesEtiqueta(e)
  if (e.clase === 'original') {
    const { data, error } = await db.from('documentos').select('ruta').eq('id', e.documento_id!)
    if (error) throw new Error(error.message)
    const ruta = (data as { ruta: string }[] | null)?.[0]?.ruta
    if (!ruta) throw new Error('No se encontró el documento original')
    const blob = await descargar(ruta)
    if (!blob) throw new Error('No se pudo bajar el PDF original')
    return new Uint8Array(await blob.arrayBuffer())
  }
  const ref: RefComprobante = e.documento_id ? { documentoId: e.documento_id } : { entidad: e.entidad!, id: e.entidad_id! }
  return (await armarComprobante(ref)).bytes
}

export async function estadosDrive(claves: string[]): Promise<Map<string, EstadoDrive>> {
  if (!claves.length) return new Map()
  const { data, error } = await db.from('drive_envios').select('id, clave, pendiente, drive_url, ultimo_error').in('clave', claves)
  if (error) throw new Error(error.message)
  const filas = (data ?? []) as (EstadoDrive & { clave: string })[]
  return new Map(filas.map((f) => [f.clave, { id: f.id, pendiente: f.pendiente, drive_url: f.drive_url, ultimo_error: f.ultimo_error }]))
}
