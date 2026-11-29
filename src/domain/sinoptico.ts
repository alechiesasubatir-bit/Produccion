import type { FilaFlujo } from './flujo'

// Sinóptico de la planta: tanques escalados por capacidad, en filas de 8 sobre una cañería.

/** Ancho del tanque en px (el alto es el doble): 40 el más chico, 80 el más grande, proporcional en el medio. */
export function anchoTanque(capacidad: number, min: number, max: number): number {
  if (max <= min) return 60
  return 40 + (40 * (capacidad - min)) / (max - min)
}

/** La orden que está ocupando el tanque: el envasado si hay uno, si no la fabricación; null si no llegó o está libre. */
export function ordenDelTanque(
  t: { fabricacion_id: string | null; envasado_id: string | null },
  filas: FilaFlujo[],
): FilaFlujo | null {
  const buscar = (entidad: FilaFlujo['entidad'], id: string | null) =>
    id ? (filas.find((f) => f.entidad === entidad && f.id === id) ?? null) : null
  return buscar('envasado', t.envasado_id) ?? buscar('fabricacion', t.fabricacion_id)
}

export function filasDeOcho<T>(lista: T[]): T[][] {
  const filas: T[][] = []
  for (let i = 0; i < lista.length; i += 8) filas.push(lista.slice(i, i + 8))
  return filas
}
