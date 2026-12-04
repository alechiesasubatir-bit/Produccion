import type { Database } from '../lib/database.types'
import { unidadDeProducto } from './unidades'

export type FilaFlujo = Database['produccion']['Views']['v_flujo']['Row']

export type Columna = 'cola' | 'fabricando' | 'para_envasar' | 'envasando' | 'fraccionado' | 'terminadas'

export const COLUMNAS: { id: Columna; titulo: string }[] = [
  { id: 'cola', titulo: 'Cola' },
  { id: 'fabricando', titulo: 'Fabricando' },
  { id: 'para_envasar', titulo: 'Para envasar' },
  { id: 'envasando', titulo: 'Envasando' },
  { id: 'fraccionado', titulo: 'Fraccionado' },
  { id: 'terminadas', titulo: 'Terminadas hoy' },
]

// Envasado del documento todavía sin fabricación asignada: no está en la línea de proceso ni en los KPI.
export function esperandoFabricacion(f: FilaFlujo): boolean {
  return f.entidad === 'envasado' && f.fabricacion_id === null
}

export function columnaFlujo(f: FilaFlujo): Columna {
  if (f.estado === 'finalizada' || f.estado === 'finalizado') return 'terminadas'
  if (f.entidad === 'fraccionado') return 'fraccionado'
  if (f.entidad === 'envasado') return f.estado === 'cola' ? 'para_envasar' : 'envasando'
  if (f.estado === 'cola') return 'cola'
  if (f.estado === 'para_envasar') return 'para_envasar'
  // en_control sigue en la columna de fabricación (con el chip «En control»).
  return 'fabricando'
}

// Posición en la cola (030): menor primero; sin posición al final; empate por antigüedad.
export function compararCola(
  a: { orden_cola: number | null; created_at: string },
  b: { orden_cola: number | null; created_at: string },
): number {
  const pa = a.orden_cola ?? Number.POSITIVE_INFINITY
  const pb = b.orden_cola ?? Number.POSITIVE_INFINITY
  return pa !== pb ? (pa < pb ? -1 : 1) : a.created_at.localeCompare(b.created_at)
}

export function agruparFlujo(filas: FilaFlujo[]): Record<Columna, FilaFlujo[]> {
  const grupos = Object.fromEntries(COLUMNAS.map((c) => [c.id, [] as FilaFlujo[]])) as Record<Columna, FilaFlujo[]>
  for (const f of filas.filter((x) => !esperandoFabricacion(x))) grupos[columnaFlujo(f)].push(f)
  for (const c of COLUMNAS) {
    grupos[c.id].sort((a, b) =>
      c.id === 'terminadas'
        ? (b.fin ?? '').localeCompare(a.fin ?? '')
        : c.id === 'cola'
          ? compararCola(a, b)
          : Number(b.corriendo) - Number(a.corriendo) || a.created_at.localeCompare(b.created_at),
    )
  }
  return grupos
}

export type KpisDelFlujo = { cola: number; fabricando: number; envasando: number; litrosHoy: number; kilosHoy: number }

export function kpisFlujo(filas: FilaFlujo[]): KpisDelFlujo {
  const k: KpisDelFlujo = { cola: 0, fabricando: 0, envasando: 0, litrosHoy: 0, kilosHoy: 0 }
  for (const f of filas.filter((x) => !esperandoFabricacion(x))) {
    const c = columnaFlujo(f)
    if (c === 'cola') k.cola += 1
    else if (c === 'fabricando') k.fabricando += 1
    else if (c === 'envasando') k.envasando += 1
    else if (c === 'terminadas' && f.entidad === 'fabricacion' && f.origen !== 'stock') {
      if (unidadDeProducto(f.producto_tipo) === 'kg') k.kilosHoy += f.litros ?? 0
      else k.litrosHoy += f.litros ?? 0
    }
  }
  return k
}
