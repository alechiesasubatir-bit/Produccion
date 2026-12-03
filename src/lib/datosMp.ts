import { db } from './supabase'

export type FilaMp = {
  id: string
  orden: number
  codigo: string
  descripcion: string
  cantidad: number
  lote: string | null
  pesado: boolean
  /** No lleva lote (agua desionizada, agua de OSE): está en produccion.mp_sin_lote. */
  sin_lote: boolean
  cargado_por: string | null
  cargado_at: string | null
}

// Checklist de materias primas de una fabricación, en el orden de la fórmula.
export async function cargarMpDe(fabricacionId: string): Promise<FilaMp[]> {
  const [mp, sinLote] = await Promise.all([
    db
      .from('fabricacion_mp')
      .select('id, orden, codigo, descripcion, cantidad, lote, pesado, cargado_por, cargado_at')
      .eq('fabricacion_id', fabricacionId)
      .order('orden'),
    db.from('mp_sin_lote').select('codigo'),
  ])
  if (mp.error) throw mp.error
  if (sinLote.error) throw sinLote.error
  const codigos = new Set((sinLote.data ?? []).map((s) => s.codigo))
  return (mp.data ?? []).map((f) => ({ ...f, sin_lote: codigos.has(f.codigo) }))
}
