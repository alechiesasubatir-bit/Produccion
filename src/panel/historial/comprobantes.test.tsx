import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Comprobantes } from './Comprobantes'
import { VistaComprobante } from './VistaComprobante'

const m = vi.hoisted(() => ({
  listar: vi.fn(),
  cargar: vi.fn(),
  generar: vi.fn(),
  plan: vi.fn(),
  fragmentos: vi.fn(),
  estados: vi.fn(),
  reintentar: vi.fn(),
  demo: { v: false },
}))

vi.mock('../comprobante/datosComprobante', async (original) => ({
  ...(await original<typeof import('../comprobante/datosComprobante')>()),
  listarComprobantes: m.listar,
  cargarComprobante: m.cargar,
}))
vi.mock('../drive/datosDrive', async (original) => ({
  ...(await original<typeof import('../drive/datosDrive')>()),
  estadosDrive: m.estados,
  reintentar: m.reintentar,
}))
vi.mock('../../lib/useRealtime', () => ({ useCambios: vi.fn() }))
vi.mock('../../lib/modoDemo', () => ({
  get modoDemo() {
    return m.demo.v
  },
}))
vi.mock('../comprobante/generarPdf', () => ({ generarPdfComprobante: m.generar }))
vi.mock('../comprobante/leerOriginal', () => ({ leerOriginal: m.fragmentos }))

const rango = { desde: '2026-11-01', hasta: '2026-11-30' }
const datos = { tipo: 'envasado', lote: '99001', fecha: '2026-11-09', cargadoPor: 'Alejandro', cargadoAt: '2026-11-09T13:00:00Z', ordenes: [] }

beforeEach(() => {
  m.demo.v = false
  m.estados.mockReset().mockResolvedValue(new Map())
  m.reintentar.mockReset().mockResolvedValue(undefined)
  m.listar.mockReset().mockResolvedValue([
    { ref: { documentoId: 'd1' }, fecha: '2026-11-09', tipo: 'Envasado', lote: '99001', productos: 'Limpiador', terminadas: 2, total: 3, cargadoPor: 'Alejandro' },
    { ref: { entidad: 'fabricacion', id: 'f9' }, fecha: '2026-11-10', tipo: 'Fabricación', lote: 'L-9', productos: 'Cloro', terminadas: 1, total: 1, cargadoPor: null },
  ])
  m.cargar.mockReset().mockResolvedValue({ datos, original: new Blob(['%PDF']) })
  m.fragmentos.mockReset().mockResolvedValue({ fragmentos: [], segmentos: [] })
  m.generar.mockReset().mockResolvedValue(new Uint8Array([37, 80, 68, 70]))
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:comprobante'), revokeObjectURL: vi.fn() }))
})

describe('Historial · Comprobante de Producción', () => {
  it('lista una fila por comprobante con estado Completo o En curso · n de m', async () => {
    await act(async () => render(<Comprobantes rango={rango} texto="" />))
    expect(m.listar).toHaveBeenCalledWith('2026-11-01', '2026-11-30')
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).getByText('En curso · 2 de 3')).toBeInTheDocument()
    expect(within(filas[0]).getByText('Alejandro')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Completo')).toBeInTheDocument()
    for (const t of ['Fecha', 'Tipo', 'Lote', 'Productos', 'Estado', 'Cargado por']) expect(screen.getByRole('columnheader', { name: t })).toBeInTheDocument()
  })

  it('el buscador filtra por lote o producto', async () => {
    await act(async () => render(<Comprobantes rango={rango} texto="cloro" />))
    expect(screen.getAllByRole('row')).toHaveLength(2)
  })

  it('«Ver» abre la vista previa con el PDF generado', async () => {
    await act(async () => render(<Comprobantes rango={rango} texto="" />))
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Ver' })[0]))
    const d = screen.getByRole('dialog', { name: /Comprobante/ })
    expect(m.cargar).toHaveBeenCalledWith({ documentoId: 'd1' })
    expect(within(d).getByTitle('Comprobante')).toHaveAttribute('src', 'blob:comprobante')
    expect(within(d).getByRole('link', { name: 'Descargar' })).toHaveAttribute('download', 'Comprobante-Envasado-99001.pdf')
  })

  it('«Descargar» baja el PDF con su nombre', async () => {
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await act(async () => render(<Comprobantes rango={rango} texto="" />))
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Descargar' })[1]))
    expect(m.cargar).toHaveBeenCalledWith({ entidad: 'fabricacion', id: 'f9' })
    expect(clic).toHaveBeenCalled()
    clic.mockRestore()
  })
})

