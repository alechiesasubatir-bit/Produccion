import type { Database } from '../lib/database.types'
import { hoyMontevideo } from './historial'

export type Etiquetado = Database['produccion']['Views']['v_etiquetados']['Row']

export const claveOrigen = (e: { origen_entidad: string; origen_id: string }): string => `${e.origen_entidad}:${e.origen_id}`

export function porOrigen(lista: Etiquetado[]): Map<string, Etiquetado[]> {
  const m = new Map<string, Etiquetado[]>()
  for (const e of lista) {
    const k = claveOrigen(e)
    const l = m.get(k)
    if (l) l.push(e)
    else m.set(k, [e])
  }
  return m
}

export const pendiente = (e: Etiquetado): boolean => e.estado === 'cola' || e.estado === 'activo' || e.estado === 'pausado'

/** Nombre de la etiqueta del catálogo, o null si la vista puso el genérico «producto · presentación» (062). */
export const etiquetaPropia = (e: Pick<Etiquetado, 'etiqueta' | 'producto' | 'presentacion'>): string | null => {
  const generico = [e.producto, e.presentacion].filter(Boolean).join(' · ') || 'Etiquetado'
  return e.etiqueta && e.etiqueta !== generico ? e.etiqueta : null
}

/** La orden terminó y su etiquetado no (063): «Falta etiquetado». */
export const faltaEtiquetado = (orden: { entidad: string; id: string; estado: string }, etiquetados: Etiquetado[]): boolean =>
  orden.estado === 'finalizado' && etiquetados.some((e) => e.origen_entidad === orden.entidad && e.origen_id === orden.id && pendiente(e))

/** Suma de lo hecho y lo pedido; las canceladas no cuentan. */
export function progreso(lista: Etiquetado[]): { hecho: number; total: number } {
  let hecho = 0
  let total = 0
  for (const e of lista) {
    if ((e.estado as string) === 'cancelado') continue
    hecho += e.hecho
    total += e.cantidad
  }
  return { hecho, total }
}

/** `hoy` es AAAA-MM-DD en hora de Montevideo. */
export function resumenEtiquetas(lista: Etiquetado[], hoy: string) {
  const enCurso = lista
    .filter((e) => e.estado === 'activo' || e.estado === 'pausado')
    .sort((a, b) => Number(b.corriendo) - Number(a.corriendo) || a.created_at.localeCompare(b.created_at))
  const pendientes = lista.filter((e) => e.estado === 'cola').sort((a, b) => a.created_at.localeCompare(b.created_at))
  const terminadasHoy = lista.filter((e) => e.estado === 'finalizado' && e.fin !== null && hoyMontevideo(new Date(e.fin)) === hoy)
  return { enCurso, pendientes, terminadasHoy }
}

/** Estado para el chip: un etiquetado activo dice «Etiquetando», no «Envasando». */
export const estadoChip = (entidad: string, estado: string): string =>
  entidad === 'etiquetado' && estado === 'activo' ? 'etiquetando' : estado
