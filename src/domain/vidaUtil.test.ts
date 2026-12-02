import { describe, expect, it } from 'vitest'
import { parsearMeses } from './vidaUtil'

const ERROR = 'Entero de 1 a 120 meses (vacío = manual).'

describe('parsearMeses', () => {
  it('vacío = sin plazo (manual)', () => {
    expect(parsearMeses('')).toEqual({ ok: true, meses: null })
    expect(parsearMeses('   ')).toEqual({ ok: true, meses: null })
  })
  it('enteros de 1 a 120', () => {
    expect(parsearMeses(' 12 ')).toEqual({ ok: true, meses: 12 })
    expect(parsearMeses('1')).toEqual({ ok: true, meses: 1 })
    expect(parsearMeses('120')).toEqual({ ok: true, meses: 120 })
  })
  it.each(['0', '121', '-3', '12,5', '12.5', 'abc', '1e2'])('rechaza «%s»', (t) => {
    expect(parsearMeses(t)).toEqual({ ok: false, error: ERROR })
  })
})
