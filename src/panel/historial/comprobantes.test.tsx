import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Comprobantes } from './Comprobantes'
import { VistaComprobante } from './VistaComprobante'

const m = vi.hoisted(() => ({ listar: vi.fn(), cargar: vi.fn(), generar: vi.fn(), plan: vi.fn(), fragmentos: vi.fn() }))

vi.mock('../comprobante/datosComprobante', async (original) => ({
  ...(await original<typeof import('../comprobante/datosComprobante')>()),
  listarComprobantes: m.listar,
  cargarComprobante: m.cargar,
}))
vi.mock('../comprobante/generarPdf', () => ({ generarPdfComprobante: m.generar }))
vi.mock('../comprobante/leerOriginal', () => ({ leerOriginal: m.fragmentos }))

const rango = { desde: '2026-11-01', hasta: '2026-11-30' }
const datos = { tipo: 'envasado', lote: '99001', fecha: '2026-11-09', cargadoPor: 'Alejandro', cargadoAt: '2026-11-09T13:00:00Z', ordenes: [] }

beforeEach(() => {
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

describe('VistaComprobante', () => {
  it('sin original de un documento con PDF: avisa y muestra el formato armado', async () => {
    m.cargar.mockResolvedValue({ datos, original: null })
    await act(async () => render(<VistaComprobante refComprobante={{ documentoId: 'd1' }} nombre="Comprobante-Envasado-99001.pdf" onCerrar={() => {}} />))
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo abrir el PDF original: se muestra con el formato armado.')
    expect(m.generar).toHaveBeenCalledWith(null, expect.anything(), expect.objectContaining({ tipo: 'sin_pdf' }))
    expect(screen.getByTitle('Comprobante')).toBeInTheDocument()
  })
})
