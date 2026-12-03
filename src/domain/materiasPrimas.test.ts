import { describe, expect, it } from 'vitest'
import { mpCompleta } from './materiasPrimas'

describe('mpCompleta', () => {
  it('una MP común necesita lote y pesado', () => {
    expect(mpCompleta({ lote: 'L-1', pesado: true, sin_lote: false })).toBe(true)
    expect(mpCompleta({ lote: '  ', pesado: true, sin_lote: false })).toBe(false)
    expect(mpCompleta({ lote: null, pesado: true, sin_lote: false })).toBe(false)
    expect(mpCompleta({ lote: 'L-1', pesado: false, sin_lote: false })).toBe(false)
  })
  it('una MP sin lote (agua desionizada) solo necesita pesado', () => {
    expect(mpCompleta({ lote: null, pesado: true, sin_lote: true })).toBe(true)
    expect(mpCompleta({ lote: null, pesado: false, sin_lote: true })).toBe(false)
  })
})
