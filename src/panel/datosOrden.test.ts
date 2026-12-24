import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cargarDatosOrden, cargarLotesDocumento, cargarProductosPorCodigo, crearOrden } from './datosOrden'

type Llamada = { tabla: string; cols?: string; filtros: Array<[string, ...unknown[]]> }
const llamadas: Llamada[] = []
let respuestas: Record<string, (l: Llamada) => unknown[]> = {}

vi.mock('../lib/supabase', async () => {
  const { fetchAll } = await import('../lib/fetchAll')
  const consulta = (tabla: string) => {
    const l: Llamada = { tabla, filtros: [] }
    llamadas.push(l)
    const q: Record<string, unknown> = {}
    for (const op of ['not', 'neq', 'eq', 'in', 'order']) q[op] = (...a: unknown[]) => (l.filtros.push([op, ...a]), q)
    q.select = (cols: string) => ((l.cols = cols), q)
    q.insert = (fila: unknown) => (l.filtros.push(['insert', fila]), q)
    q.single = () => Promise.resolve({ data: { id: 'nueva' }, error: null })
    q.range = () => Promise.resolve({ data: respuestas[tabla]?.(l) ?? [], error: null })
    q.maybeSingle = () => Promise.resolve({ data: null, error: null })
    q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve({ data: respuestas[tabla]?.(l) ?? [], error: null }).then(ok, ko)
    return q
  }
  return { db: { from: consulta }, fetchAll }
})
vi.mock('./historial/datosHistorial', () => ({ cargarEstandares: () => Promise.resolve([]) }))

beforeEach(() => {
  llamadas.length = 0
  respuestas = {}
})

describe('cargarDatosOrden', () => {
  it('pide solo las fabricaciones abiertas para los tanques y los lotes por separado, sin leer envasados/fraccionados', async () => {
    respuestas = {
      fabricaciones: (l) =>
        l.cols === 'lote'
          ? [{ lote: ' L1 ' }, { lote: 'L2' }, { lote: null }]
          : [{ id: 'a', lote: 'L1', producto_id: 'p', tanque_id: 't', litros: 100, estado: 'fabricando' }],
    }
    const d = await cargarDatosOrden()
    const abiertas = llamadas.find((l) => l.tabla === 'fabricaciones' && l.cols !== 'lote')!
    expect(abiertas.filtros).toContainEqual(['in', 'estado', ['cola', 'fabricando', 'pausada', 'en_control', 'para_envasar']])
    expect(d.fabricacionesAbiertas).toEqual([{ id: 'a', producto_id: 'p', tanque_id: 't', lote: 'L1', litros: 100, estado: 'fabricando', sinAsignar: 100 }])
    expect(d.lotesAbiertos).toEqual(['L1', 'L2'])
    expect(llamadas.some((l) => l.tabla === 'fraccionados')).toBe(false)
    expect(llamadas.filter((l) => l.tabla === 'envasados').every((l) => l.cols?.includes('fabricacion_id'))).toBe(true)
  })

  it('076: de un envasado en marcha queda asignado solo lo que falta declarar (pallets incluidos)', async () => {
    respuestas = {
      fabricaciones: (l) => (l.cols === 'lote' ? [] : [{ id: 'a', lote: 'L1', producto_id: 'p', tanque_id: 't', litros: 1000, estado: 'para_envasar' }]),
      envasados: () => [
        { id: 'v1', fabricacion_id: 'a', estado: 'activo', cantidad: 100, presentaciones: { litros_equiv: 5 } },
        { id: 'v2', fabricacion_id: 'a', estado: 'cola', cantidad: 10, presentaciones: { litros_equiv: 5 } },
        { id: 'v3', fabricacion_id: 'a', estado: 'finalizado', cantidad: 20, presentaciones: { litros_equiv: 5 } },
      ],
      participaciones: () => [
        { entidad_id: 'v1', cantidad: 30, cantidad_corregida: null, unidad: 'u' },
        { entidad_id: 'v1', cantidad: 50, cantidad_corregida: 40, unidad: 'u' },
        { entidad_id: 'v1', cantidad: null, cantidad_corregida: null, unidad: null },
      ],
    }
    const d = await cargarDatosOrden()
    // v1: faltan 100 - 70 = 30 u (150 L); v2 en cola: 10 u (50 L); v3 finalizado no cuenta
    expect(d.asignados).toEqual({ a: 200 })
    expect(d.fabricacionesAbiertas[0].sinAsignar).toBe(1000 - 650)
    const tramos = llamadas.find((l) => l.tabla === 'participaciones')!
    expect(tramos.filtros).toContainEqual(['in', 'entidad_id', ['v1']])
  })
})

