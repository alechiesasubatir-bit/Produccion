import { db } from './supabase'

export type FilaConsumible = {
  id: string
  orden: number
  codigo: string
  descripcion: string
  cantidad: number
}

// Consumibles de un envasado o fraccionado, en el orden del documento.
export async function cargarConsumiblesDe(entidad: 'envasado' | 'fraccionado', id: string): Promise<FilaConsumible[]> {
  const { data, error } = await db
    .from('consumibles')
    .select('id, orden, codigo, descripcion, cantidad')
    .eq('entidad', entidad)
    .eq('entidad_id', id)
    .order('orden')
  if (error) throw error
  return data ?? []
}
