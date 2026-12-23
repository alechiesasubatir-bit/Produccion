import { describe, expect, it } from 'vitest'
import { cantidadEfectiva, declaradoPorOperaria, esperadoEnvasado, totalDeclarado } from './participaciones'

const p = (over: object) => ({ hasta: '2026-10-21T14:00:00Z', cantidad: null, cantidad_corregida: null, unidad: 'L' as const, ...over })

describe('participaciones', () => {
  it('cantidadEfectiva prefiere la corregida', () => {
    expect(cantidadEfectiva({ cantidad: 120, cantidad_corregida: 115 })).toBe(115)
    expect(cantidadEfectiva({ cantidad: 120, cantidad_corregida: null })).toBe(120)
    expect(cantidadEfectiva({ cantidad: null, cantidad_corregida: null })).toBeNull()
  })

  it('totalDeclarado suma efectivas y cuenta las cerradas sin cantidad', () => {
    const r = totalDeclarado([p({ cantidad: 120, cantidad_corregida: 115 }), p({ cantidad: 50 }), p({}), p({ hasta: null })])
    expect(r).toMatchObject({ total: 165, unidad: 'L', faltan: 1 })
  })

  it('unidades mezcladas no dan una unidad única', () => {
    const r = totalDeclarado([p({ cantidad: 10 }), p({ cantidad: 5, unidad: 'kg' })])
    expect(r.unidad).toBeNull()
    expect(r.porUnidad).toEqual({ L: 10, kg: 5 })
  })

  it('esperadoEnvasado multiplica por los litros de la presentación', () => {
    expect(esperadoEnvasado(100, 1)).toBe(100)
    expect(esperadoEnvasado(40, 5)).toBe(200)
  })
})

describe('declaradoPorOperaria (072)', () => {
  it('suma los tramos cerrados de cada una; la corregida manda y el abierto no cuenta', () => {
    expect(
      declaradoPorOperaria([
        { empleado_id: 'f', hasta: 'x', cantidad: 0, cantidad_corregida: 432 },
        { empleado_id: 'c', hasta: 'x', cantidad: 68, cantidad_corregida: null },
        { empleado_id: 'c', hasta: 'x', cantidad: 0, cantidad_corregida: null },
        { empleado_id: 'c', hasta: null, cantidad: null, cantidad_corregida: null },
        { empleado_id: 'd', hasta: null, cantidad: null, cantidad_corregida: null },
      ]),
    ).toEqual({ f: 432, c: 68 })
  })
})
