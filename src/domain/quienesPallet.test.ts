import { describe, expect, it } from 'vitest'
import { quienesAl, textoQuienes } from './quienesPallet'

const tramos = [
  { nombre: 'Laura', desde: '2026-12-09T11:00:00Z', hasta: '2026-12-09T13:00:00Z' },
  { nombre: 'Ana', desde: '2026-12-09T12:00:00Z', hasta: null },
  { nombre: 'Laura', desde: '2026-12-09T13:00:00Z', hasta: '2026-12-09T14:00:00Z' },
  { nombre: 'Marta', desde: '2026-12-09T14:30:00Z', hasta: null },
]

describe('quienesAl', () => {
  it('las del tramo abierto en ese momento, sin repetir', () => {
    expect(quienesAl(tramos, '2026-12-09T13:05:00Z')).toEqual(['Ana', 'Laura'])
  })
  it('un tramo que cierra justo a esa hora ya no cuenta; el que abre, sí', () => {
    expect(quienesAl(tramos, '2026-12-09T14:00:00Z')).toEqual(['Ana'])
    expect(quienesAl(tramos, '2026-12-09T14:30:00Z')).toEqual(['Ana', 'Marta'])
  })
  it('antes de que entre nadie, vacío', () => {
    expect(quienesAl(tramos, '2026-12-09T10:00:00Z')).toEqual([])
  })
})

describe('textoQuienes', () => {
  it('nombra a las operarias según el tipo de orden', () => {
    expect(textoQuienes('envasado', ['Ana'])).toBe('Envasando: Ana')
    expect(textoQuienes('fraccionado', ['Ana', 'Laura', 'Marta'])).toBe('Fraccionando: Ana, Laura y Marta')
    expect(textoQuienes('envasado', [])).toBe('Sin operaria en la orden')
  })
})
