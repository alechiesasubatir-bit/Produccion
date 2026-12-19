import { describe, expect, it } from 'vitest'
import { categoriasPorTiempo, type FilaTiempos } from './kpiEtiquetado'
import type { Participacion } from './participaciones'

const H = (h: number, m = 0) => `2026-12-10T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`

const tramo = (empleado_id: string, desde: string, hasta: string | null, cantidad: number | null, over: Partial<Participacion> = {}): Participacion => ({
  empleado_id,
  nombre: empleado_id,
  desde,
  hasta,
  cantidad,
  unidad: 'u',
  cantidad_corregida: null,
  minutos: 0,
  ...over,
})

const fila = (entidad: FilaTiempos['entidad'], participaciones: Participacion[], pausas: FilaTiempos['pausas'] = []): FilaTiempos => ({
  entidad,
  participaciones,
  pausas,
})

describe('categoriasPorTiempo', () => {
  it('200 etiquetas en 2 h, 1 h a la vez con un envasado de 120 u: reparte minutos y unidades', () => {
    const r = categoriasPorTiempo([
      fila('etiquetado', [tramo('A', H(8), H(10), 200)]),
      fila('envasado', [tramo('A', H(9), H(10), 120)]),
    ])
    expect(r.etiquetado).toEqual({ minutos: 60, unidades: 100, porHora: 100 })
    expect(r['envasado+etiquetado']).toEqual({ minutos: 60, unidades: 220, porHora: 220 })
    expect(r.envasado).toEqual({ minutos: 0, unidades: 0, porHora: null })
    expect(r.fraccionado).toEqual({ minutos: 0, unidades: 0, porHora: null })
    expect(r['fraccionado+etiquetado']).toEqual({ minutos: 0, unidades: 0, porHora: null })
  })

  it('una pausa de 30 min en el etiquetado no suma minutos y las unidades van al tiempo efectivo', () => {
    const r = categoriasPorTiempo([fila('etiquetado', [tramo('A', H(8), H(10), 90)], [{ desde: H(9), hasta: H(9, 30) }])])
    expect(r.etiquetado).toEqual({ minutos: 90, unidades: 90, porHora: 60 })
  })

  it('la pausa de una orden no corta el tramo de otra orden', () => {
    const r = categoriasPorTiempo([
      fila('etiquetado', [tramo('A', H(8), H(9), 60)], [{ desde: H(8), hasta: H(8, 30) }]),
      fila('envasado', [tramo('A', H(8), H(9), 60)]),
    ])
    expect(r.envasado).toEqual({ minutos: 30, unidades: 30, porHora: 60 })
    expect(r['envasado+etiquetado']).toEqual({ minutos: 30, unidades: 90, porHora: 180 })
  })

  it('dos operarias no se mezclan', () => {
    const r = categoriasPorTiempo([
      fila('etiquetado', [tramo('A', H(8), H(9), 60)]),
      fila('envasado', [tramo('B', H(8), H(9), 120)]),
    ])
    expect(r.etiquetado).toEqual({ minutos: 60, unidades: 60, porHora: 60 })
    expect(r.envasado).toEqual({ minutos: 60, unidades: 120, porHora: 120 })
    expect(r['envasado+etiquetado'].minutos).toBe(0)
  })

  it('la fabricación no aparece, y una fabricante que etiqueta cuenta como etiquetado solo', () => {
    const r = categoriasPorTiempo([
      fila('fabricacion', [tramo('A', H(7), H(10), 500, { unidad: 'L' })]),
      fila('etiquetado', [tramo('A', H(8), H(9), 60)]),
    ])
    expect(r.etiquetado).toEqual({ minutos: 60, unidades: 60, porHora: 60 })
    const total = Object.values(r).reduce((s, c) => s + c.minutos, 0)
    expect(total).toBe(60)
  })

  it('fraccionado con etiquetado, y envasado manda cuando se tocan las tres', () => {
    // A propósito (spec §3.1/3.2): si se tocan las tres, el minuto cuenta en «envasado + etiquetado» y las unidades
    // del fraccionado en ese tramo van ahí también.
    const r = categoriasPorTiempo([
      fila('fraccionado', [tramo('A', H(8), H(10), 120)]),
      fila('etiquetado', [tramo('A', H(9), H(10), 60)]),
      fila('envasado', [tramo('A', H(9, 30), H(10), 30)]),
    ])
    expect(r.fraccionado).toEqual({ minutos: 60, unidades: 60, porHora: 60 })
    expect(r['fraccionado+etiquetado']).toMatchObject({ minutos: 30, unidades: 30 + 30 })
    expect(r['envasado+etiquetado']).toMatchObject({ minutos: 30, unidades: 30 + 30 + 30 })
  })

  it('usa la cantidad corregida y cierra los tramos abiertos en «ahora»', () => {
    const r = categoriasPorTiempo(
      [fila('etiquetado', [tramo('A', H(8), null, null), tramo('B', H(8), H(9), 10, { cantidad_corregida: 50 })])],
      new Date(H(8, 30)),
    )
    expect(r.etiquetado.minutos).toBe(30 + 60)
    expect(r.etiquetado.unidades).toBe(50)
  })

  it('lo declarado en L suma minutos pero no unidades', () => {
    const r = categoriasPorTiempo([fila('envasado', [tramo('A', H(8), H(9), 300, { unidad: 'L' })])])
    expect(r.envasado).toEqual({ minutos: 60, unidades: 0, porHora: null })
  })

  it('un tramo abierto suma minutos pero la u/h sale solo de lo declarado', () => {
    const r = categoriasPorTiempo(
      [fila('envasado', [tramo('A', H(8), H(9), 120), tramo('A', H(9), null, null)])],
      new Date(H(10)),
    )
    expect(r.envasado).toEqual({ minutos: 120, unidades: 120, porHora: 120 })
  })

  it('una pausa abierta corta el tramo hasta «ahora»', () => {
    const r = categoriasPorTiempo(
      [fila('etiquetado', [tramo('A', H(8), null, null)], [{ desde: H(9), hasta: null }])],
      new Date(H(10)),
    )
    expect(r.etiquetado.minutos).toBe(60)
  })

  it('porHora es null con menos de MINUTOS_MINIMOS', () => {
    const r = categoriasPorTiempo([fila('etiquetado', [tramo('A', H(8), H(8, 3), 30)])])
    expect(r.etiquetado).toEqual({ minutos: 3, unidades: 30, porHora: null })
  })
})
