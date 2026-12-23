import type { PausaAbierta } from '../domain/pausaGeneral'
import type { Database } from '../lib/database.types'
import { db } from '../lib/supabase'
import { useRealtime } from '../lib/useRealtime'

export type FilaPausaOrden = Database['produccion']['Tables']['pausa_general_ordenes']['Row']

// La pausa general abierta (a lo sumo una: índice único sobre fin is null).
export async function cargarPausaAbierta(): Promise<PausaAbierta | null> {
  const { data, error } = await db
    .from('pausas_generales')
    .select('id, inicio')
    .is('fin', null)
    .order('inicio', { ascending: false })
    .limit(1)
  if (error) throw error
  return data?.[0] ?? null
}

// Las órdenes que congeló la pausa, con cómo estaban y sus operarias.
export async function cargarOrdenesPausa(pausaId: string): Promise<FilaPausaOrden[]> {
  const { data, error } = await db.from('pausa_general_ordenes').select('*').eq('pausa_id', pausaId)
  if (error) throw error
  return data ?? []
}

// 073: el último «pausar» de cada orden (clave `entidad:id`), para saber quién ya declaró al pausar.
export async function cargarUltimasPausas(ordenes: { entidad: string; id: string }[]): Promise<Map<string, string>> {
  const ultimas = new Map<string, string>()
  if (ordenes.length === 0) return ultimas
  const { data, error } = await db
    .from('eventos')
    .select('entidad, entidad_id, at')
    .eq('accion', 'pausar')
    .in('entidad_id', ordenes.map((o) => o.id))
  if (error) throw error
  for (const e of data ?? []) {
    const k = `${e.entidad}:${e.entidad_id}`
    const previa = ultimas.get(k)
    if (!previa || Date.parse(e.at) > Date.parse(previa)) ultimas.set(k, e.at)
  }
  return ultimas
}

const cargarComoLista = async () => {
  const p = await cargarPausaAbierta()
  return p ? [p] : []
}

// Pausa general abierta, en tiempo real, con `recargar` para ponerse al día tras una acción propia
// sin esperar al canal (si cayó, el polling tarda 15 s).
export function usePausaGeneralEnVivo(): { pausa: PausaAbierta | null; recargar: () => void } {
  const { datos, recargar } = useRealtime<PausaAbierta>('pausas_generales', cargarComoLista, ['pausas_generales'])
  return { pausa: datos[0] ?? null, recargar }
}

// Pausa general abierta, en tiempo real (panel, Monitor y tablet).
export function usePausaGeneral(): PausaAbierta | null {
  return usePausaGeneralEnVivo().pausa
}
