import { describe, expect, it } from 'vitest'
import { enPalletsPorOperaria, listaNombres, opcionesDuena, pasaronPorLaOrden, quienesAl } from './quienesPallet'

const tramos = [
  { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T11:00:00Z', hasta: '2026-12-09T13:00:00Z' },
  { empleado_id: 'A', nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null },
  { empleado_id: 'L', nombre: 'Laura', desde: '2026-12-09T13:00:00Z', hasta: '2026-12-09T14:00:00Z' },
  { empleado_id: 'M', nombre: 'Marta', desde: '2026-12-09T14:30:00Z', hasta: null },
]

describe('pasaronPorLaOrden', () => {
  it('todas, sin repetir', () => expect(pasaronPorLaOrden(tramos)).toHaveLength(3))
  it('sin tramos no hay a quién elegir', () => {
    expect(opcionesDuena([])).toEqual({ trabajando: [], otras: [], porDefecto: null })
  })
})

describe('opcionesDuena (078)', () => {
  const t = (empleado_id: string, nombre: string, hasta: string | null) => ({ empleado_id, nombre, desde: '2026-12-30T11:00:00Z', hasta })
  const FIN = '2026-12-30T12:00:00Z'
  it('con una sola trabajando es de ella; la que salió queda como otra opción', () => {
    const o = opcionesDuena([t('A', 'Ana', null), t('B', 'Bea', FIN), t('A', 'Ana', FIN)])
    expect(o).toEqual({ trabajando: [{ empleado_id: 'A', nombre: 'Ana' }], otras: [{ empleado_id: 'B', nombre: 'Bea' }], porDefecto: 'A' })
  })
  it('con dos trabajando hay que elegir', () => {
    expect(opcionesDuena([t('A', 'Ana', null), t('B', 'Bea', null)]).porDefecto).toBeNull()
  })
  it('sin nadie trabajando: la única que pasó, o elegir', () => {
    expect(opcionesDuena([t('A', 'Ana', FIN)]).porDefecto).toBe('A')
    expect(opcionesDuena([t('A', 'Ana', FIN), t('B', 'Bea', FIN)]).porDefecto).toBeNull()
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
