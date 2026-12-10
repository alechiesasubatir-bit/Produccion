import { beforeEach, describe, expect, it, vi } from 'vitest'
import { filaH } from '../../test/fabricas'
import { cargarComprobante, listarComprobantes, nombreArchivo } from './datosComprobante'

type Llamada = { tabla: string; filtros: Array<[string, ...unknown[]]> }
const m = vi.hoisted(() => ({
  respuestas: {} as Record<string, (l: { tabla: string; filtros: Array<[string, ...unknown[]]> }) => unknown[]>,
  descarga: vi.fn(),
}))

vi.mock('../../lib/supabase', () => {
  const consulta = (tabla: string, esquema = 'produccion') => {
    const l: Llamada = { tabla: `${esquema}.${tabla}`, filtros: [] }
    const q: Record<string, unknown> = {}
    for (const op of ['select', 'eq', 'in', 'gte', 'lte', 'order']) q[op] = (...a: unknown[]) => (l.filtros.push([op, ...a]), q)
    q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve({ data: m.respuestas[l.tabla]?.(l) ?? [], error: null }).then(ok, ko)
    return q
  }
  return {
    db: { from: (t: string) => consulta(t) },
    supabase: { from: (t: string) => consulta(t, 'public'), storage: { from: () => ({ download: m.descarga }) } },
  }
})

const filtro = (l: Llamada, op: string, col: string) => l.filtros.find((f) => f[0] === op && f[1] === col)?.[2]

beforeEach(() => {
  m.respuestas = {}
  m.descarga.mockReset().mockResolvedValue({ data: new Blob(['%PDF']), error: null })
})

describe('cargarComprobante', () => {
  it('un documento con 3 envasados: órdenes por bloque, original y quién lo cargó', async () => {
    m.respuestas['produccion.documentos'] = () => [{ id: 'd1', tipo: 'envasado', lote: '99001', fecha: '2026-11-09', ruta: 'originales/d1.pdf', subido_por: 'u1', created_at: '2026-11-09T13:00:00Z' }]
    m.respuestas['public.perfiles'] = () => [{ id: 'u1', nombre: 'Alejandro' }]
    m.respuestas['produccion.v_historial'] = (l) =>
      filtro(l, 'eq', 'documento_id') === 'd1'
        ? [
            filaH({ entidad: 'envasado', id: 'e2', documento_id: 'd1', documento_bloque: 2, estado: 'cola', producto: 'Limpiador', presentacion: '10 L', lote_doc: '99001', lote: 'G-1' }),
            filaH({ entidad: 'envasado', id: 'e0', documento_id: 'd1', documento_bloque: 0, estado: 'finalizado', producto: 'Limpiador', presentacion: '1,5 L', lote_doc: '99001', lote: 'G-1' }),
            filaH({ entidad: 'envasado', id: 'e1', documento_id: 'd1', documento_bloque: 1, estado: 'finalizado', producto: 'Limpiador', presentacion: '5 L', lote_doc: '99001', lote: 'G-1' }),
          ]
        : []
    const { datos, original } = await cargarComprobante({ documentoId: 'd1' })
    expect(datos).toMatchObject({ tipo: 'envasado', lote: '99001', cargadoPor: 'Alejandro', cargadoAt: '2026-11-09T13:00:00Z' })
    expect(datos.ordenes.map((o) => [o.id, o.bloque, o.terminada, o.loteGranel])).toEqual([
      ['e0', 0, true, 'G-1'],
      ['e1', 1, true, 'G-1'],
      ['e2', 2, false, 'G-1'],
    ])
    expect(original).toBeInstanceOf(Blob)
    expect(m.descarga).toHaveBeenCalledWith('originales/d1.pdf')
  })

  it('suma el sobrante y la merma de cada envasado (042)', async () => {
    m.respuestas['produccion.documentos'] = () => [{ id: 'd1', tipo: 'envasado', lote: '99001', fecha: '2026-11-09', ruta: 'originales/d1.pdf', subido_por: null, created_at: '2026-11-09T13:00:00Z' }]
    m.respuestas['produccion.v_historial'] = (l) =>
      filtro(l, 'eq', 'documento_id') === 'd1'
        ? [
            filaH({ entidad: 'envasado', id: 'e0', documento_id: 'd1', documento_bloque: 0, estado: 'finalizado', producto: 'Pino', presentacion: '5 L' }),
            filaH({ entidad: 'envasado', id: 'e1', documento_id: 'd1', documento_bloque: 1, estado: 'finalizado', producto: 'Pino', presentacion: '1,5 L' }),
          ]
        : []
    const pedidos: unknown[] = []
    m.respuestas['produccion.sobrantes_mermas'] = (l) => {
      pedidos.push(filtro(l, 'in', 'entidad_id'))
      return [{ id: 'S1', entidad: 'envasado', entidad_id: 'e1', tipo: 'merma', articulo_codigo: 'A', descripcion: 'A', unidades: 4, consumibles: null, cargado_at: '', cargado_por: null, cargado_empleado: null }]
    }
    const { datos } = await cargarComprobante({ documentoId: 'd1' })
    expect(pedidos).toEqual([['e0', 'e1']])
    expect(datos.ordenes.map((o) => o.sobranteMerma?.map((r) => r.id))).toEqual([[], ['S1']])
  })

  it('si el original no se puede bajar, sigue con original null', async () => {
    m.respuestas['produccion.documentos'] = () => [{ id: 'd1', tipo: 'formula', lote: '1', fecha: '2026-10-21', ruta: 'originales/d1.pdf', subido_por: null, created_at: '2026-10-21T13:00:00Z' }]
    m.respuestas['produccion.v_historial'] = () => [filaH({ id: 'f1', documento_id: 'd1', documento_bloque: 0 })]
    m.descarga.mockResolvedValue({ data: null, error: { message: 'no' } })
    expect((await cargarComprobante({ documentoId: 'd1' })).original).toBeNull()
  })

  it('una orden sin PDF: comprobante armado con esa sola orden', async () => {
    m.respuestas['produccion.v_historial'] = () => [filaH({ entidad: 'fabricacion', id: 'f9', documento_id: null, estado: 'finalizada' })]
    const { datos, original } = await cargarComprobante({ entidad: 'fabricacion', id: 'f9' })
    expect(datos.tipo).toBe('sin_pdf')
    expect(datos.ordenes).toHaveLength(1)
    expect(original).toBeNull()
  })
})

