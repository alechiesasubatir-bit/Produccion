import type { Accion } from '../domain/acciones'
import type { FilaFlujo } from '../domain/flujo'

// Envasado y fraccionado: qué acciones van por una operaria (diálogo de operarias) y cuáles por el panel.
// Quien no es encargada pausa y reanuda por el panel (sin operaria); finalizar con operarias pide sus
// cantidades. Reanudar va por una operaria si es la encargada o si quedó sin nadie (033).
export function porOperaria(p: { entidad: FilaFlujo['entidad']; accion: Accion; activas: number; esEncargada: boolean }): boolean {
  if (p.entidad === 'fabricacion') return false
  if (p.accion === 'finalizar') return p.activas > 0 || p.esEncargada
  if (p.accion === 'reanudar') return p.esEncargada || p.activas === 0
  return p.esEncargada && p.accion === 'pausar'
}

/** El botón a la vista de cada orden en el detalle de un lote. */
export function accionPrincipal(fila: Pick<FilaFlujo, 'entidad' | 'estado'>): 'asignar' | 'pausar' | 'reanudar' | null {
  if (fila.entidad === 'fabricacion') return null
  if (fila.estado === 'cola') return 'asignar'
  if (fila.estado === 'activo') return 'pausar'
  if (fila.estado === 'pausado') return 'reanudar'
  return null
}
