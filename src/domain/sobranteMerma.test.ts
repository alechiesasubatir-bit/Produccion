import { describe, expect, it } from 'vitest'
import {
  buscarArticulos,
  leerDiferencia,
  textoDiferencia,
  faltanConsumibles,
  resumenLote,
  sugerirArticulos,
  totalesConsumibles,
  type Articulo,
  type RenglonSM,
} from './sobranteMerma'

const art = (codigo: string, descripcion: string, contenido: number | null, activo = true, presentacion: string | null = null): Articulo => ({
  codigo,
  descripcion,
  producto_base: 'limpiador desodorante pino silvestre',
  presentacion,
  contenido,
  activo,
})

const pino = [
  art('212510', 'Limpiador Desodorante Pino Silvestre x 10 L', 10),
  art('212505', 'Limpiador Desodorante Pino Silvestre x 5 L', 5),
  art('212507', 'Limpiador Desodorante Pino Silvestre x 1.5 L', 1.5),
  art('212501', 'Limpiador Desodorante Pino Silvestre x 1 L', 1, false),
  art('212599', 'Limpiador Desodorante Pino Silvestre Pack', null),
  { ...art('213501', 'Anti-Grasa x 1 L', 1), producto_base: 'anti-grasa' },
]

const renglon = (r: Partial<RenglonSM>): RenglonSM => ({
  id: 'R',
  entidad: 'envasado',
  entidad_id: 'V1',
  tipo: 'sobrante',
  articulo_codigo: '212505',
  descripcion: 'Pino x 5 L',
  unidades: 1,
  consumibles: null,
  cargado_at: '2026-12-10T12:00:00Z',
  cargado_por: null,
  cargado_empleado: null,
  ...r,
})

describe('sugerirArticulos', () => {
  it('la presentación de la orden primero y después las más chicas del mismo producto', () => {
    expect(sugerirArticulos(pino, '212505').map((a) => a.codigo)).toEqual(['212505', '212507'])
  })
  it('de mayor a menor entre las chicas', () => {
    expect(sugerirArticulos(pino, '212510').map((a) => a.codigo)).toEqual(['212510', '212505', '212507'])
  })
  it('sin código o desconocido: nada', () => {
    expect(sugerirArticulos(pino, null)).toEqual([])
    expect(sugerirArticulos(pino, 'NO')).toEqual([])
  })
})

describe('buscarArticulos', () => {
  it('por descripción sin importar mayúsculas', () => {
    expect(buscarArticulos(pino, 'pino 1.5').map((a) => a.codigo)).toEqual(['212507'])
  })
  it('por código, y también los sin presentación', () => {
    expect(buscarArticulos(pino, '2125').map((a) => a.codigo)).toEqual(['212510', '212505', '212507', '212599'])
    expect(buscarArticulos(pino, 'pack').map((a) => a.codigo)).toEqual(['212599'])
  })
  it('texto vacío: nada; máximo 20', () => {
    expect(buscarArticulos(pino, '  ')).toEqual([])
    const muchos = Array.from({ length: 30 }, (_, i) => art(`X${i}`, 'Pino', 1))
    expect(buscarArticulos(muchos, 'pino')).toHaveLength(20)
  })
})

describe('resumenLote', () => {
  it('sobrante y merma', () => {
    expect(
      resumenLote([
        renglon({ unidades: 12 }),
        renglon({ unidades: 3 }),
        renglon({ tipo: 'merma', unidades: 4 }),
      ]),
    ).toBe('Sobrante 15 u · Merma 4 u')
  })
  it('solo merma; nada → null', () => {
    expect(resumenLote([renglon({ tipo: 'merma', unidades: 4 })])).toBe('Merma 4 u')
    expect(resumenLote([])).toBeNull()
  })
})

describe('totalesConsumibles', () => {
  it('suma por tipo y código', () => {
    const c = (codigo: string, total: number) => ({ codigo, descripcion: `d-${codigo}`, por_unidad: 1, total })
    expect(
      totalesConsumibles([
        renglon({ tipo: 'merma', consumibles: [c('E-50', 2)] }),
        renglon({ consumibles: [c('E-50', 12), c('CJ-4', 3)] }),
        renglon({ consumibles: [c('E-50', 1)] }),
        renglon({ consumibles: null }),
      ]),
    ).toEqual([
      { tipo: 'sobrante', codigo: 'CJ-4', descripcion: 'd-CJ-4', cantidad: 3 },
      { tipo: 'sobrante', codigo: 'E-50', descripcion: 'd-E-50', cantidad: 13 },
      { tipo: 'merma', codigo: 'E-50', descripcion: 'd-E-50', cantidad: 2 },
    ])
  })
})

describe('faltanConsumibles', () => {
  it('los renglones sin copia de consumibles', () => {
    const a = renglon({ id: 'A' })
    const b = renglon({ id: 'B', consumibles: [] })
    expect(faltanConsumibles([a, b])).toEqual([a])
  })
})

describe('diferencia sin declarar (045)', () => {
  it('lee el detalle de la base', () => {
    expect(leerDiferencia('{"tipo": "sobrante", "litros": 330, "unidad": "L"}')).toEqual({ tipo: 'sobrante', litros: 330, unidad: 'L' })
    expect(leerDiferencia('{"tipo": "merma", "litros": 1.5, "unidad": "kg"}')).toEqual({ tipo: 'merma', litros: 1.5, unidad: 'kg' })
  })
  it('un detalle raro o ausente no es una diferencia', () => {
    expect(leerDiferencia(undefined)).toBeNull()
    expect(leerDiferencia('no es json')).toBeNull()
    expect(leerDiferencia('{"tipo": "otra", "litros": 3, "unidad": "L"}')).toBeNull()
    expect(leerDiferencia('{"tipo": "merma", "litros": 0, "unidad": "L"}')).toBeNull()
  })
  it('el aviso dice cuánto falta y como qué', () => {
    expect(textoDiferencia({ tipo: 'sobrante', litros: 330, unidad: 'L' })).toBe(
      'Lo declarado no coincide con el PDF: faltan declarar 330 L como sobrante.',
    )
    expect(textoDiferencia({ tipo: 'merma', litros: 1.5, unidad: 'kg' })).toBe('Lo declarado no coincide con el PDF: faltan declarar 1,5 kg como merma.')
  })
})
