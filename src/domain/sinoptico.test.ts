import { describe, expect, it } from 'vitest'
import type { FilaFlujo } from './flujo'
import { anchoTanque, filasDeOcho, ordenDelTanque } from './sinoptico'

const fila = (entidad: FilaFlujo['entidad'], id: string) => ({ entidad, id }) as FilaFlujo

describe('anchoTanque', () => {
  it('el más chico mide 40 y el más grande 80', () => {
    expect(anchoTanque(950, 950, 5800)).toBe(40)
    expect(anchoTanque(5800, 950, 5800)).toBe(80)
  })

  it('en el medio, proporcional', () => {
    expect(anchoTanque(3375, 950, 5800)).toBeCloseTo(60, 0)
  })

  it('si todos tienen la misma capacidad, 60', () => {
    expect(anchoTanque(2000, 2000, 2000)).toBe(60)
  })
})

describe('ordenDelTanque', () => {
  const fab = fila('fabricacion', 'f1')
  const env = fila('envasado', 'e1')

  it('tanque libre: ninguna', () => {
    expect(ordenDelTanque({ fabricacion_id: null, envasado_id: null }, [fab, env])).toBeNull()
  })

  it('fabricando: la fabricación', () => {
    expect(ordenDelTanque({ fabricacion_id: 'f1', envasado_id: null }, [env, fab])).toBe(fab)
  })

  it('envasando: el envasado', () => {
    expect(ordenDelTanque({ fabricacion_id: 'f1', envasado_id: 'e1' }, [fab, env])).toBe(env)
  })

  it('la fila todavía no llegó: ninguna', () => {
    expect(ordenDelTanque({ fabricacion_id: 'f1', envasado_id: null }, [])).toBeNull()
  })
})

describe('filasDeOcho', () => {
  const n = (k: number) => Array.from({ length: k }, (_, i) => i)
  it('16 → 8 + 8; 17 → 8 + 8 + 1; 0 → nada', () => {
    expect(filasDeOcho(n(16)).map((f) => f.length)).toEqual([8, 8])
    expect(filasDeOcho(n(17)).map((f) => f.length)).toEqual([8, 8, 1])
    expect(filasDeOcho([])).toEqual([])
  })
})