describe('cargarLotesDocumento', () => {
  it('consulta solo los lotes del PDF en la tabla de la pestaña', async () => {
    respuestas = { envasados: () => [{ lote: '99001' }] }
    const r = await cargarLotesDocumento('envasado', ['99001', '99002'])
    expect([...r]).toEqual(['99001'])
    expect(llamadas).toHaveLength(1)
    expect(llamadas[0].tabla).toBe('envasados')
    expect(llamadas[0].filtros).toContainEqual(['in', 'lote', ['99001', '99002']])
  })
  it('fraccionado mira fraccionados, no envasados', async () => {
    respuestas = { fraccionados: () => [{ lote: '99003' }] }
    const r = await cargarLotesDocumento('fraccionado', ['99003'])
    expect(r.has('99003')).toBe(true)
    expect(llamadas.map((l) => l.tabla)).toEqual(['fraccionados'])
  })
  it('sin lotes no consulta', async () => {
    expect((await cargarLotesDocumento('envasado', [])).size).toBe(0)
    expect(llamadas).toHaveLength(0)
  })
})

describe('cargarProductosPorCodigo', () => {
  it('el producto más reciente por código, solo fraccionados con producto y no cancelados', async () => {
    respuestas = {
      fraccionados: () => [
        { codigo: '900501', producto_id: 'nuevo' },
        { codigo: '900501', producto_id: 'viejo' },
        { codigo: '900502', producto_id: 'otro' },
      ],
    }
    const r = await cargarProductosPorCodigo(['900501', '900502'])
    expect([...r]).toEqual([['900501', 'nuevo'], ['900502', 'otro']])
    expect(llamadas[0].filtros).toEqual(
      expect.arrayContaining([['in', 'codigo', ['900501', '900502']], ['not', 'producto_id', 'is', null], ['neq', 'estado', 'cancelado']]),
    )
  })
  it('sin códigos no consulta', async () => {
    expect((await cargarProductosPorCodigo([])).size).toBe(0)
    expect(llamadas).toHaveLength(0)
  })
})

describe('crearOrden', () => {
  it('una fabricación «sin tanque» se guarda con tanque_id null (029)', async () => {
    await crearOrden('fabricacion', { tanque_id: 'sin-tanque', producto_id: 'p', litros: 500, lote: '', operaria_id: null })
    const ins = llamadas.find((l) => l.tabla === 'fabricaciones')!.filtros.find((f) => f[0] === 'insert')!
    expect(ins[1]).toMatchObject({ tanque_id: null, litros: 500 })
  })
  it('devuelve el id de la fabricación creada', async () => {
    expect(await crearOrden('fabricacion', { tanque_id: 't1', producto_id: 'p', litros: 500, lote: '', operaria_id: null })).toEqual({
      error: null,
      id: 'nueva',
    })
  })
  it('con tanque elegido lo deja como está', async () => {
    await crearOrden('fabricacion', { tanque_id: 't1', producto_id: 'p', litros: 500, lote: '', operaria_id: null })
    expect(llamadas.find((l) => l.tabla === 'fabricaciones')!.filtros[0][1]).toMatchObject({ tanque_id: 't1' })
  })
})

describe('cargarDatosOrden: lo ya envasado (036)', () => {
  it('sinAsignar descuenta también las partes finalizadas; asignados sigue con las abiertas', async () => {
    respuestas = {
      fabricaciones: (l) => (l.cols === 'lote' ? [] : [{ id: 'a', lote: 'L1', producto_id: 'p', tanque_id: 't', litros: 100, estado: 'para_envasar' }]),
      envasados: () => [
        { fabricacion_id: 'a', estado: 'finalizado', cantidad: 15, presentaciones: { litros_equiv: 5 } },
        { fabricacion_id: 'a', estado: 'cola', cantidad: 2, presentaciones: { litros_equiv: 5 } },
      ],
    }
    const d = await cargarDatosOrden()
    const env = llamadas.find((l) => l.tabla === 'envasados')!
    expect(env.filtros).toContainEqual(['in', 'estado', ['cola', 'activo', 'pausado', 'finalizado']])
    // Solo los de fabricaciones abiertas: el historial de envasados crece sin límite (PostgREST corta en 1000).
    expect(env.filtros).toContainEqual(['in', 'fabricacion_id', ['a']])
    expect(d.fabricacionesAbiertas[0].sinAsignar).toBe(15)
    expect(d.asignados).toEqual({ a: 10 })
  })
})

describe('cargarDatosOrden sin fabricaciones abiertas', () => {
  it('no consulta envasados', async () => {
    await cargarDatosOrden()
    expect(llamadas.some((l) => l.tabla === 'envasados')).toBe(false)
  })
})
