import type { RenglonSM, TipoSM } from '../domain/sobranteMerma'
import { db, fetchAll } from '../lib/supabase'

// Historial › «Merma / Sobrante» (050): lo pendiente de declarar a Macrosoft y las declaraciones hechas.

export type PendienteMacrosoft = RenglonSM & { orden: { tipo: 'Envasado' | 'Fraccionado'; lote: string | null; titulo: string } }

export type DeclaracionMacrosoft = {
  id: string
  tipo: TipoSM
  declarado_at: string
  declarado_email: string | null
  archivo: string
  contenido: string
  renglones: number
}

type OrdenVista = {
  entidad: string
  id: string
  estado: string
  producto: string | null
  presentacion: string | null
  descripcion: string | null
  lote: string | null
  lote_doc: string | null
}

/** Todos los renglones sin declarar (sin rango de fechas), menos los de órdenes canceladas. */
export async function pendientesMacrosoft(): Promise<PendienteMacrosoft[]> {
  const renglones = await fetchAll<RenglonSM>((from, to) =>
    db.from('sobrantes_mermas').select('*').is('declaracion_id', null).order('cargado_at').range(from, to) as never,
  )
  const ids = [...new Set(renglones.map((r) => r.entidad_id))]
  if (ids.length === 0) return []
  const ordenes = new Map<string, OrdenVista>()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db
      .from('v_historial')
      .select('entidad, id, estado, producto, presentacion, descripcion, lote, lote_doc')
      .in('id', ids.slice(i, i + 100))
    if (error) throw error
    for (const o of (data ?? []) as OrdenVista[]) ordenes.set(`${o.entidad}:${o.id}`, o)
  }
  return renglones.flatMap((r) => {
    const o = ordenes.get(`${r.entidad}:${r.entidad_id}`)
    if (o?.estado === 'cancelado') return []
    const titulo = o ? o.descripcion?.trim() || [o.producto, o.presentacion].filter(Boolean).join(' ') || '—' : '—'
    return [{ ...r, orden: { tipo: r.entidad === 'fraccionado' ? 'Fraccionado' : 'Envasado', lote: o?.lote_doc ?? o?.lote ?? null, titulo } }]
  })
}

/** Las declaraciones del rango (días de Montevideo, hasta inclusive), lo más nuevo primero. */
export async function declaracionesDelRango(desde: string, hasta: string): Promise<DeclaracionMacrosoft[]> {
  const fin = new Date(`${hasta}T00:00:00-03:00`)
  fin.setUTCDate(fin.getUTCDate() + 1)
  const { data, error } = await db
    .from('declaraciones_macrosoft')
    .select('*')
    .gte('declarado_at', `${desde}T00:00:00-03:00`)
    .lt('declarado_at', fin.toISOString())
    .order('declarado_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as DeclaracionMacrosoft[]
}

/** Baja el TXT tal cual (CRLF incluidos) a la carpeta de descargas del navegador. */
export function bajarTxt(archivo: string, contenido: string): void {
  const url = URL.createObjectURL(new Blob([contenido], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = archivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