describe('cargarComprobante: firma de quien liberó (037)', () => {
  const aprobado = { intento: 1, resultado: 'aprobado', con_parametros: false, ph: null, densidad: null, viscosidad: null, perfume_ok: null,
    perfume_comentario: null, visual_ok: null, visual_comentario: null, observaciones: null, firmado_nombre: 'Ana Admin', origen: 'panel', created_at: '2026-12-08T12:00:00Z' }
  const fab = () => filaH({ entidad: 'fabricacion', id: 'f9', documento_id: null, estado: 'para_envasar', controles: [aprobado] } as never)

  it('baja la imagen guardada en el control aprobado (no la firma actual)', async () => {
    m.respuestas['produccion.v_historial'] = () => [fab()]
    m.respuestas['produccion.controles'] = () => [{ fabricacion_id: 'f9', intento: 1, firma_archivo: 'U1/1700000000000.png' }]
    m.descarga.mockResolvedValue({ data: new Blob([new Uint8Array([137, 80, 78, 71])]), error: null })
    const { datos } = await cargarComprobante({ entidad: 'fabricacion', id: 'f9' })
    expect(m.descarga).toHaveBeenCalledWith('U1/1700000000000.png')
    expect(datos.ordenes[0].control?.firma?.tipo).toBe('png')
    expect(Array.from(datos.ordenes[0].control!.firma!.bytes)).toEqual([137, 80, 78, 71])
  })

  it('si la consulta de la firma falla (base sin la 037), el comprobante sale igual', async () => {
    m.respuestas['produccion.v_historial'] = () => [fab()]
    m.respuestas['produccion.controles'] = () => {
      throw new Error('column controles.firma_archivo does not exist')
    }
    const { datos } = await cargarComprobante({ entidad: 'fabricacion', id: 'f9' })
    expect(datos.ordenes[0].control?.firmante).toBe('Ana Admin')
    expect(datos.ordenes[0].control?.firma).toBeNull()
  })

  it('si la imagen no se puede bajar, sigue sin firma (queda el nombre)', async () => {
    m.respuestas['produccion.v_historial'] = () => [fab()]
    m.respuestas['produccion.controles'] = () => [{ fabricacion_id: 'f9', intento: 1, firma_archivo: 'U1/1.jpg' }]
    m.descarga.mockResolvedValue({ data: null, error: { message: 'no' } })
    const { datos } = await cargarComprobante({ entidad: 'fabricacion', id: 'f9' })
    expect(datos.ordenes[0].control?.firmante).toBe('Ana Admin')
    expect(datos.ordenes[0].control?.firma).toBeNull()
  })
})

describe('listarComprobantes', () => {
  it('agrupa por documento (con n de m) y deja cada orden sin PDF como fila propia', async () => {
    m.respuestas['produccion.v_historial'] = (l) => {
      if (filtro(l, 'gte', 'dia')) {
        return [
          filaH({ entidad: 'envasado', id: 'e0', documento_id: 'd1', estado: 'finalizado', producto: 'Limpiador' }),
          filaH({ entidad: 'fabricacion', id: 'f9', documento_id: null, estado: 'finalizada', producto: 'Cloro', lote: 'L-9', dia: '2026-11-10' }),
        ]
      }
      return [
        filaH({ entidad: 'envasado', id: 'e0', documento_id: 'd1', estado: 'finalizado', producto: 'Limpiador' }),
        filaH({ entidad: 'envasado', id: 'e1', documento_id: 'd1', estado: 'activo', producto: 'Limpiador' }),
      ]
    }
    m.respuestas['produccion.documentos'] = () => [{ id: 'd1', tipo: 'envasado', lote: '99001', fecha: '2026-11-09', ruta: 'x', subido_por: 'u1', created_at: '2026-11-09T13:00:00Z' }]
    m.respuestas['public.perfiles'] = () => [{ id: 'u1', nombre: 'Alejandro' }]
    const filas = await listarComprobantes('2026-11-01', '2026-11-30')
    expect(filas).toEqual([
      expect.objectContaining({ ref: { entidad: 'fabricacion', id: 'f9' }, tipo: 'Fabricación', lote: 'L-9', productos: 'Cloro', terminadas: 1, total: 1, cargadoPor: null }),
      expect.objectContaining({ ref: { documentoId: 'd1' }, tipo: 'Envasado', lote: '99001', productos: 'Limpiador', terminadas: 1, total: 2, cargadoPor: 'Alejandro' }),
    ])
  })
})

describe('nombreArchivo', () => {
  it('sin tildes ni espacios', () => {
    expect(nombreArchivo({ tipo: 'Fabricación', lote: '17702' })).toBe('Comprobante-Fabricacion-17702.pdf')
    expect(nombreArchivo({ tipo: 'Envasado', lote: null })).toBe('Comprobante-Envasado.pdf')
  })
})
