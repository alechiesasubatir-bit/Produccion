import type { Database } from '../lib/database.types'
import type { TramoNombre } from '../domain/quienesPallet'
import { db, fetchAll } from '../lib/supabase'

// Pallets disponibles (039): los de una orden (detalle e Historial) y los pendientes de todas (Flujo y Monitor).
export type Pallet = Database['produccion']['Tables']['pallets']['Row']

export async function palletsDe(entidad: 'envasado' | 'fraccionado', id: string): Promise<Pallet[]> {
  const { data, error } = await db.from('pallets').select('*').eq('entidad', entidad).eq('entidad_id', id).order('numero')
  if (error) throw error
  return (data ?? []) as Pallet[]
}

export const palletsPendientes = (): Promise<Pallet[]> =>
  fetchAll<Pallet>((from, to) => db.from('pallets').select('*').is('retirado_at', null).order('declarado_at').range(from, to))

/** Unidades pendientes por orden (entidad_id → suma). */
export function pendientesPorOrden(pallets: Pallet[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const p of pallets) if (!p.retirado_at) m.set(p.entidad_id, (m.get(p.entidad_id) ?? 0) + p.unidades)
  return m
}

/** Un pallet con los datos de su orden, para la pestaña Pallets del Historial. */
export type PalletConOrden = Pallet & {
  orden: {
    entidad: 'envasado' | 'fraccionado'
    id: string
    producto: string | null
    presentacion: string | null
    descripcion: string | null
    lote: string | null
    lote_doc: string | null
    color: string | null
  } | null
}

/** Los pallets declarados entre dos días (de Montevideo, inclusive), los más nuevos primero. */
export async function palletsDelRango(desde: string, hasta: string): Promise<PalletConOrden[]> {
  const fin = new Date(`${hasta}T00:00:00-03:00`)
  fin.setUTCDate(fin.getUTCDate() + 1)
  const pallets = await fetchAll<Pallet>((from, to) =>
    db
      .from('pallets')
      .select('*')
      .gte('declarado_at', `${desde}T00:00:00-03:00`)
      .lt('declarado_at', fin.toISOString())
      .order('declarado_at', { ascending: false })
      .range(from, to),
  )
  const ids = [...new Set(pallets.map((p) => p.entidad_id))]
  if (ids.length === 0) return []
  const { data, error } = await db
    .from('v_historial')
    .select('entidad, id, producto, presentacion, descripcion, lote, lote_doc, color')
    .in('id', ids)
  if (error) throw error
  const ordenes = new Map((data ?? []).map((o) => [`${o.entidad}:${o.id}`, o as NonNullable<PalletConOrden['orden']>]))
  return pallets.map((p) => ({ ...p, orden: ordenes.get(`${p.entidad}:${p.entidad_id}`) ?? null }))
}

/** Los tramos de las operarias en la orden, con su nombre: de quién puede ser un pallet y quién estaba al declararlo. */
export async function tramosDe(entidad: 'envasado' | 'fraccionado', id: string): Promise<TramoNombre[]> {
  const [tramos, operarias] = await Promise.all([
    db.from('participaciones').select('empleado_id, desde, hasta').eq('entidad', entidad).eq('entidad_id', id),
    db.from('v_nombres_operarias').select('empleado_id, nombre'),
  ])
  if (tramos.error) throw tramos.error
  if (operarias.error) throw operarias.error
  const nombres = new Map((operarias.data ?? []).map((o) => [o.empleado_id, o.nombre]))
  return (tramos.data ?? []).map((t) => ({ empleado_id: t.empleado_id, nombre: nombres.get(t.empleado_id) ?? 'Operaria', desde: t.desde, hasta: t.hasta }))
}