describe('Historial · Comprobantes · estado en Drive', () => {
  const est = (o: object) => ({ id: 'e1', pendiente: false, drive_url: null, ultimo_error: null, ...o })
  const filas = async () => {
    await act(async () => render(<Comprobantes rango={rango} texto="" />))
    return screen.getAllByRole('row').slice(1)
  }

  it('consulta las claves finales y muestra la columna Drive', async () => {
    await filas()
    expect(m.estados).toHaveBeenCalledWith(['final:doc:d1', 'final:fabricacion:f9'])
    expect(screen.getByRole('columnheader', { name: 'Drive' })).toBeInTheDocument()
  })

  it('subido: enlace «En Drive» a drive_url', async () => {
    m.estados.mockResolvedValue(new Map([['final:doc:d1', est({ drive_url: 'https://drive/x' })]]))
    const f = await filas()
    const a = within(f[0]).getByRole('link', { name: 'En Drive' })
    expect(a).toHaveAttribute('href', 'https://drive/x')
    expect(a).toHaveAttribute('target', '_blank')
    expect(a).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('pendiente: «Pendiente»', async () => {
    m.estados.mockResolvedValue(new Map([['final:doc:d1', est({ pendiente: true })]]))
    const f = await filas()
    expect(within(f[0]).getByText('Pendiente')).toBeInTheDocument()
  })

  it('url que no es https: no muestra enlace', async () => {
    m.estados.mockResolvedValue(new Map([['final:doc:d1', est({ drive_url: 'javascript:alert(1)' })]]))
    const f = await filas()
    expect(within(f[0]).queryByRole('link')).toBeNull()
    expect(within(f[0]).getByTestId('drive-estado')).toHaveTextContent('—')
  })

  it('con error: «Error: …» a la vista, el texto entero en title y «Reintentar» que pasa a «Pendiente»', async () => {
    m.estados.mockResolvedValue(new Map([['final:doc:d1', est({ pendiente: true, ultimo_error: 'cuota llena' })]]))
    const f = await filas()
    expect(within(f[0]).getByText('Error: cuota llena')).toHaveAttribute('title', 'cuota llena')
    await act(async () => fireEvent.click(within(f[0]).getByRole('button', { name: 'Reintentar subida a Drive de Envasado 99001' })))
    expect(m.reintentar).toHaveBeenCalledWith('e1')
    expect(within(f[0]).getByText('Pendiente')).toBeInTheDocument()
    expect(within(f[0]).queryByRole('button', { name: 'Reintentar' })).toBeNull()
  })

  it('error largo: se corta a 60 caracteres a la vista, entero en title', async () => {
    const largo = 'x'.repeat(80)
    m.estados.mockResolvedValue(new Map([['final:doc:d1', est({ pendiente: true, ultimo_error: largo })]]))
    const f = await filas()
    expect(within(f[0]).getByText(`Error: ${'x'.repeat(60)}…`)).toHaveAttribute('title', largo)
  })

  it('si reintentar falla muestra el error en el aviso', async () => {
    m.estados.mockResolvedValue(new Map([['final:doc:d1', est({ pendiente: true, ultimo_error: 'x' })]]))
    m.reintentar.mockRejectedValue(new Error('sin permiso'))
    const f = await filas()
    await act(async () => fireEvent.click(within(f[0]).getByRole('button', { name: /^Reintentar/ })))
    expect(screen.getByRole('alert')).toHaveTextContent('Algo salió mal')
  })

  it('sin fila: «—»', async () => {
    const f = await filas()
    expect(within(f[0]).getByTestId('drive-estado')).toHaveTextContent('—')
  })

  it('si estadosDrive falla la tabla sigue y la columna queda «—»', async () => {
    m.estados.mockRejectedValue(new Error('caído'))
    const f = await filas()
    expect(within(f[0]).getByTestId('drive-estado')).toHaveTextContent('—')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('en demo no consulta estados', async () => {
    m.demo.v = true
    await filas()
    expect(m.estados).not.toHaveBeenCalled()
  })
})

describe('VistaComprobante', () => {
  it('sin original de un documento con PDF: avisa y muestra el formato armado', async () => {
    m.cargar.mockResolvedValue({ datos, original: null })
    await act(async () => render(<VistaComprobante refComprobante={{ documentoId: 'd1' }} nombre="Comprobante-Envasado-99001.pdf" onCerrar={() => {}} />))
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo abrir el PDF original: se muestra con el formato armado.')
    expect(m.generar).toHaveBeenCalledWith(null, expect.anything(), expect.objectContaining({ tipo: 'sin_pdf' }))
    expect(screen.getByTitle('Comprobante')).toBeInTheDocument()
  })
})
