// Ficha de una orden del Historial: la «cinta» de tiempo (un carril por operaria, con las pausas)
// y el rendimiento. Todo en fracciones 0–1 del lapso de la orden para dibujarlo sin más cuentas.
import type { FilaHistorial } from './historial'
import { cantidadEfectiva } from './participaciones'
import type { Unidad } from './participaciones'

export type Tramo = { x0: number; x1: number }
export type Carril = {
  empleadoId: string
  nombre: string
  tramos: Tramo[]
  /** Suma de lo declarado (corregido manda) en la unidad de sus tramos; null si no declaró. */
  cantidad: number | null
  unidad: Unidad | null
  minutos: number
}
export type Cinta = { desde: number; hasta: number; carriles: Carril[]; pausas: Tramo[] }

type Evento = { at: string; accion: string; entidad: string }

const ms = (ts: string) => new Date(ts).getTime()
const recortar = (n: number) => Math.min(1, Math.max(0, n))

/** Pausas de la orden (pausar → reanudar, o hasta el fin) a partir de sus eventos, en ms. */
export function pausasDe(eventos: Evento[], entidad: string, fin: number): { desde: number; hasta: number }[] {
  const out: { desde: number; hasta: number }[] = []
  let abierta: number | null = null
  for (const e of [...eventos].filter((x) => x.entidad === entidad).sort((a, b) => ms(a.at) - ms(b.at))) {
    if (e.accion === 'pausar' && abierta === null) abierta = ms(e.at)
    else if ((e.accion === 'reanudar' || e.accion === 'finalizar' || e.accion === 'cancelar') && abierta !== null) {
      out.push({ desde: abierta, hasta: ms(e.at) })
      abierta = null
    }
  }
  if (abierta !== null) out.push({ desde: abierta, hasta: fin })
  return out
}

/** La cinta de la orden; null si nunca arrancó (sin inicio ni operarias). */
export function cintaDeOrden(f: FilaHistorial, eventos: Evento[], ahora = Date.now()): Cinta | null {
  const ps = f.participaciones ?? []
  const inicios = [f.inicio, ...ps.map((p) => p.desde)].filter((x): x is string => !!x).map(ms)
  if (inicios.length === 0) return null
  const desde = Math.min(...inicios)
  const finOrden = f.fin ? ms(f.fin) : ahora
  const hasta = Math.max(finOrden, ...ps.map((p) => (p.hasta ? ms(p.hasta) : finOrden)))
  const total = Math.max(1, hasta - desde)
  const x = (t: number) => recortar((t - desde) / total)

  const porOperaria = new Map<string, Carril>()
  for (const p of [...ps].sort((a, b) => ms(a.desde) - ms(b.desde))) {
    const c =
      porOperaria.get(p.empleado_id) ??
      ({ empleadoId: p.empleado_id, nombre: p.nombre, tramos: [], cantidad: null, unidad: null, minutos: 0 } satisfies Carril)
    c.tramos.push({ x0: x(ms(p.desde)), x1: x(p.hasta ? ms(p.hasta) : finOrden) })
    const cant = cantidadEfectiva(p)
    if (cant !== null) {
      c.cantidad = (c.cantidad ?? 0) + cant
      c.unidad = c.unidad ?? p.unidad
    }
    c.minutos += p.minutos
    porOperaria.set(p.empleado_id, c)
  }

  const pausas = pausasDe(eventos, f.entidad, finOrden).map((p) => ({ x0: x(p.desde), x1: x(p.hasta) }))
  return { desde, hasta, carriles: [...porOperaria.values()], pausas }
}

/** Producción por hora efectiva: L/h o kg/h en fabricación, unidades/h en envasado y fraccionado. */
export function rendimiento(f: Pick<FilaHistorial, 'entidad' | 'litros' | 'cantidad' | 'min_efectivos'>): number | null {
  const hecho = f.entidad === 'fabricacion' ? f.litros : f.cantidad
  if (hecho === null || hecho === undefined || !f.min_efectivos || f.min_efectivos < 1) return null
  return hecho / (f.min_efectivos / 60)
}
