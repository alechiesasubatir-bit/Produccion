import { describe, expect, it } from 'vitest'
import { agruparFlujo, agruparFlujoPorLote, type FilaFlujo } from './flujo'
import { resumenDia } from './flujoDia'
import { estacionesDe } from './linea'

let n = 0
function fila(over: Partial<FilaFlujo> = {}): FilaFlujo {
  n += 1
  return {
    entidad: 'fabricacion',
    id: `x${n}`,
    estado: 'cola',
    corriendo: false,
    litros: null,
    cantidad: null,
    origen: null,
    fabricacion_id: null,
    operarias: [],
    fin: null,
    min_efectivos: null,
    created_at: `2026-11-30T10:${String(n % 60).padStart(2, '0')}:00Z`,
    ...over,
  } as FilaFlujo
}

const estaciones = (filas: FilaFlujo[]) => estacionesDe(agruparFlujo(filas), resumenDia(filas))
const de = (filas: FilaFlujo[], id: string) => estaciones(filas).find((e) => e.id === id)!

describe('estacionesDe', () => {
  it('cinco estaciones en orden', () => {
    expect(estaciones([]).map((e) => [e.numero, e.titulo])).toEqual([
      [1, 'Cola'],
      [2, 'Tanques'],
      [3, 'Envasado'],
      [4, 'Fraccionado'],
      [5, 'Terminadas hoy'],
    ])
  })

  it('cola: cantidad y litros esperando', () => {
    const cola = de([fila({ litros: 1200 }), fila({ litros: 1400 })], 'cola')
    expect(cola).toMatchObject({ cantidad: 2, dato: '2.600 L esperando', enMarcha: false })
    expect(de([], 'cola').dato).toBe('sin órdenes')
    expect(de([fila({ litros: null })], 'cola').dato).toBe('0 L esperando')
  })

  it('cola: litros y kilos van por separado, kg solo si hay', () => {
    expect(de([fila({ litros: 1200 }), fila({ litros: 300, producto_tipo: 'polvo' })], 'cola').dato).toBe('1.200 L · 300 kg esperando')
    expect(de([fila({ litros: 300, producto_tipo: 'polvo' })], 'cola').dato).toBe('300 kg esperando')
  })

  it('terminadas: litros, kilos y unidades', () => {
    const f = [
      fila({ estado: 'finalizada', litros: 1000, fin: '2026-11-30T12:00:00Z' }),
      fila({ estado: 'finalizada', litros: 200, producto_tipo: 'polvo', fin: '2026-11-30T12:10:00Z' }),
      fila({ entidad: 'envasado', estado: 'finalizado', cantidad: 50, fabricacion_id: 'x', fin: '2026-11-30T12:20:00Z' }),
    ]
    expect(de(f, 'terminadas').dato).toBe('1.000 L · 200 kg · 50 u')
    expect(de([fila({ estado: 'finalizada', litros: 1000, fin: '2026-11-30T12:00:00Z' })], 'terminadas').dato).toBe('1.000 L · 0 u')
  })

  it('tanques junta fabricando y para envasar con sus subgrupos', () => {
    const t = de(
      [
        fila({ estado: 'fabricando', corriendo: true }),
        fila({ estado: 'fabricando' }),
        fila({ estado: 'en_control' }),
        fila({ estado: 'para_envasar' }),
        fila({ estado: 'para_envasar' }),
      ],
      'tanques',
    )
    expect(t).toMatchObject({ cantidad: 5, dato: '3 fabricando · 2 listas', enMarcha: true })
    expect(t.subgrupos!.map((s) => [s.titulo, s.ordenes.length])).toEqual([
      ['Fabricando', 3],
      ['Listas para envasar', 2],
    ])
    expect(de([fila({ estado: 'fabricando' })], 'tanques').subgrupos!.map((s) => s.titulo)).toEqual(['Fabricando'])
    expect(de([], 'cola').subgrupos).toBeNull()
  })

  it('envasado y fraccionado: en marcha', () => {
    const env = de(
      [fila({ entidad: 'envasado', estado: 'activo', corriendo: true, fabricacion_id: 'f' }), fila({ entidad: 'envasado', estado: 'pausado', fabricacion_id: 'f' })],
      'envasado',
    )
    expect(env).toMatchObject({ cantidad: 2, dato: '1 en marcha', enMarcha: true })
    const fra = de([fila({ entidad: 'fraccionado', estado: 'pausado' })], 'fraccionado')
    expect(fra).toMatchObject({ cantidad: 1, dato: '0 en marcha', enMarcha: false })
  })

  it('terminadas: totales del día', () => {
    const t = de(
      [
        fila({ estado: 'finalizada', litros: 4800, fin: '2026-11-30T15:00:00Z' }),
        fila({ entidad: 'envasado', estado: 'finalizado', cantidad: 1240, fabricacion_id: 'f', fin: '2026-11-30T16:00:00Z' }),
      ],
      'terminadas',
    )
    expect(t).toMatchObject({ cantidad: 2, dato: '4.800 L · 1.240 u', enMarcha: false })
    expect(de([], 'terminadas').dato).toBe('0 L · 0 u')
  })
})

describe('estacionesDe con conteo (lotes)', () => {
  it('las tarjetas son lotes pero la estación cuenta órdenes', () => {
    const filas = [
      fila({ entidad: 'envasado', estado: 'activo', fabricacion_id: 'F1', corriendo: true }),
      fila({ entidad: 'envasado', estado: 'activo', fabricacion_id: 'F1', corriendo: true }),
      fila({ entidad: 'envasado', estado: 'activo', fabricacion_id: 'F1', corriendo: true }),
    ]
    const { grupos } = agruparFlujoPorLote(filas)
    const env = estacionesDe(grupos, resumenDia(filas), agruparFlujo(filas)).find((e) => e.id === 'envasado')!
    expect(env.ordenes).toHaveLength(1)
    expect(env.cantidad).toBe(3)
    expect(env.dato).toBe('3 en marcha')
  })
})
