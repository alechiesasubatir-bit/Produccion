import type { Database } from '../lib/database.types'
import type { FilaHistorial } from './historial'
import { totalDeclarado, unidadesDeclaradas } from './participaciones'
import { unidadDeProducto, type UnidadMedida } from './unidades'

export type Estandar = Database['produccion']['Views']['v_tiempos_estandar']['Row']

// Una fabricación está hecha cuando termina de fabricarse (en_control o para_envasar), no cuando se termina de
// envasar el tanque; envasados y fraccionados, cuando se finalizan.
// El granel de stock (origen 'stock') no se fabricó en la app: no cuenta como producción.
export const terminada = (f: Pick<FilaHistorial, 'entidad' | 'estado'> & { origen?: string | null }) =>
  f.entidad === 'fabricacion'
    ? f.origen !== 'stock' && (f.estado === 'en_control' || f.estado === 'para_envasar' || f.estado === 'finalizada')
    : f.estado === 'finalizado'
const un = (n: number) => Math.round(n * 10) / 10

// Igual que la app vieja: por operaria, unidades envasadas / minutos (ahora efectivos).
export function rankingOperarias(filas: FilaHistorial[]) {
  const m = new Map<string, { nombre: string; tareas: number; unidades: number; minutos: number }>()
  for (const f of filas) {
    if (f.entidad !== 'envasado' || !terminada(f)) continue
    for (const [id, nombre] of [
      [f.operaria_1, f.operaria_1_nombre],
      [f.operaria_2, f.operaria_2_nombre],
    ] as const) {
      if (!id) continue
      const o = m.get(id) ?? { nombre: nombre ?? 'Operaria', tareas: 0, unidades: 0, minutos: 0 }
      o.tareas += 1
      o.unidades += f.cantidad ?? 0
      o.minutos += f.min_efectivos ?? 0
      m.set(id, o)
    }
  }
  return [...m.values()]
    .map((o) => ({ ...o, minutos: Math.round(o.minutos), unidadesPorMin: o.minutos > 0 ? un(o.unidades / o.minutos) : 0 }))
    .sort((a, b) => b.unidades - a.unidades)
}

// Litros (o kilos, en polvos) de un envasado: los registrados, o unidades × litros_equiv de la presentación.
const cantidadEnvasada = (f: FilaHistorial) => f.litros || (f.cantidad ?? 0) * (f.litros_equiv ?? 0)

export function porProducto(filas: FilaHistorial[]) {
  const m = new Map<
    string,
    { producto: string; presentacion: string; unidad: UnidadMedida; tareas: number; unidades: number; cantidad: number; vel: number[] }
  >()
  for (const f of filas) {
    if (f.entidad !== 'envasado' || !terminada(f)) continue
    const unidad = unidadDeProducto(f.producto_tipo)
    const k = `${f.producto}|${f.presentacion}|${unidad}`
    const p = m.get(k) ?? {
      producto: f.producto ?? '?',
      presentacion: f.presentacion ?? '?',
      unidad,
      tareas: 0,
      unidades: 0,
      cantidad: 0,
      vel: [],
    }
    p.tareas += 1
    p.unidades += f.cantidad ?? 0
    p.cantidad += cantidadEnvasada(f)
    if (f.cantidad && f.min_efectivos && f.min_efectivos > 0) p.vel.push(f.cantidad / f.min_efectivos)
    m.set(k, p)
  }
  return [...m.values()]
    .map(({ vel, ...p }) => ({ ...p, unidadesPorMin: vel.length ? un(vel.reduce((a, b) => a + b, 0) / vel.length) : 0 }))
    .sort((a, b) => b.unidades - a.unidades)
}

export function resumenOperaciones(filas: FilaHistorial[]) {
  const r = {
    fabricaciones: 0,
    envasados: 0,
    fraccionados: 0,
    litrosFabricados: 0,
    kilosFabricados: 0,
    unidadesEnvasadas: 0,
    litrosEnvasados: 0,
    kilosEnvasados: 0,
    kilosFraccionados: 0,
    litrosFraccionados: 0,
    minutosEfectivos: 0,
    minutosPausa: 0,
    etiquetados: 0,
    unidadesEtiquetadas: 0,
    minutosEtiquetado: 0,
  }
  for (const f of filas) {
    if (!terminada(f)) continue
    // El etiquetado (058) se mide aparte: no es producción ni suma a las horas efectivas de arriba.
    if (f.entidad === 'etiquetado') {
      r.etiquetados += 1
      // lo declarado por las operarias (cantidad efectiva en u), no lo pedido: pueden diferir (aviso, no bloqueo)
      r.unidadesEtiquetadas += unidadesDeclaradas(f.participaciones ?? [])
      r.minutosEtiquetado += f.min_efectivos ?? 0
      continue
    }
    const enKilos = unidadDeProducto(f.producto_tipo) === 'kg'
    if (f.entidad === 'fabricacion') {
      r.fabricaciones += 1
      if (enKilos) r.kilosFabricados += f.litros ?? 0
      else r.litrosFabricados += f.litros ?? 0
    } else if (f.entidad === 'envasado') {
      r.envasados += 1
      r.unidadesEnvasadas += f.cantidad ?? 0
      if (enKilos) r.kilosEnvasados += cantidadEnvasada(f)
      else r.litrosEnvasados += cantidadEnvasada(f)
    } else if (f.entidad === 'fraccionado') {
      r.fraccionados += 1
      const { porUnidad } = totalDeclarado(f.participaciones ?? [])
      r.kilosFraccionados += porUnidad.kg ?? 0
      r.litrosFraccionados += porUnidad.L ?? 0
    }
    r.minutosEfectivos += f.min_efectivos ?? 0
    r.minutosPausa += f.min_pausa ?? 0
  }
  r.minutosEfectivos = Math.round(r.minutosEfectivos)
  r.minutosPausa = Math.round(r.minutosPausa)
  r.minutosEtiquetado = Math.round(r.minutosEtiquetado)
  return r
}

// Fabricación: L/h (kg/h en polvos) reales del rango contra el estándar (litros/hora configurado, o la velocidad
// histórica si no hay). desvioPct > 0 = más lento que el estándar.
export function tiemposVsEstandar(filas: FilaHistorial[], estandar: Estandar[]) {
  // El estándar (litros_hora_std) se lee en la misma unidad que el producto: kg/h en polvos.
  const m = new Map<string, { unidad: UnidadMedida; vel: number[] }>()
  for (const f of filas) {
    if (f.entidad !== 'fabricacion' || !terminada(f) || !f.litros || !f.min_efectivos || f.min_efectivos <= 0) continue
    const p = m.get(f.producto ?? '?') ?? { unidad: unidadDeProducto(f.producto_tipo), vel: [] }
    p.vel.push(f.litros / f.min_efectivos)
    m.set(f.producto ?? '?', p)
  }
  return [...m.entries()].map(([producto, { unidad, vel }]) => {
    const real = un((vel.reduce((a, b) => a + b, 0) / vel.length) * 60)
    const e = estandar.find((s) => s.entidad === 'fabricacion' && s.clave === producto)
    const std = e ? un(e.litros_hora_std ? e.litros_hora_std : e.velocidad * 60) : null
    return { producto, unidad, real, estandar: std, desvioPct: std ? Math.round(((std - real) / std) * 100) : null }
  })
}
