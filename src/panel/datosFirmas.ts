import type { ParametrosEnviados } from '../domain/control'
import type { Resultado } from '../lib/acciones'
import type { Database } from '../lib/database.types'
import { mensajeError } from '../lib/errores'
import { modoDemo } from '../lib/modoDemo'
import { db, supabase } from '../lib/supabase'

// Firmas de las personas habilitadas para liberar (037): usuarios del panel y encargadas.
export type Firma = Database['produccion']['Tables']['firmas']['Row']

const MAX_BYTES = 1024 * 1024
const TIPOS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' }
export const ERROR_IMAGEN = 'La firma tiene que ser JPG o PNG de hasta 1 MB.'

/** null si sirve; si no, el mensaje para mostrar. */
export function validarImagenFirma(f: File): string | null {
  return TIPOS[f.type] && f.size <= MAX_BYTES ? null : ERROR_IMAGEN
}

export async function listarFirmas(): Promise<Firma[]> {
  const { data, error } = await db.from('firmas').select('*').eq('activo', true).order('nombre')
  if (error) throw error
  return (data ?? []) as Firma[]
}

/** La firma de quien está usando el panel (su usuario) o de la encargada elegida en «¿Quién sos?». */
export async function miFirma(p: { empleado?: string }): Promise<{ id: string; nombre: string } | null> {
  // La DEMO no tiene usuarios ni firmas: libera con una firma de prueba.
  if (modoDemo) return { id: 'demo', nombre: 'Firma de prueba' }
  let q = db.from('firmas').select('id, nombre').eq('activo', true)
  if (p.empleado) q = q.eq('empleado_id', p.empleado)
  else {
    const { data } = await supabase.auth.getUser()
    if (!data.user) return null
    q = q.eq('perfil_id', data.user.id)
  }
  const { data, error } = await q.maybeSingle()
  if (error) throw error
  return (data as { id: string; nombre: string } | null) ?? null
}

/** Lo que envió la fabricante para esta fabricación (null si todavía nada). */
export async function parametrosEnviadosDe(fabricacionId: string): Promise<ParametrosEnviados | null> {
  const { data, error } = await db.from('parametros_enviados').select('*').eq('fabricacion_id', fabricacionId).maybeSingle()
  if (error) throw error
  return (data as ParametrosEnviados | null) ?? null
}

/** Quiénes pueden tener firma: usuarios del panel y encargadas activas. */
export async function personasHabilitables(): Promise<{
  usuarios: { id: string; email: string | null; nombre: string | null }[]
  encargadas: { empleado_id: string; nombre: string }[]
}> {
  const [u, e] = await Promise.all([
    db.rpc('listar_usuarios'),
    db.from('v_operarias').select('empleado_id, nombre, rol').eq('rol', 'encargada').order('nombre'),
  ])
  if (u.error) throw u.error
  if (e.error) throw e.error
  const usuarios = ((u.data ?? []) as { id: string; email: string | null; nombre: string | null; rol: string; rol_produccion: string | null; activo: boolean }[])
    .filter((x) => x.activo && (x.rol === 'admin' || x.rol_produccion === 'panel'))
    .map(({ id, email, nombre }) => ({ id, email, nombre }))
  return { usuarios, encargadas: (e.data ?? []) as { empleado_id: string; nombre: string }[] }
}

/** Sube la imagen (archivo nuevo cada vez: las liberaciones viejas conservan la suya) y la registra. */
export async function subirFirma(p: { perfil?: string; empleado?: string; nombre: string; archivo: File }): Promise<Resultado> {
  const invalida = validarImagenFirma(p.archivo)
  if (invalida) return { ok: false, codigo: 'DATOS_INVALIDOS', texto: invalida }
  const persona = p.perfil ?? p.empleado
  const ruta = `${persona}/${Date.now()}.${TIPOS[p.archivo.type]}`
  try {
    const subida = await supabase.storage.from('firmas').upload(ruta, p.archivo, { contentType: p.archivo.type })
    if (subida.error) return { ok: false, ...mensajeError(subida.error) }
    const { data, error } = await db.rpc('guardar_firma', {
      p_perfil: p.perfil ?? null,
      p_empleado: p.empleado ?? null,
      p_nombre: p.nombre,
      p_archivo: ruta,
    })
    if (error) return { ok: false, ...mensajeError(error) }
    const r = data as { ok?: boolean } | null
    return r?.ok ? { ok: true } : { ok: false, ...mensajeError(r) }
  } catch (e) {
    return { ok: false, ...mensajeError(e) }
  }
}

export async function quitarFirma(id: string): Promise<Resultado> {
  const { data, error } = await db.rpc('quitar_firma', { p_id: id })
  if (error) return { ok: false, ...mensajeError(error) }
  const r = data as { ok?: boolean } | null
  return r?.ok ? { ok: true } : { ok: false, ...mensajeError(r) }
}

/** URL temporal para ver la imagen (el bucket es privado). */
export async function urlFirma(archivo: string): Promise<string | null> {
  const { data } = await supabase.storage.from('firmas').createSignedUrl(archivo, 600)
  return data?.signedUrl ?? null
}
