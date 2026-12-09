import { describe, expect, it } from 'vitest'
import { aHojaExcel } from './excel'

describe('aHojaExcel', () => {
  it('encabezado en negrita; números como números, textos como texto y vacíos vacíos', () => {
    const hoja = aHojaExcel(
      [
        { titulo: 'Lote', valor: (f: { lote: string; litros: number | null }) => f.lote },
        { titulo: 'Litros', valor: (f) => f.litros },
      ],
      [{ lote: '18015', litros: 500.5 }, { lote: '18016', litros: null }],
    )
    expect(hoja[0]).toEqual([{ value: 'Lote', fontWeight: 'bold' }, { value: 'Litros', fontWeight: 'bold' }])
    expect(hoja[1]).toEqual([{ type: String, value: '18015' }, { type: Number, value: 500.5 }])
    expect(hoja[2]).toEqual([{ type: String, value: '18016' }, null])
  })
})
