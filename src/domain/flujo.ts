import type { Database } from '../lib/database.types'
import { unidadDeProducto } from './unidades'

/** Operaria asignada a una orden en espera (047); ocupada_en = otra orden donde está trabajando, si la hay. */
export type Asignada = { empleado_id: string; nombre: string; ocupada_en: string | null }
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

const PENDIENTES = ['cola', 'activo', 'pausado']

/**
 * Fabricación «Para envasar» cuyo granel ya está repartido en envasados sin terminar: lo que queda
 * (litros_restantes descuenta los envasados terminados) lo cubren los envasados en cola o en marcha.
 * Ya no hay nada para cargar: la siguen sus envasados. Si se pasan del granel no está cubierta: queda
 * visible con su aviso y «Borrar envasados sin iniciar» (036).
 */
export function granelCubierto(fab: FilaFlujo, filas: FilaFlujo[]): boolean {
  if (fab.entidad !== 'fabricacion' || fab.estado !== 'para_envasar') return false
  const pendientes = filas.filter((f) => f.entidad === 'envasado' && f.fabricacion_id === fab.id && PENDIENTES.includes(f.estado))
  if (pendientes.length === 0) return false
  const resta = fab.litros_restantes ?? fab.litros ?? 0
  const cargado = pendientes.reduce((a, f) => a + (f.cantidad ?? 0) * (f.peso_presentacion ?? 0), 0)
  return Math.abs(cargado - resta) <= 1e-6
}

/** El flujo sin las fabricaciones ya cubiertas por sus envasados: no aparecen como «Para envasar». */
export function sinFabricacionesCubiertas(filas: FilaFlujo[]): FilaFlujo[] {
  return filas.filter((f) => !granelCubierto(f, filas))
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

// ---------- una tarjeta por lote (envasados y fraccionados) ----------

export type Lote = {
  clave: string
  entidad: 'envasado' | 'fraccionado'
  /** Por orden de carga. */
  miembros: FilaFlujo[]
  /** El miembro que lo ubica en la línea: ocupa su lugar en la columna. */
  representante: FilaFlujo
  columna: Columna
  titulo: string
}

const loteDeFila = (f: FilaFlujo) => f.lote_doc ?? f.lote

// Envasados de la misma fabricación (mismo granel y lote); fraccionados con el mismo lote y producto.
// Los envasados esperando fabricación y los fraccionados sin lote no se agrupan.
function claveLote(f: FilaFlujo): string | null {
  if (f.entidad === 'envasado') return f.fabricacion_id ? `env:${f.fabricacion_id}` : null
  if (f.entidad === 'fraccionado') {
    const lote = loteDeFila(f)
    return lote ? `fra:${lote}:${f.producto ?? ''}` : null
  }
  return null
}

const ACTIVOS = ['activo', 'pausado']

/** Lotes de 2 o más órdenes, por clave. */
export function lotesFlujo(filas: FilaFlujo[]): Map<string, Lote> {
  const porClave = new Map<string, FilaFlujo[]>()
  for (const f of filas) {
    const k = claveLote(f)
    if (k) porClave.set(k, [...(porClave.get(k) ?? []), f])
  }
  const lotes = new Map<string, Lote>()
  for (const [clave, filasLote] of porClave) {
    if (filasLote.length < 2) continue
    const miembros = [...filasLote].sort((a, b) => a.created_at.localeCompare(b.created_at))
    const entidad = miembros[0].entidad as Lote['entidad']
    const activo = miembros.find((m) => ACTIVOS.includes(m.estado))
    const enCola = miembros.find((m) => m.estado === 'cola')
    const representante = activo ?? enCola ?? miembros[0]
    const columna: Columna =
      !activo && !enCola ? 'terminadas' : entidad === 'fraccionado' ? 'fraccionado' : activo ? 'envasando' : 'para_envasar'
    const lote = loteDeFila(miembros[0])
    const producto = miembros[0].producto ?? (entidad === 'envasado' ? 'Envasado' : 'Fraccionado')
    lotes.set(clave, { clave, entidad, miembros, representante, columna, titulo: lote ? `Lote ${lote} · ${producto}` : producto })
  }
  return lotes
}

/** Como agruparFlujo, pero cada lote aparece una sola vez (su representante) en su columna. */
export function agruparFlujoPorLote(filas: FilaFlujo[]): {
  grupos: Record<Columna, FilaFlujo[]>
  lotes: Map<string, Lote>
  loteDe: Map<string, Lote>
} {
  const lotes = lotesFlujo(filas)
  const loteDe = new Map<string, Lote>()
  for (const l of lotes.values()) for (const m of l.miembros) loteDe.set(m.id, l)
  const visibles = filas.filter((f) => {
    const l = loteDe.get(f.id)
    return !l || l.representante.id === f.id
  })
  // El representante es el miembro que define la columna, así que agruparFlujo ya lo ubica bien.
  const grupos = agruparFlujo(visibles)
  return { grupos, lotes, loteDe }
}
