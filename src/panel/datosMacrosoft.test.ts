import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renglonesDe } from './datosArticulos'
import { bajarTxt, declaracionesDelRango, pendientesMacrosoft } from './datosMacrosoft'

type Llamada = { tabla: string; cols?: string; filtros: Array<[string, ...unknown[]]> }
const llamadas: Llamada[] = []
let respuestas: Record<string, (l: Llamada) => unknown[]> = {}

vi.mock('../lib/supabase', async () => {
  const { fetchAll } = await import('../lib/fetchAll')
  const consulta = (tabla: string) => {
    const l: Llamada = { tabla, filtros: [] }
    llamadas.push(l)
    const q: Record<string, unknown> = {}
    for (const op of ['is', 'eq', 'in', 'gte', 'lt', 'order']) q[op] = (...a: unknown[]) => (l.filtros.push([op, ...a]), q)
    q.select = (cols: string) => ((l.cols = cols), q)
    q.range = () => Promise.resolve({ data: respuestas[tabla]?.(l) ?? [], error: null })
    q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve({ data: respuestas[tabla]?.(l) ?? [], error: null }).then(ok, ko)
    return q
  }
  return { db: { from: consulta }, fetchAll }
})

const renglon = (over: object) => ({
  id: 'S1', entidad: 'envasado', entidad_id: 'V1', tipo: 'merma', articulo_codigo: '212205', descripcion: 'Pino x 5 L',
  unidades: 3, consumibles: null, cargado_at: '2026-12-10T13:00:00Z', cargado_por: null, cargado_empleado: null, declaracion_id: null, ...over,
})

beforeEach(() => {
  llamadas.length = 0
  respuestas = {}
})

describe('pendientesMacrosoft', () => {
  it('solo los sin declarar, con su orden; descarta las órdenes canceladas', async () => {
    respuestas = {
      sobrantes_mermas: () => [
        renglon({}),
        renglon({ id: 'S2', entidad: 'fraccionado', entidad_id: 'X1', tipo: 'sobrante' }),
        renglon({ id: 'S3', entidad_id: 'V9' }),
      ],
      v_historial: () => [
        { entidad: 'envasado', id: 'V1', estado: 'finalizado', producto: 'Pino', presentacion: '5 L', descripcion: 'Pino Silvestre x 5 L', lote: '18015', lote_doc: null },
        { entidad: 'fraccionado', id: 'X1', estado: 'activo', producto: 'Soda', presentacion: '900 g', descripcion: null, lote: 'LF1', lote_doc: 'LF 1' },
        { entidad: 'envasado', id: 'V9', estado: 'cancelado', producto: 'Pino', presentacion: '5 L', descripcion: null, lote: 'L9', lote_doc: null },
      ],
    }
    const p = await pendientesMacrosoft()
    expect(llamadas.find((l) => l.tabla === 'sobrantes_mermas')!.filtros).toContainEqual(['is', 'declaracion_id', null])
    expect(p.map((r) => r.id)).toEqual(['S1', 'S2'])
    expect(p[0].orden).toEqual({ tipo: 'Envasado', lote: '18015', titulo: 'Pino Silvestre x 5 L' })
    expect(p[1].orden).toEqual({ tipo: 'Fraccionado', lote: 'LF 1', titulo: 'Soda 900 g' })
  })

  it('sin pendientes no consulta las órdenes', async () => {
    expect(await pendientesMacrosoft()).toEqual([])
    expect(llamadas.some((l) => l.tabla === 'v_historial')).toBe(false)
  })
})

describe('declaracionesDelRango', () => {
  it('corta por declarado_at en Montevideo, hasta inclusive, lo más nuevo primero', async () => {
    respuestas = { declaraciones_macrosoft: () => [{ id: 'D1' }] }
    expect(await declaracionesDelRango('2026-12-01', '2026-12-11')).toEqual([{ id: 'D1' }])
    const l = llamadas.find((x) => x.tabla === 'declaraciones_macrosoft')!
    expect(l.filtros).toContainEqual(['gte', 'declarado_at', '2026-12-01T00:00:00-03:00'])
    expect(l.filtros).toContainEqual(['lt', 'declarado_at', '2026-12-12T03:00:00.000Z'])
    expect(l.filtros).toContainEqual(['order', 'declarado_at', { ascending: false }])
  })
})

describe('renglonesDe', () => {
  it('trae la fecha de la declaración aplanada', async () => {
    respuestas = {
      sobrantes_mermas: () => [
        { ...renglon({ declaracion_id: 'D1' }), declaraciones_macrosoft: { declarado_at: '2026-12-11T13:00:00Z' } },
        { ...renglon({ id: 'S2' }), declaraciones_macrosoft: null },
      ],
    }
    const r = await renglonesDe('envasado', 'V1')
    expect(llamadas[0].cols).toBe('*, declaraciones_macrosoft(declarado_at)')
    expect(r[0]).toMatchObject({ id: 'S1', declaracion_id: 'D1', declarado_at: '2026-12-11T13:00:00Z' })
    expect(r[0]).not.toHaveProperty('declaraciones_macrosoft')
    expect(r[1].declarado_at).toBeNull()
  })
})

describe('bajarTxt', () => {
  afterEach(() => vi.restoreAllMocks())

  it('baja el contenido exacto con el nombre dado', async () => {
    let blob: Blob | null = null
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), 'blob:x')) as never
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('STOCK_11-12-2026_EGRESO.txt')
      expect(this.href).toBe('blob:x')
    })
    bajarTxt('STOCK_11-12-2026_EGRESO.txt', '212205,-3\r\n212210,-1')
    expect(click).toHaveBeenCalledOnce()
    expect(blob!.type).toBe('text/plain')
    expect(await blob!.text()).toBe('212205,-3\r\n212210,-1')
  })
})
