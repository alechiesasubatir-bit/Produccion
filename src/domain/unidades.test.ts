import { describe, expect, it } from 'vitest'
import { sufijoUnidades, unidadDeProducto, unidadesEstimadas } from './unidades'

describe('unidadDeProducto', () => {
  it('polvo en kg; líquido, denso y desconocido en L', () => {
    expect(unidadDeProducto('polvo')).toBe('kg')
    expect(unidadDeProducto('liquido')).toBe('L')
    expect(unidadDeProducto('denso')).toBe('L')
    expect(unidadDeProducto(null)).toBe('L')
    expect(unidadDeProducto(undefined)).toBe('L')
  })
})

describe('unidadesEstimadas', () => {
  it('kilos / peso de la presentación, redondeado', () => {
    expect(unidadesEstimadas(30, 3)).toBe(10)
    expect(unidadesEstimadas(10, 3)).toBe(3)
  })
  it('si redondea a 0 no estima (nunca «≈ 0 u»)', () => {
    expect(unidadesEstimadas(1, 3)).toBeNull()
    expect(sufijoUnidades(1, 3)).toBe('')
    expect(unidadesEstimadas(0, 3)).toBeNull()
  })
  it('sin peso o sin kilos no estima', () => {
    expect(unidadesEstimadas(5, null)).toBeNull()
    expect(unidadesEstimadas(5, 0)).toBeNull()
    expect(unidadesEstimadas(5, -1)).toBeNull()
    expect(unidadesEstimadas(null, 3)).toBeNull()
  })
})
