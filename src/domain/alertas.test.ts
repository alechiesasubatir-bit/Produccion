import { describe, expect, it } from 'vitest'
import { excesoDeFila, excedidos, type Alerta } from './alertas'
import type { FilaFlujo } from './flujo'

const alerta = (over: Partial<Alerta>): Alerta => ({
  id: 'a',
  tipo: 'granel_excedido',
  entidad: 'fabricacion',
  entidad_id: 'F1',
  texto: 'Los envasados del lote 1 (X) suman 105 L y el granel es 100 L.',
  creada: '2026-12-08T10:00:00Z',
  leida: false,
  pospuesta_hasta: null,
  ...over,
})
const fila = (over: Partial<FilaFlujo>) => ({ entidad: 'envasado', id: 'V1', fabricacion_id: null, granel_id: null, lote: null, lote_doc: null, ...over }) as FilaFlujo

describe('excedidos (036)', () => {
  it('solo toma las alertas granel_excedido, por entidad_id', () => {
    const m = excedidos([alerta({}), alerta({ id: 'b', tipo: 'sin_operaria', entidad_id: 'F2' })])
    expect([...m.keys()]).toEqual(['F1'])
    expect(m.get('F1')).toMatch(/suman 105 L/)
  })
})

describe('excesoDeFila', () => {
  const m = excedidos([alerta({}), alerta({ id: 'c', entidad: 'envasado', entidad_id: 'S1', texto: 'stock' })])
  it('la fabricación con alerta', () => {
    expect(excesoDeFila(fila({ entidad: 'fabricacion', id: 'F1' }), m, [])).toEqual({ entidad: 'fabricacion', id: 'F1', texto: expect.stringMatching(/105/) })
  })
  it('un envasado de esa fabricación apunta a la fabricación', () => {
    expect(excesoDeFila(fila({ id: 'V9', fabricacion_id: 'F1' }), m, [])).toMatchObject({ entidad: 'fabricacion', id: 'F1' })
  })
  it('un envasado de stock del mismo granel y lote que el de la alerta', () => {
    const filas = [fila({ id: 'S1', granel_id: 'G', lote_doc: 'L9' }), fila({ id: 'S2', granel_id: 'G', lote_doc: 'L9' })]
    expect(excesoDeFila(filas[1], m, filas)).toEqual({ entidad: 'envasado', id: 'S1', texto: 'stock' })
  })
  it('sin alerta: null', () => {
    expect(excesoDeFila(fila({ entidad: 'fabricacion', id: 'F3' }), m, [])).toBeNull()
    expect(excesoDeFila(fila({ id: 'S3', granel_id: 'G', lote_doc: 'OTRO' }), m, [fila({ id: 'S1', granel_id: 'G', lote_doc: 'L9' })])).toBeNull()
  })
})
