import { describe, expect, it } from 'vitest'
import { filaH } from '../test/fabricas'
import { cintaDeOrden, pausasDe, rendimiento } from './ficha'

const p = (empleado_id: string, nombre: string, desde: string, hasta: string | null, cantidad: number | null = null) => ({
  empleado_id, nombre, desde, hasta, cantidad, unidad: 'L' as const, cantidad_corregida: null, minutos: 30,
})

describe('pausasDe', () => {
  it('arma pares pausar → reanudar de la entidad, y deja abierta la última hasta el fin', () => {
    const ev = [
      { at: '2026-10-21T10:10:00Z', accion: 'pausar', entidad: 'fabricacion' },
      { at: '2026-10-21T10:15:00Z', accion: 'pausar', entidad: 'envasado' },
      { at: '2026-10-21T10:20:00Z', accion: 'reanudar', entidad: 'fabricacion' },
      { at: '2026-10-21T10:50:00Z', accion: 'pausar', entidad: 'fabricacion' },
    ]
    const fin = new Date('2026-10-21T11:00:00Z').getTime()
    const r = pausasDe(ev, 'fabricacion', fin)
    expect(r.map((x) => (x.hasta - x.desde) / 60000)).toEqual([10, 10])
  })
})

describe('cintaDeOrden', () => {
  it('sin inicio ni operarias: null', () => {
    expect(cintaDeOrden(filaH({ inicio: null, participaciones: [] }), [])).toBeNull()
  })
  it('un carril por operaria con sus tramos en fracciones del lapso, y suma lo declarado', () => {
    const f = filaH({
      inicio: '2026-10-21T10:00:00Z',
      fin: '2026-10-21T12:00:00Z',
      participaciones: [
        p('e1', 'Laura', '2026-10-21T10:00:00Z', '2026-10-21T11:00:00Z', 400),
        p('e2', 'Rosa', '2026-10-21T11:00:00Z', '2026-10-21T12:00:00Z'),
        p('e1', 'Laura', '2026-10-21T11:30:00Z', '2026-10-21T12:00:00Z', 100),
      ],
    })
    const c = cintaDeOrden(f, [{ at: '2026-10-21T10:30:00Z', accion: 'pausar', entidad: 'fabricacion' }, { at: '2026-10-21T11:00:00Z', accion: 'reanudar', entidad: 'fabricacion' }])!
    expect(c.carriles.map((x) => x.nombre)).toEqual(['Laura', 'Rosa'])
    expect(c.carriles[0].tramos).toEqual([{ x0: 0, x1: 0.5 }, { x0: 0.75, x1: 1 }])
    expect(c.carriles[0]).toMatchObject({ cantidad: 500, unidad: 'L', minutos: 60 })
    expect(c.carriles[1].cantidad).toBeNull()
    expect(c.pausas).toEqual([{ x0: 0.25, x1: 0.5 }])
  })
  it('una orden en curso llega hasta ahora', () => {
    const ahora = new Date('2026-10-21T10:30:00Z').getTime()
    const f = filaH({ inicio: '2026-10-21T10:00:00Z', fin: null, participaciones: [p('e1', 'Laura', '2026-10-21T10:00:00Z', null)] })
    expect(cintaDeOrden(f, [], ahora)!.carriles[0].tramos).toEqual([{ x0: 0, x1: 1 }])
  })
})

describe('rendimiento', () => {
  it('litros por hora efectiva en fabricación, unidades por hora en envasado', () => {
    expect(rendimiento({ entidad: 'fabricacion', litros: 1000, cantidad: null, min_efectivos: 30 })).toBe(2000)
    expect(rendimiento({ entidad: 'envasado', litros: null, cantidad: 120, min_efectivos: 60 })).toBe(120)
  })
  it('sin tiempo o sin cantidad: null', () => {
    expect(rendimiento({ entidad: 'fabricacion', litros: 1000, cantidad: null, min_efectivos: 0 })).toBeNull()
    expect(rendimiento({ entidad: 'envasado', litros: null, cantidad: null, min_efectivos: 60 })).toBeNull()
  })
})
