import type { FilaFlujo } from '../domain/flujo'
import { candidatasDe, type Candidata } from './asignar'
import { db, fetchAll } from '../lib/supabase'

export type OperariaNombre = { empleado_id: string; nombre: string }

export const cargarFlujo = () =>
  fetchAll<FilaFlujo>((from, to) => db.from('v_flujo').select('*').order('created_at').range(from, to))
export const cargarOperarias = () =>
  fetchAll<OperariaNombre>((from, to) => db.from('v_operarias').select('empleado_id, nombre').range(from, to))

// Operarias asignables a envasado/fraccionado, con dónde está ocupada cada una (se lee al abrir el diálogo).
export async function cargarCandidatas(): Promise<Candidata[]> {
  const [personas, flujo] = await Promise.all([
    fetchAll<{ empleado_id: string; nombre: string; rol: string; activo: boolean }>((from, to) =>
      db.from('v_operarias').select('empleado_id, nombre, rol, activo').range(from, to),
    ),
    cargarFlujo(),
  ])
  return candidatasDe(personas, flujo)
}
