import type { Database } from '../lib/database.types'
import type { FilaFlujo } from './flujo'

export type Alerta = Database['produccion']['Tables']['alertas']['Row']

// Activas: sin leer y sin posponer (o con el posponer vencido). Más nuevas primero.
export function separarAlertas(alertas: Alerta[], ahora: Date) {
  const t = ahora.getTime()
  const pospuesta = (a: Alerta) => !!a.pospuesta_hasta && new Date(a.pospuesta_hasta).getTime() > t
  const porFecha = (a: Alerta, b: Alerta) => b.creada.localeCompare(a.creada)
  return {
    activas: alertas.filter((a) => !a.leida && !pospuesta(a)).sort(porFecha),
    pospuestas: alertas.filter((a) => !a.leida && pospuesta(a)).sort(porFecha),
    leidas: alertas.filter((a) => a.leida).sort(porFecha),
  }
}

const ETIQUETAS: Record<string, string> = {
  exceso_9h: 'Más de 9 horas',
  desvio_estandar: 'Desvío del estándar',
  pausa_larga: 'Pausa larga',
  falta_envasado: 'Falta envasado',
  sin_operaria: 'Sin operaria',
  operaria_libre: 'Operaria libre',
  tanque_libre: 'Tanque libre',
  sin_control: 'Sin liberación',
  granel_excedido: 'No coincide con el granel',
  liberar: 'Falta firma de liberación',
  pallet: 'Pallet disponible',
  falta_etiquetado: 'Falta etiquetado',
}

/** Etiqueta legible del tipo de alerta. */
export const etiquetaTipo = (tipo: string): string => ETIQUETAS[tipo] ?? tipo

// Envasados que se pasan del granel (036): entidad_id → texto de la alerta abierta.
export function excedidos(alertas: Alerta[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const a of alertas) if (a.tipo === 'granel_excedido' && a.entidad_id) m.set(a.entidad_id, a.texto)
  return m
}

/** Exceso de granel que toca a esta fila del flujo: la fabricación (o el grupo de stock) y su texto. */
export type ExcesoGranel = { entidad: 'fabricacion' | 'envasado'; id: string; texto: string }

type FilaGranel = Pick<FilaFlujo, 'entidad' | 'id' | 'fabricacion_id' | 'granel_id' | 'lote' | 'lote_doc'>

export function excesoDeFila(fila: FilaGranel, mapa: Map<string, string>, filas: FilaGranel[]): ExcesoGranel | null {
  if (fila.entidad === 'fabricacion') {
    const texto = mapa.get(fila.id)
    return texto ? { entidad: 'fabricacion', id: fila.id, texto } : null
  }
  if (fila.entidad !== 'envasado') return null
  if (fila.fabricacion_id) {
    const texto = mapa.get(fila.fabricacion_id)
    return texto ? { entidad: 'fabricacion', id: fila.fabricacion_id, texto } : null
  }
  // Stock: la alerta cuelga del envasado más antiguo del grupo (mismo granel y lote).
  const lote = fila.lote_doc ?? fila.lote
  const del = filas.find(
    (f) => f.entidad === 'envasado' && !f.fabricacion_id && f.granel_id === fila.granel_id && (f.lote_doc ?? f.lote) === lote && mapa.has(f.id),
  )
  return del ? { entidad: 'envasado', id: del.id, texto: mapa.get(del.id)! } : null
}
