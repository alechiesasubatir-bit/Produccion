import { describe, expect, it } from 'vitest'
import { aHojaExcel } from './excel'
import { COLUMNAS_EXCEL_SM, filtrarDeclaracionesSM, filtrarPendientesSM } from './macrosoft'

const p = (over: object) => ({
  id: 'S1',
  tipo: 'merma' as const,
  articulo_codigo: '212205',
  descripcion: 'Pino Silvestre x 5 L',
  unidades: 3,
  cargado_at: '2026-12-10T13:00:00Z',
  orden: { tipo: 'Envasado', lote: '18015', titulo: 'Pino Silvestre x 5 L' },
  ...over,
})
const pendientes = [
  p({}),
  p({ id: 'S2', tipo: 'sobrante', articulo_codigo: '330100', descripcion: 'Soda Cáustica 900 g', orden: { tipo: 'Fraccionado', lote: 'LF1', titulo: 'Soda Cáustica 900 g' } }),
]
const ids = (f: { id: string }[]) => f.map((r) => r.id)

describe('filtros de Merma / Sobrante', () => {
  it('sin filtro devuelve todo', () => {
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: '  ' }))).toEqual(['S1', 'S2'])
  })

  it('Tipo deja solo merma o solo sobrante', () => {
    expect(ids(filtrarPendientesSM(pendientes, { tipo: 'merma', texto: '' }))).toEqual(['S1'])
    expect(ids(filtrarPendientesSM(pendientes, { tipo: 'sobrante', texto: '' }))).toEqual(['S2'])
  })

  it('Buscar encuentra por código, lote, producto u orden, sin importar tildes ni mayúsculas', () => {
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: '3301' }))).toEqual(['S2'])
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: '18015' }))).toEqual(['S1'])
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: 'caustica' }))).toEqual(['S2'])
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: 'fraccionado' }))).toEqual(['S2'])
    // todas las palabras, en cualquier orden
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: '5 pino' }))).toEqual(['S1'])
    expect(ids(filtrarPendientesSM(pendientes, { tipo: '', texto: 'pino soda' }))).toEqual([])
  })

  it('Tipo y Buscar juntos', () => {
    expect(filtrarPendientesSM(pendientes, { tipo: 'merma', texto: 'soda' })).toEqual([])
  })

  it('lo declarado se busca por archivo, quién declaró o un código del TXT', () => {
    const d = [
      { id: 'D1', tipo: 'sobrante' as const, archivo: 'STOCK_09-12-2026_INGRESO.txt', declarado_email: 'admin@x.test', contenido: '212205, 4\r\n212210, 1' },
      { id: 'D2', tipo: 'merma' as const, archivo: 'STOCK_10-12-2026_EGRESO.txt', declarado_email: null, contenido: '330100,-2' },
    ]
    expect(ids(filtrarDeclaracionesSM(d, { tipo: '', texto: '212210' }))).toEqual(['D1'])
    expect(ids(filtrarDeclaracionesSM(d, { tipo: '', texto: 'egreso' }))).toEqual(['D2'])
    expect(ids(filtrarDeclaracionesSM(d, { tipo: '', texto: 'admin' }))).toEqual(['D1'])
    expect(ids(filtrarDeclaracionesSM(d, { tipo: 'merma', texto: '' }))).toEqual(['D2'])
  })

  it('el Excel lleva un renglón por fila con las unidades como número', () => {
    const hoja = aHojaExcel(COLUMNAS_EXCEL_SM, [pendientes[0]])
    expect(hoja[0].map((c) => (c as { value: string }).value)).toEqual(['Cargado', 'Tipo', 'Orden', 'Lote', 'Producto', 'Código', 'Descripción', 'Unidades'])
    expect(hoja[1]).toEqual([
      { type: String, value: '10/12/2026' },
      { type: String, value: 'Merma' },
      { type: String, value: 'Envasado' },
      { type: String, value: '18015' },
      { type: String, value: 'Pino Silvestre x 5 L' },
      { type: String, value: '212205' },
      { type: String, value: 'Pino Silvestre x 5 L' },
      { type: Number, value: 3 },
    ])
  })
})
