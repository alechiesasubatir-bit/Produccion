import { describe, expect, it } from 'vitest'
import { resumenOperarias, textoResumen, totalAbierto, type PalletAbierto } from './palletAbierto'

const AHORA = Date.parse('2026-12-30T15:00:00Z') // 12:00 en Montevideo
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString()
const op = (empleado_id: string, nombre: string, min: number) => ({ empleado_id, nombre, desde: hace(min) })
const aporte = (id: string, empleado_id: string, unidades: number) => ({ id, empleado_id, unidades, creado_at: hace(30) })
const abierto = (over: Partial<PalletAbierto> = {}): PalletAbierto => ({
  id: 'AB1', entidad_id: 'V1', abierto_at: hace(60), pallet_id: null, aportes: [aporte('a1', 'A', 75), aporte('a2', 'B', 28)], ...over,
})
const base = { operarias: [op('A', 'Ana', 5)], pallets: [], abiertos: [], declarado: {}, ahora: AHORA }

describe('totalAbierto (078)', () => {
  it('suma lo que agregó cada una', () => expect(totalAbierto(abierto())).toBe(103))
})

describe('resumenOperarias (078)', () => {
  it('separa lo cerrado de lo abierto', () => {
    const [r] = resumenOperarias({
      ...base,
      pallets: [{ id: 'P1', empleado_id: 'A', participacion_id: 't1', unidades: 103 }],
      abiertos: [abierto({ aportes: [aporte('a1', 'A', 40)] })],
      declarado: { A: 143 },
    })
    expect(r).toMatchObject({ cerradas: 103, abiertas: 40, sinPallet: 0 })
  })

  it('un pallet cerrado entre dos reparte lo de cada una, sin contarlo dos veces', () => {
    const rs = resumenOperarias({
      ...base,
      operarias: [op('A', 'Ana', 5), op('B', 'Bea', 5)],
      pallets: [{ id: 'P1', empleado_id: null, participacion_id: null, unidades: 103 }],
      abiertos: [abierto({ pallet_id: 'P1' })],
      declarado: { A: 75, B: 28 },
    })
    expect(rs.map((r) => [r.cerradas, r.abiertas, r.sinPallet])).toEqual([[75, 0, 0], [28, 0, 0]])
  })

  it('un pallet cerrado de una sola (con su nombre) tampoco se cuenta dos veces', () => {
    const [r] = resumenOperarias({
      ...base,
      pallets: [{ id: 'P1', empleado_id: 'A', participacion_id: null, unidades: 75 }],
      abiertos: [abierto({ pallet_id: 'P1', aportes: [aporte('a1', 'A', 75)] })],
      declarado: { A: 75 },
    })
    expect(r).toMatchObject({ cerradas: 75, sinPallet: 0 })
  })

  it('lo declarado antes sin pallet queda aparte y nunca es negativo', () => {
    const pallets = [{ id: 'P1', empleado_id: 'A', participacion_id: 't1', unidades: 143 }]
    expect(resumenOperarias({ ...base, pallets, declarado: { A: 150 } })[0].sinPallet).toBe(7)
    expect(resumenOperarias({ ...base, pallets, declarado: { A: 100 } })[0].sinPallet).toBe(0)
  })

  it('marca a quien lleva más de 10 minutos sin cargar', () => {
    const [vieja, reciente] = resumenOperarias({ ...base, operarias: [op('A', 'Ana', 11), op('B', 'Bea', 9)] })
    expect(vieja.sinCargarDesde).toBe(hace(11))
    expect(reciente.sinCargarDesde).toBeNull()
    const [pausada] = resumenOperarias({ ...base, operarias: [op('A', 'Ana', 11)], enCurso: false })
    expect(pausada.sinCargarDesde).toBeNull()
  })
})

describe('textoResumen (078)', () => {
  const r = { empleado_id: 'A', nombre: 'Ana', cerradas: 0, abiertas: 0, sinPallet: 0, sinCargarDesde: null }
  it('lo cerrado y lo abierto', () => expect(textoResumen({ ...r, cerradas: 103, abiertas: 40 })).toBe('103 u cerradas · 40 u en pallet abierto'))
  it('lo que quedó sin pallet', () => expect(textoResumen({ ...r, sinPallet: 7 })).toBe('7 u sin pallet'))
  it('sin cargar', () => expect(textoResumen({ ...r, sinCargarDesde: '2026-12-30T14:56:00Z' })).toBe('sin cargar nada desde las 11:56'))
  it('recién entró', () => expect(textoResumen(r)).toBe('todavía sin unidades'))
})
