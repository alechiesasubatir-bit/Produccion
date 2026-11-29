import type { Database } from '../lib/database.types'
import { db, fetchAll } from '../lib/supabase'
import { useRealtime } from '../lib/useRealtime'

export type EstadoTanqueFila = Database['produccion']['Views']['v_tanque_estado']['Row']

const cargarTanques = () =>
  fetchAll<EstadoTanqueFila>((from, to) => db.from('v_tanque_estado').select('*').order('orden').range(from, to))

// Estado de los tanques en vivo (catálogo de tanques y productos incluidos).
export function useTanques() {
  return useRealtime('v_tanque_estado', cargarTanques, ['fabricaciones', 'envasados', 'tanques', 'productos', 'controles'])
}
