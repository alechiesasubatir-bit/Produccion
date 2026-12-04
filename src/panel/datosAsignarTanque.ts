import { db } from '../lib/supabase'

export type TanqueElegible = { tanque_id: string; codigo: string; capacidad_l: number; estado: string }

// Tanques activos con su estado, para asignarle uno a una fabricación en cola (029).
export async function cargarTanques(): Promise<TanqueElegible[]> {
  const { data, error } = await db.from('v_tanque_estado').select('tanque_id, codigo, capacidad_l, estado').order('orden')
  if (error) throw error
  return (data ?? []) as TanqueElegible[]
}
