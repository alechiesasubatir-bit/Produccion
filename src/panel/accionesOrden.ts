import type { Accion } from '../domain/acciones'
import type { FilaFlujo } from '../domain/flujo'

// Envasado y fraccionado: qué acciones van por una operaria (diálogo de operarias) y cuáles por el panel.
// Finalizar con operarias pide sus cantidades, y pausar también (072); el etiquetado no pasa por acá.
// Reanudar va por una operaria si es la encargada o si quedó sin nadie (033).
export function porOperaria(p: { entidad: FilaFlujo['entidad']; accion: Accion; activas: number; esEncargada: boolean }): boolean {
  if (p.entidad === 'fabricacion') return false
  if (p.accion === 'finalizar') return p.activas > 0 || p.esEncargada
  if (p.accion === 'reanudar') return p.esEncargada || p.activas === 0
  if (p.accion !== 'pausar') return false
  return p.esEncargada || p.activas > 0
}

/** El botón a la vista de cada orden en el detalle de un lote. */
export function accionPrincipal(fila: Pick<FilaFlujo, 'entidad' | 'estado'>): 'asignar' | 'pausar' | 'reanudar' | null {
  if (fila.entidad === 'fabricacion') return null
  if (fila.estado === 'cola') return 'asignar'
  if (fila.estado === 'activo') return 'pausar'
  if (fila.estado === 'pausado') return 'reanudar'
  return null
}
