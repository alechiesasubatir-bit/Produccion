import type { Database } from '../lib/database.types'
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
