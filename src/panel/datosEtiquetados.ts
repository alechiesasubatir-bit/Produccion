import type { Etiquetado } from '../domain/etiquetado'
import { db, fetchAll } from '../lib/supabase'

export const cargarEtiquetados = (): Promise<Etiquetado[]> =>
  fetchAll<Etiquetado>((from, to) => db.from('v_etiquetados').select('*').order('created_at').range(from, to))
