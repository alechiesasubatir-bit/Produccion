import { describe, expect, it } from 'vitest'
import { candidatasPallet, enPalletsPorOperaria, listaNombres, pasaronPorLaOrden, quienesAl } from './quienesPallet'

const tramos = [
  { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T11:00:00Z', hasta: '2026-12-09T13:00:00Z' },
  { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null },
  { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T13:00:00Z', hasta: '2026-12-09T14:00:00Z' },
  { empleado_id: 'M', nombre: 'Marta', desde: '2026-12-09T14:30:00Z', hasta: null },
]

describe('candidatasPallet (075)', () => {
  it('las que trabajan ahora', () => {
    expect(candidatasPallet(tramos).map((c) => c.nombre)).toEqual(['Ana', 'Marta'])
  })
  it('sin nadie trabajando, las que pasaron, sin repetir', () => {
    const cerrados = tramos.map((t) => ({ ...t, hasta: t.hasta ?? '2026-12-09T18:00:00Z' }))
    expect(candidatasPallet(cerrados).map((c) => c.nombre)).toEqual(['Ana', 'Laura', 'Marta'])
    expect(pasaronPorLaOrden(tramos)).toHaveLength(3)
  })
  it('sin tramos, nadie', () => {
    expect(candidatasPallet([])).toEqual([])
  })
})

describe('quienesAl', () => {
  it('las del tramo abierto en ese momento, sin repetir', () => {
    expect(quienesAl(tramos, '2026-12-09T13:05:00Z')).toEqual(['Ana', 'Laura'])
  })
  it('un tramo que cierra justo a esa hora ya no cuenta; el que abre, sí', () => {
    expect(quienesAl(tramos, '2026-12-09T14:00:00Z')).toEqual(['Ana'])
    expect(quienesAl(tramos, '2026-12-09T14:30:00Z')).toEqual(['Ana', 'Marta'])
  })
})

describe('listaNombres y enPalletsPorOperaria', () => {
  it('une los nombres', () => {
    expect(listaNombres(['Ana', 'Laura', 'Marta'])).toBe('Ana, Laura y Marta')
    expect(listaNombres(['Ana'])).toBe('Ana')
  })
  it('suma solo los pallets con tramo (los viejos no suman)', () => {
    expect(
      enPalletsPorOperaria([
        { empleado_id: 'A', participacion_id: 't1', unidades: 100 },
        { empleado_id: 'A', participacion_id: 't2', unidades: 20 },
        { empleado_id: 'L', participacion_id: null, unidades: 50 },
        { empleado_id: null, participacion_id: null, unidades: 9 },
      ]),
    ).toEqual({ A: 120 })
  })
})
