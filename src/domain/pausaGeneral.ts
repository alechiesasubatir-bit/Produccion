import type { EntidadAccion } from './acciones'
import type { Etiquetado } from './etiquetado'
import type { FilaFlujo } from './flujo'
import type { Cantidad, Unidad } from './participaciones'

export type RefOrden = { entidad: EntidadAccion; id: string }
/** La cantidad puede ser 0 (la operaria no llegó a hacer nada); sin motivo desde la 077. */
export type CantidadOrden = RefOrden & Cantidad
/** Una orden en marcha al pausar: las del flujo y los etiquetados (que no están en el flujo). */
export type OrdenAPausar = { entidad: EntidadAccion; id: string; operarias: { empleado_id: string }[] }
export type OrdenArranque = RefOrden & { empleados: string[] }
export type PausaAbierta = { id: string; inicio: string }

export type EstadoArranque = {
  ref: RefOrden
  /** La orden de ahora: del flujo o, para un etiquetado, de v_etiquetados. */
  orden: FilaFlujo | Etiquetado | null
  /** La orden ya no está pausada (la cerraron o la reanudaron durante la noche). */
  cerrada: boolean
  reanudar: boolean
  empleados: string[]
}

const EN_MARCHA = new Set(['fabricando', 'pausada', 'activo', 'pausado'])
const ORDEN_ENTIDAD: Record<string, number> = { fabricacion: 0, envasado: 1, fraccionado: 2 }

export function ordenesEnMarcha(flujo: FilaFlujo[]): FilaFlujo[] {
  return flujo
    .filter((f) => EN_MARCHA.has(f.estado))
    .sort(
      (a, b) =>
        (ORDEN_ENTIDAD[a.entidad] ?? 9) - (ORDEN_ENTIDAD[b.entidad] ?? 9) ||
        (a.producto ?? '').localeCompare(b.producto ?? ''),
    )
}

/** La base espera una cantidad por operaria. En envasado y fraccionado va 0: lo hecho está en los pallets (078). */
export function llevaCantidad(o: { entidad: EntidadAccion }): boolean {
  return o.entidad !== 'fabricacion'
}

/** Hay que escribirla: solo en el etiquetado, que no usa pallets (078). */
export function pideCantidad(o: { entidad: EntidadAccion }): boolean {
  return o.entidad === 'etiquetado'
}

// Lo que se declara en la Pausa General es de envasado/fraccionado/etiquetado: en unidades (032).
export function unidadPorDefecto(_o?: unknown): Unidad {
  return 'u'
}

/**
 * 073: en una orden ya pausada, la operaria cuyo tramo empezó en (o después de) la última pausa ya declaró
 * al pausar (072): la Pausa General no le pide cantidad. `ultimaPausa`: el último «pausar» de la orden.
 */
export function yaDeclaro(desde: string, ultimaPausa: string | null | undefined): boolean {
  return ultimaPausa != null && Date.parse(desde) >= Date.parse(ultimaPausa)
}

// Órdenes que llevan cantidad y donde alguna operaria todavía no la declaró.
export function faltanCantidades(ordenes: OrdenAPausar[], cantidades: CantidadOrden[]): RefOrden[] {
  return ordenes
    .filter(llevaCantidad)
    .filter((o) =>
      o.operarias.some(
        (op) => !cantidades.some((c) => c.entidad === o.entidad && c.id === o.id && c.empleadoId === op.empleado_id),
      ),
    )
    .map((o) => ({ entidad: o.entidad, id: o.id }))
}

// `activas`: ids de las operarias activas (v_operarias). Las de anoche que ya no están activas no se
// premarcan: el Arranque las rechazaría con OPERARIA_INACTIVA.
export function armarArranque(
  filas: { entidad: EntidadAccion; entidad_id: string; estaba: 'en_curso' | 'pausada'; operarias: string[] }[],
  flujo: FilaFlujo[],
  activas: ReadonlySet<string>,
  etiquetados: Etiquetado[] = [],
): EstadoArranque[] {
  return filas.map((f) => {
    // los etiquetados no están en el flujo: se buscan en v_etiquetados
    const orden =
      f.entidad === 'etiquetado'
        ? (etiquetados.find((e) => e.id === f.entidad_id) ?? null)
        : (flujo.find((o) => o.entidad === f.entidad && o.id === f.entidad_id) ?? null)
    const cerrada = !orden || (orden.estado !== 'pausada' && orden.estado !== 'pausado')
    return {
      ref: { entidad: f.entidad, id: f.entidad_id },
      orden,
      cerrada,
      reanudar: f.estaba === 'en_curso' && !cerrada,
      empleados: f.operarias.filter((id) => activas.has(id)),
    }
  })
}

// Errores por orden (clave `${entidad}:${id}`) de las que se van a reanudar. Una operaria puede volver a un
// envasado y a un etiquetado a la vez: solo se controla que no esté en dos envasados.
export function erroresArranque(e: EstadoArranque[], nombres: Map<string, string>): Record<string, string> {
  const errores: Record<string, string> = {}
  const marcadas = e.filter((x) => x.reanudar && !x.cerrada)
  const clave = (x: EstadoArranque) => `${x.ref.entidad}:${x.ref.id}`
  for (const x of marcadas) {
    if (x.empleados.length === 0) errores[clave(x)] = 'Elegí al menos una operaria.'
  }
  const envasados = marcadas.filter((x) => x.ref.entidad === 'envasado')
  const veces = new Map<string, number>()
  for (const x of envasados) for (const id of new Set(x.empleados)) veces.set(id, (veces.get(id) ?? 0) + 1)
  for (const x of envasados) {
    const repetida = x.empleados.find((id) => (veces.get(id) ?? 0) > 1)
    if (repetida && !errores[clave(x)]) {
      errores[clave(x)] = `${nombres.get(repetida) ?? 'Una operaria'} ya está en otro envasado.`
    }
  }
  return errores
}
