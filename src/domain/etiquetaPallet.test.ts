import { describe, expect, it } from 'vitest'
import { datosEtiqueta, tipoPallet } from './etiquetaPallet'

describe('etiqueta del pallet (039)', () => {
  it('datos: título, lote, unidades, número, fecha y tipo de orden', () => {
    const d = datosEtiqueta(
      { entidad: 'envasado', producto: 'Lavandina', presentacion: '5 L', descripcion: null, lote: '18015', lote_doc: null },
      { numero: 2, unidades: 120, declarado_at: '2026-12-09T13:05:00Z' },
    )
    expect(d).toEqual({ titulo: 'Lavandina 5 L', lote: '18015', unidades: 120, numero: 2, fecha: '09/12/2026 10:05', tipo: 'Envasado' })
  })
  it('la descripción de la orden manda y el lote del documento también', () => {
    const d = datosEtiqueta(
      { entidad: 'fraccionado', producto: 'Soda', presentacion: '900 g', descripcion: 'Soda cáustica x 900 g', lote: 'X', lote_doc: 'LF7' },
      { numero: 1, unidades: 30, declarado_at: '2026-12-09T13:05:00Z' },
    )
    expect(d).toMatchObject({ titulo: 'Soda cáustica x 900 g', lote: 'LF7', tipo: 'Fraccionado' })
  })
  it('bidones para líquidos y densos; cajas para polvo o sin tipo', () => {
    expect(tipoPallet('liquido')).toBe('bidones')
    expect(tipoPallet('denso')).toBe('bidones')
    expect(tipoPallet('polvo')).toBe('cajas')
    expect(tipoPallet(null)).toBe('cajas')
  })
})
